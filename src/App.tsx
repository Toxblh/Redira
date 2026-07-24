import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Issue, User } from './types';
import { fetchAllProjects, fetchBoardWorkflow, fetchIssues, fetchIssuesByIds, fetchMe, fetchPriorities, fetchProjectModules, fetchStatuses, fetchVersions, issueWorkflowKey, updateIssue } from './api';
import { pushRecent, readList, useSWR, writeCache } from './swr';
import { useRouter, type Route, type RouterState, type Section } from './router';
import { Sidebar, type RecentIssue } from './components/Sidebar';
import { Board } from './components/Board';
import { IssueModal } from './components/IssueModal';
import { TopBar } from './components/TopBar';
import { Avatar } from './components/Avatar';
import { CreateIssueModal } from './components/CreateIssueModal';
import { Timeline } from './components/Timeline';
import { Docs } from './components/Docs';
import { Files } from './components/Files';
import { Filters } from './components/Filters';
import { Releases } from './components/Releases';
import { Activity } from './components/Activity';
import { News } from './components/News';
import { Dashboard } from './components/Dashboard';

const HOUR = 3600 * 1000;

const SECTION_LABEL: Record<Section, string> = {
  board: 'Доска',
  filters: 'Фильтры',
  timeline: 'Timeline',
  releases: 'Релизы',
  docs: 'Docs',
  files: 'Files',
  activity: 'Активность',
  news: 'Новости',
};
const TAB_ORDER: Section[] = ['board', 'filters', 'timeline', 'releases', 'docs', 'files', 'activity', 'news'];

/** Вкладка живёт, только если в проекте включён соответствующий модуль Redmine (null — всегда). */
const SECTION_MODULE: Record<Section, string | null> = {
  board: null,
  filters: null,
  timeline: 'gantt',
  releases: null,
  docs: 'wiki',
  files: 'files',
  activity: null,
  news: 'news',
};

