import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Issue, User } from './types';
import { fetchAllProjects, fetchBoardWorkflow, fetchIssues, fetchMe, fetchPriorities, fetchStatuses, fetchVersions, issueWorkflowKey, updateIssue } from './api';
import { pushRecent, readCache, readList, useSWR, writeCache } from './swr';
import { Sidebar, type RecentIssue } from './components/Sidebar';
import { Board } from './components/Board';
import { IssueModal } from './components/IssueModal';
import { TopBar } from './components/TopBar';
import { Avatar } from './components/Avatar';
import { CreateIssueModal } from './components/CreateIssueModal';

type View =
  | { kind: 'project'; projectId: number }
  | { kind: 'parent'; projectId: number; parentId: number; subject: string }
  | { kind: 'mine' };

const HOUR = 3600 * 1000;

export default function App() {
  const statusesSWR = useSWR('statuses', fetchStatuses, { maxAgeMs: HOUR });
  const prioritiesSWR = useSWR('priorities', fetchPriorities, { maxAgeMs: 24 * HOUR });
  const meSWR = useSWR('me', fetchMe, { maxAgeMs: HOUR });
  const projectsSWR = useSWR('projects:all', fetchAllProjects, { maxAgeMs: 24 * HOUR });

  const statuses = statusesSWR.data ?? [];
  const priorities = prioritiesSWR.data ?? [];
  const me: User | null = meSWR.data ?? null;
  const projects = projectsSWR.data ?? [];

  const [view, setView] = useState<View | null>(() => (readCache<User | null>('me') ? { kind: 'mine' } : null));
  const [showClosed, setShowClosed] = useState(false);
  const [query, setQuery] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);
  const [assigneeFilter, setAssigneeFilter] = useState<number | null>(null);
  const [trackerFilter, setTrackerFilter] = useState<number | null>(null);
  const [versionFilter, setVersionFilter] = useState<number | 'none' | null>(null);
  const [openIssueId, setOpenIssueId] = useState<number | null>(() => {
    const m = window.location.hash.match(/^#\/issues\/(\d+)(?:\/note-\d+)?$/);
    return m ? Number(m[1]) : null;
  });
  const [recent, setRecent] = useState<RecentIssue[]>(() =>
    // Чистим старые записи, где вместо заголовка сохранился «#id» — покажем просто #id
    readList<RecentIssue>('recentIssues').map((r) => (r.subject === `#${r.id}` ? { ...r, subject: '' } : r)),
  );
  const [toast, setToast] = useState('');
  const [createContext, setCreateContext] = useState<{ projectId?: number; parent?: { id: number; subject: string } } | null>(null);

  // как только узнали, кто мы — стартуем с "Для вас"
  useEffect(() => {
    if (view === null && me) setView({ kind: 'mine' });
    else if (view === null && meSWR.fresh && !me && projects.length) setView({ kind: 'project', projectId: projects[0].id });
  }, [me, meSWR.fresh, projects, view]);

  const viewKey = view ? (view.kind === 'mine' ? 'mine' : view.kind === 'parent' ? `parent${view.parentId}` : `p${view.projectId}`) : null;
  const issuesSWR = useSWR(
    viewKey ? `issues:${viewKey}:${showClosed ? 'all' : 'open'}` : null,
    async () => {
      const base = view!.kind === 'project'
        ? { projectId: view!.projectId }
        : view!.kind === 'parent'
          ? { parentId: view!.parentId }
          : { assignedToMe: true };
      const open = await fetchIssues(base);
      if (!showClosed) return open;
      const closed = await fetchIssues({ ...base, closed: true });
      return { issues: [...open.issues, ...closed.issues], total: open.total + closed.total };
    },
  );
  const issues = issuesSWR.data?.issues ?? [];
  const total = issuesSWR.data?.total ?? 0;
  const activeProject = view && view.kind !== 'mine' ? projects.find((p) => p.id === view.projectId) ?? null : null;
  const versionsSWR = useSWR(
    activeProject ? `project:${activeProject.id}:versions` : null,
    () => fetchVersions(activeProject!.id),
    { maxAgeMs: 6 * HOUR },
  );
  const workflowSignature = useMemo(() => {
    const representatives = new Map<string, number>();
    for (const issue of issues) if (!representatives.has(issueWorkflowKey(issue))) representatives.set(issueWorkflowKey(issue), issue.id);
    return [...representatives.entries()].sort().map(([key, id]) => `${key}=${id}`).join(',');
  }, [issues]);
  const workflowSWR = useSWR(
    workflowSignature ? `board-workflow:${workflowSignature}` : null,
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

  // Синхронизация открытой задачи с URL (back/forward)
  useEffect(() => {
    const handle = () => {
      const m = window.location.hash.match(/^#\/issues\/(\d+)(?:\/note-\d+)?$/);
      setOpenIssueId(m ? Number(m[1]) : null);
    };
    window.addEventListener('popstate', handle);
    return () => window.removeEventListener('popstate', handle);
  }, []);

  const canWrite = !!me;

  const openIssue = useCallback((id: number, subject?: string) => {
    setOpenIssueId(id);
    history.pushState(null, '', `#/issues/${id}`);
    setRecent(pushRecent('recentIssues', { id, subject: subject ?? '' }));
  }, []);

  // Реальный заголовок часто известен только после загрузки задачи — дописываем его в «Недавние»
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
    issuesSWR.mutate((cur) =>
      cur ? { ...cur, issues: cur.issues.map((i) => (i.id === issueId ? { ...i, status } : i)) } : cur,
    );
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

  return (
    <div className="app-shell">
      <TopBar
        me={me}
        onOpenIssue={openIssue}
        onCreate={canWrite ? () => setCreateContext({
          projectId: activeProject?.id,
          parent: view?.kind === 'parent' ? { id: view.parentId, subject: view.subject } : undefined,
        }) : undefined}
      />
      <div className="app-row">
        <Sidebar
          projects={projects}
          projectsReady={projectsSWR.fresh || projects.length > 0}
          activeProjectId={activeProject?.id ?? null}
          viewKind={view?.kind ?? null}
          hasMe={!!me}
          recentIssues={recent}
          onSelectProject={(id) => setView({ kind: 'project', projectId: id })}
          onSelectMine={() => setView({ kind: 'mine' })}
          onOpenIssue={openIssue}
        />

        <main className="main">
          <div className="breadcrumbs">
            Проекты
            {activeProject && (
              <>
                <span className="sep">/</span>
                {activeProject.name}
              </>
            )}
            {view?.kind === 'parent' && (
              <><span className="sep">/</span><button className="breadcrumb-link" onClick={() => openIssue(view.parentId, view.subject)}>#{view.parentId} {view.subject}</button></>
            )}
            <span className="sep">/</span>
            Доска
          </div>
          <h1 className="page-title">
            {view?.kind === 'mine' ? 'Мои задачи' : view?.kind === 'parent' ? `Цель: ${view.subject}` : activeProject?.name ?? 'Доска'}
            {issuesSWR.data && (
              <span className="title-count">
                {issues.length < total ? `${issues.length} из ${total}` : `${total}`} задач
                {!issuesSWR.fresh && ' · обновляю…'}
              </span>
            )}
          </h1>

          {meSWR.fresh && !me && (
            <div className="readonly-note">
              Режим только для чтения: API-ключ не задан или не принят. Перетаскивание и правки отключены.
            </div>
          )}

          <div className="filters">
            <div className="search-box">
              <input placeholder="Фильтр по доске…" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            {boardAssignees.length > 0 && (
              <div className="avatars">
                {boardAssignees.map(([id, name]) => (
                  <button
                    key={id}
                    className={`av-btn${assigneeFilter === id ? ' selected' : ''}`}
                    onClick={() => setAssigneeFilter(assigneeFilter === id ? null : id)}
                  >
                    <Avatar name={name} userId={id} size={30} />
                  </button>
                ))}
              </div>
            )}
            {me && view?.kind === 'project' && (
              <button className={`btn-filter${onlyMine ? ' active' : ''}`} onClick={() => setOnlyMine(!onlyMine)}>
                Только мои
              </button>
            )}
            <button className={`btn-filter${showClosed ? ' active' : ''}`} onClick={() => setShowClosed(!showClosed)}>
              Закрытые
            </button>
            {boardTrackers.length > 1 && (
              <select className="board-select" value={trackerFilter ?? ''} onChange={(e) => setTrackerFilter(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Все трекеры</option>
                {boardTrackers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            )}
            {activeProject && (versionsSWR.data?.length ?? 0) > 0 && (
              <select
                className="board-select"
                value={versionFilter ?? ''}
                onChange={(e) => setVersionFilter(e.target.value === 'none' ? 'none' : e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">Все версии / спринты</option>
                <option value="none">Без версии</option>
                {(versionsSWR.data ?? []).map((version) => <option key={version.id} value={version.id}>{version.name}</option>)}
              </select>
            )}
            {hasFilters && (
              <button
                className="btn-filter clear"
                onClick={() => {
                  setQuery('');
                  setOnlyMine(false);
                  setAssigneeFilter(null);
                  setTrackerFilter(null);
                  setVersionFilter(null);
                }}
              >
                Сбросить
              </button>
            )}
          </div>

          {!issuesSWR.data && !issuesSWR.error && view && <div className="loading">Загружаю задачи…</div>}
          {!view && <div className="loading">Подключаюсь к Redmine…</div>}
          {issuesSWR.error && !issuesSWR.data && <div className="readonly-note">⚠ {issuesSWR.error}</div>}
          {issuesSWR.data && view && (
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
        </main>
      </div>

      {openIssueId !== null && (
        <IssueModal
          issueId={openIssueId}
          statuses={statuses}
          priorities={priorities}
          me={me}
          canWrite={canWrite}
          onClose={() => {
            setOpenIssueId(null);
            history.replaceState(null, '', location.pathname + location.search);
          }}
          onChanged={() => issuesSWR.revalidate()}
          onOpen={openIssue}
          onLoaded={onIssueLoaded}
          onOpenBoard={(issue) => {
            setOpenIssueId(null);
            history.replaceState(null, '', location.pathname + location.search);
            setView({ kind: 'parent', projectId: issue.project.id, parentId: issue.id, subject: issue.subject });
          }}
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