export default function App() {
  const statusesSWR = useSWR('statuses', fetchStatuses, { maxAgeMs: HOUR });
  const prioritiesSWR = useSWR('priorities', fetchPriorities, { maxAgeMs: 24 * HOUR });
  const meSWR = useSWR('me', fetchMe, { maxAgeMs: HOUR });
  const projectsSWR = useSWR('projects:all', fetchAllProjects, { maxAgeMs: 24 * HOUR });

  const statuses = statusesSWR.data ?? [];
  const priorities = prioritiesSWR.data ?? [];
  const me: User | null = meSWR.data ?? null;
  const projects = projectsSWR.data ?? [];

  const { state, push, replace } = useRouter();
  const route = state.route;
  const openIssueId = state.issueId;
  const section: Section = route.kind === 'project' ? route.section : 'board';
  const sub = route.kind === 'project' ? route.sub : null;

  const [showClosed, setShowClosed] = useState(false);
  const [query, setQuery] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);
  const [assigneeFilter, setAssigneeFilter] = useState<number | null>(null);
  const [trackerFilter, setTrackerFilter] = useState<number | null>(null);
  const [versionFilter, setVersionFilter] = useState<number | 'none' | null>(null);
  const [recent, setRecent] = useState<RecentIssue[]>(() =>
    readList<RecentIssue>('recentIssues').map((r) => (r.subject === `#${r.id}` ? { ...r, subject: '' } : r)),
  );
  const [toast, setToast] = useState('');
  const [bootstrapped, setBootstrapped] = useState(false);
  const [createContext, setCreateContext] = useState<{ projectId?: number; parent?: { id: number; subject: string } } | null>(null);

  // Read-only без ключа и без явного URL — стартуем не с «Для вас» (там нужен me), а с первого проекта
  useEffect(() => {
    if (bootstrapped || !meSWR.fresh) return;
    setBootstrapped(true);
    const hash = window.location.hash;
    const atDefault = !hash || hash === '#/my' || hash === '#/';
    if (atDefault && !me && projects.length) {
      replace({ route: { kind: 'project', projectId: projects[0].id, section: 'board', sub: null }, issueId: null, noteId: null });
    }
  }, [bootstrapped, meSWR.fresh, me, projects, replace]);

  // Цель (parent): проектную привязку и тему берём из самой задачи-родителя
  const parentId = route.kind === 'parent' ? route.parentId : null;
  const parentSWR = useSWR(
    parentId ? `parent-meta:${parentId}` : null,
    async () => (await fetchIssuesByIds([parentId!]))[0] ?? null,
  );
  const parentIssue = parentSWR.data ?? null;

  const activeProjectId = route.kind === 'project' ? route.projectId
    : route.kind === 'parent' ? parentIssue?.project.id ?? null
    : null;
  const activeProject = activeProjectId != null ? projects.find((p) => p.id === activeProjectId) ?? null : null;

  const needsIssues = route.kind === 'mine' || route.kind === 'parent' || (route.kind === 'project' && (section === 'board' || section === 'timeline'));
  const viewKey = route.kind === 'project' ? `p${route.projectId}` : route.kind === 'parent' ? `parent${parentId}` : route.kind;
  const issuesSWR = useSWR(
    needsIssues ? `issues:${viewKey}:${showClosed ? 'all' : 'open'}` : null,
    async () => {
      const base = route.kind === 'project' ? { projectId: route.projectId }
        : route.kind === 'parent' ? { parentId: route.parentId }
        : { assignedToMe: true };
      const open = await fetchIssues(base);
      if (!showClosed) return open;
      const closed = await fetchIssues({ ...base, closed: true });
      return { issues: [...open.issues, ...closed.issues], total: open.total + closed.total };
    },
  );
  const issues = issuesSWR.data?.issues ?? [];
  const total = issuesSWR.data?.total ?? 0;

  const versionsSWR = useSWR(
    activeProject ? `project:${activeProject.id}:versions` : null,
    () => fetchVersions(activeProject!.id),
    { maxAgeMs: 6 * HOUR },
  );
  const modulesSWR = useSWR(
    activeProject && route.kind === 'project' ? `project:${activeProject.id}:modules` : null,
    () => fetchProjectModules(activeProject!.id),
    { maxAgeMs: 24 * HOUR },
  );
  // Пока модули не приехали — показываем все вкладки, чтобы навигация не «прыгала»
  const tabs = useMemo<Section[]>(() => {
    const enabled = modulesSWR.data;
    return TAB_ORDER.filter((t) => {
      const module = SECTION_MODULE[t];
      return module === null || !enabled || enabled.includes(module);
    });
  }, [modulesSWR.data]);

  const workflowSignature = useMemo(() => {
    const representatives = new Map<string, number>();
    for (const issue of issues) if (!representatives.has(issueWorkflowKey(issue))) representatives.set(issueWorkflowKey(issue), issue.id);
    return [...representatives.entries()].sort().map(([key, id]) => `${key}=${id}`).join(',');
  }, [issues]);
  const workflowSWR = useSWR(
    workflowSignature && (section === 'board') ? `board-workflow:${workflowSignature}` : null,
    () => fetchBoardWorkflow(issues),
    { maxAgeMs: HOUR },
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    setTrackerFilter(null);
    setVersionFilter(null);
  }, [viewKey]);

  // Если раздел выключен в этом проекте — уводим на доску
  useEffect(() => {
    if (route.kind === 'project' && modulesSWR.data && !tabs.includes(route.section)) {
      replace({ route: { kind: 'project', projectId: route.projectId, section: 'board', sub: null }, issueId: null, noteId: null });
    }
  }, [tabs, route, modulesSWR.data, replace]);

  const canWrite = !!me;

  // ─── Навигация ───────────────────────────────────────────────────────────────
  const openIssue = useCallback((id: number, subject?: string) => {
    push({ route: state.route, issueId: id, noteId: null });
    setRecent(pushRecent('recentIssues', { id, subject: subject ?? '' }));
  }, [push, state.route]);

  const closeIssue = useCallback(() => {
    replace({ route: state.route, issueId: null, noteId: null });
  }, [replace, state.route]);

  const goProjectSection = (projectId: number, nextSection: Section, nextSub: string | null = null) => {
    push({ route: { kind: 'project', projectId, section: nextSection, sub: nextSub }, issueId: null, noteId: null });
  };
  const setSub = (nextSub: string | null) => {
    if (route.kind === 'project') push({ route: { ...route, sub: nextSub }, issueId: null, noteId: null });
  };

  const onIssueLoaded = useCallback((issue: Issue) => {
    setRecent((cur) => {
      const idx = cur.findIndex((r) => r.id === issue.id);
      if (idx < 0 || cur[idx].subject === issue.subject) return cur;
      const next = cur.map((r, i) => (i === idx ? { ...r, subject: issue.subject } : r));
      writeCache('recentIssues', next);
      return next;
    });
  }, []);

  const onMove = async (issueId: number, statusId: number) => {
    const status = statuses.find((s) => s.id === statusId);
    if (!status) return;
    const before = issuesSWR.data;
    issuesSWR.mutate((cur) => (cur ? { ...cur, issues: cur.issues.map((i) => (i.id === issueId ? { ...i, status } : i)) } : cur));
    try {
      await updateIssue(issueId, { status_id: statusId });
      await issuesSWR.revalidate();
    } catch (e) {
      issuesSWR.mutate(() => before);
      setToast((e as Error).message);
    }
  };

  const visibleIssues = useMemo(() => {
    const q = query.trim().toLowerCase();
    return issues.filter((i) => {
      if (q && !(`#${i.id}`.includes(q) || i.subject.toLowerCase().includes(q))) return false;
      if (onlyMine && i.assigned_to?.id !== me?.id) return false;
      if (assigneeFilter !== null && i.assigned_to?.id !== assigneeFilter) return false;
      if (trackerFilter !== null && i.tracker.id !== trackerFilter) return false;
      if (versionFilter === 'none' && i.fixed_version) return false;
      if (typeof versionFilter === 'number' && i.fixed_version?.id !== versionFilter) return false;
      return true;
    });
  }, [issues, query, onlyMine, assigneeFilter, trackerFilter, versionFilter, me]);

  const boardAssignees = useMemo(() => {
    const map = new Map<number, string>();
    for (const i of issues) if (i.assigned_to) map.set(i.assigned_to.id, i.assigned_to.name);
    return [...map.entries()].slice(0, 12);
  }, [issues]);

  const boardTrackers = useMemo(() => {
    const map = new Map<number, string>();
    for (const issue of issues) map.set(issue.tracker.id, issue.tracker.name);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], 'ru'));
  }, [issues]);
  const hasFilters = query !== '' || onlyMine || assigneeFilter !== null || trackerFilter !== null || versionFilter !== null;

  const isDashboard = route.kind === 'dashboard';
  const parentSubject = parentIssue?.subject ?? '';
  const title = route.kind === 'dashboard' ? 'Дашборд'
    : route.kind === 'mine' ? 'Мои задачи'
    : route.kind === 'parent' ? `Цель: ${parentSubject || `#${parentId}`}`
    : activeProject?.name ?? 'Доска';

  return (
    <div className="app-shell">
      <TopBar
        me={me}
        onOpenIssue={openIssue}
        onCreate={canWrite ? () => setCreateContext({
          projectId: activeProject?.id,
          parent: route.kind === 'parent' && parentIssue ? { id: parentIssue.id, subject: parentSubject } : undefined,
        }) : undefined}
      />
      <div className="app-row">
        <Sidebar
          projects={projects}
          projectsReady={projectsSWR.fresh || projects.length > 0}
          activeProjectId={activeProject?.id ?? null}
          viewKind={route.kind}
          hasMe={!!me}
          recentIssues={recent}
          onSelectProject={(id) => goProjectSection(id, route.kind === 'project' ? section : 'board')}
          onSelectDashboard={() => push({ route: { kind: 'dashboard' }, issueId: null, noteId: null })}
          onSelectMine={() => push({ route: { kind: 'mine' }, issueId: null, noteId: null })}
          onOpenIssue={openIssue}
        />

        <main className="main">
          <div className="breadcrumbs">
            {isDashboard ? 'Дашборд' : 'Проекты'}
            {activeProject && (<><span className="sep">/</span>{activeProject.name}</>)}
            {route.kind === 'parent' && (
              <><span className="sep">/</span><button className="breadcrumb-link" onClick={() => parentIssue && openIssue(parentIssue.id, parentSubject)}>#{parentId} {parentSubject}</button></>
            )}
            {!isDashboard && (
              <><span className="sep">/</span>{route.kind === 'project' ? SECTION_LABEL[section] : 'Доска'}</>
            )}
          </div>
          <h1 className="page-title">
            {title}
            {needsIssues && issuesSWR.data && (
              <span className="title-count">
                {issues.length < total ? `${issues.length} из ${total}` : `${total}`} задач
                {!issuesSWR.fresh && ' · обновляю…'}
              </span>
            )}
          </h1>

          {route.kind === 'project' && (
            <nav className="project-tabs">
              {tabs.map((t) => (
                <button
                  key={t}
                  className={`project-tab${section === t ? ' active' : ''}`}
                  onClick={() => goProjectSection(route.projectId, t)}
                >
                  {SECTION_LABEL[t]}
                </button>
              ))}
            </nav>
          )}

          {meSWR.fresh && !me && (
            <div className="readonly-note">
              Режим только для чтения: API-ключ не задан или не принят. Перетаскивание и правки отключены.
            </div>
          )}

          {isDashboard && (
            <Dashboard me={me} statuses={statuses} priorities={priorities} onOpen={openIssue} />
          )}

          {!isDashboard && section === 'board' && (
          <div className="filters">
            <div className="search-box">
              <input placeholder="Фильтр по доске…" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            {boardAssignees.length > 0 && (
              <div className="avatars">
                {boardAssignees.map(([id, name]) => (
                  <button key={id} className={`av-btn${assigneeFilter === id ? ' selected' : ''}`} onClick={() => setAssigneeFilter(assigneeFilter === id ? null : id)}>
                    <Avatar name={name} userId={id} size={30} />
                  </button>
                ))}
              </div>
            )}
            {me && route.kind === 'project' && (
              <button className={`btn-filter${onlyMine ? ' active' : ''}`} onClick={() => setOnlyMine(!onlyMine)}>Только мои</button>
            )}
            <button className={`btn-filter${showClosed ? ' active' : ''}`} onClick={() => setShowClosed(!showClosed)}>Закрытые</button>
            {boardTrackers.length > 1 && (
              <select className="board-select" value={trackerFilter ?? ''} onChange={(e) => setTrackerFilter(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Все трекеры</option>
                {boardTrackers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            )}
            {activeProject && (versionsSWR.data?.length ?? 0) > 0 && (
              <select className="board-select" value={versionFilter ?? ''} onChange={(e) => setVersionFilter(e.target.value === 'none' ? 'none' : e.target.value ? Number(e.target.value) : null)}>
                <option value="">Все версии / спринты</option>
                <option value="none">Без версии</option>
                {(versionsSWR.data ?? []).map((version) => <option key={version.id} value={version.id}>{version.name}</option>)}
              </select>
            )}
            {hasFilters && (
              <button className="btn-filter clear" onClick={() => { setQuery(''); setOnlyMine(false); setAssigneeFilter(null); setTrackerFilter(null); setVersionFilter(null); }}>Сбросить</button>
            )}
          </div>
          )}

          {needsIssues && !issuesSWR.data && !issuesSWR.error && <div className="loading">Загружаю задачи…</div>}
          {needsIssues && issuesSWR.error && !issuesSWR.data && <div className="readonly-note">⚠ {issuesSWR.error}</div>}

          {section === 'board' && issuesSWR.data && (
            <Board
              statuses={statuses}
              issues={visibleIssues}
              priorities={priorities}
              canWrite={canWrite}
              workflow={workflowSWR.data}
              workflowLoading={!workflowSWR.data && !workflowSWR.error && issues.length > 0}
              onMove={onMove}
              onOpen={(i) => openIssue(i.id, i.subject)}
            />
          )}

          {section === 'timeline' && issuesSWR.data && (
            <Timeline issues={issues} versions={versionsSWR.data ?? []} onOpen={(issue) => openIssue(issue.id, issue.subject)} />
          )}

          {section === 'filters' && activeProject && (
            <Filters
              projectId={activeProject.id}
              queryId={sub ? Number(sub) : null}
              onSelectQuery={(id) => setSub(id ? String(id) : null)}
              onOpenIssue={openIssue}
            />
          )}

          {section === 'releases' && activeProject && (
            <Releases
              projectId={activeProject.id}
              openVersionId={sub ? Number(sub) : null}
              onToggleVersion={(id) => setSub(id ? String(id) : null)}
              onOpenIssue={openIssue}
            />
          )}

          {section === 'docs' && activeProject && (
            <Docs
              projectId={activeProject.id}
              page={sub}
              onSelectPage={(t) => setSub(t)}
              canWrite={canWrite}
              onOpenIssue={openIssue}
            />
          )}

          {section === 'files' && activeProject && (
            <Files
              projectId={activeProject.id}
              openFileId={sub ? Number(sub) : null}
              onOpenFile={(id) => setSub(id ? String(id) : null)}
            />
          )}

          {section === 'activity' && activeProject && (
            <Activity projectId={activeProject.id} onOpen={openIssue} />
          )}

          {section === 'news' && activeProject && (
            <News
              projectId={activeProject.id}
              focusId={sub ? Number(sub) : null}
              onOpenNews={(id) => setSub(id ? String(id) : null)}
              onOpenIssue={openIssue}
            />
          )}
        </main>
      </div>

      {openIssueId !== null && (
        <IssueModal
          issueId={openIssueId}
          statuses={statuses}
          priorities={priorities}
          me={me}
          canWrite={canWrite}
          onClose={closeIssue}
          onChanged={() => issuesSWR.revalidate()}
          onOpen={openIssue}
          onLoaded={onIssueLoaded}
          onOpenBoard={(issue) => push({ route: { kind: 'parent', parentId: issue.id }, issueId: null, noteId: null })}
          onCreateChild={(issue) => setCreateContext({ projectId: issue.project.id, parent: { id: issue.id, subject: issue.subject } })}
        />
      )}

      {createContext && (
        <CreateIssueModal
          projects={projects}
          priorities={priorities}
          initialProjectId={createContext.projectId}
          parent={createContext.parent}
          onClose={() => setCreateContext(null)}
          onCreated={(id, subject) => {
            setCreateContext(null);
            issuesSWR.revalidate();
            openIssue(id, subject);
          }}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

// Реэкспорт типов навигации — на случай использования в тестах/утилитах
export type { Route, RouterState };
