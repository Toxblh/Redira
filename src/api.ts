import type {
  Issue,
  IssueStatus,
  IssueCategory,
  IssuesResponse,
  Named,
  NewsItem,
  Priority,
  Project,
  ProjectFile,
  ReleaseVersion,
  SavedQuery,
  TimeEntry,
  User,
  Version,
  WikiPage,
  WikiPageSummary,
} from './types';
import { writeCache } from './swr';

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = '';
    try {
      const body = await res.json();
      if (body?.errors) detail = `: ${body.errors.join(', ')}`;
    } catch {
      /* not json */
    }
    throw new Error(`HTTP ${res.status}${detail}`);
  }
  return res.json() as Promise<T>;
}

export const REDMINE_URL: string = import.meta.env.VITE_REDMINE_URL as string;

/** Абсолютные ссылки Redmine (вложения и т.п.) заворачиваем в прокси, чтобы работала авторизация */
export function proxyUrl(url: string): string {
  return url.startsWith(REDMINE_URL) ? '/api' + url.slice(REDMINE_URL.length) : url;
}

export function thumbnailUrl(attachmentId: number, size = 300): string {
  return `/api/_thumbnail/${attachmentId}?size=${size}`;
}

/** URL для показа в браузере; в отличие от Redmine download URL не форсирует скачивание. */
export function inlineAttachmentUrl(attachmentId: number): string {
  return `/api/_inline/${attachmentId}`;
}

/** HTML-превью документа через LibreOffice на сервере (кэш по digest). 200 — HTML, иначе фолбэк на JS. */
export function docHtmlUrl(attachmentId: number): string {
  return `/api/_dochtml/${attachmentId}`;
}

// Жёлто-сине-зелёная логика Jira для статусов
export type StatusKind = 'todo' | 'inprogress' | 'done' | 'rejected';
export function statusKind(name: string, isClosed: boolean | undefined): StatusKind {
  const n = name.trim();
  if (/отклон|отказ|reject|cancel|аннул|закрыт без|не принят|недейств/i.test(n)) return 'rejected';
  if (isClosed) return 'done';
  if (/^(нов|созд|черновик|драфт|бэклог|backlog|to.?do|open|new|лид|1% лид|заявка|ожидание приёма)/i.test(n))
    return 'todo';
  return 'inprogress';
}

export async function fetchAllProjects(): Promise<Project[]> {
  const first = await json<{ projects: Project[]; total_count: number }>(
    await fetch('/api/projects.json?limit=100&offset=0'),
  );
  const offsets: number[] = [];
  for (let offset = 100; offset < Math.min(first.total_count, 5000); offset += 100) offsets.push(offset);
  const pages = await Promise.all(offsets.map(async (offset) =>
    json<{ projects: Project[] }>(await fetch(`/api/projects.json?limit=100&offset=${offset}`)),
  ));
  return [...first.projects, ...pages.flatMap((page) => page.projects)];
}

export async function fetchStatuses(): Promise<IssueStatus[]> {
  const r = await json<{ issue_statuses: IssueStatus[] }>(await fetch('/api/issue_statuses.json'));
  return r.issue_statuses;
}

export async function fetchPriorities(): Promise<Priority[]> {
  const r = await json<{ issue_priorities: Priority[] }>(
    await fetch('/api/enumerations/issue_priorities.json'),
  );
  return r.issue_priorities.filter((p) => p.active);
}

export async function fetchActivities(): Promise<{ id: number; name: string }[]> {
  const r = await json<{ time_entry_activities: { id: number; name: string; active?: boolean }[] }>(
    await fetch('/api/enumerations/time_entry_activities.json'),
  );
  return r.time_entry_activities.filter((a) => a.active !== false);
}

export async function fetchMe(): Promise<User | null> {
  const res = await fetch('/api/users/current.json');
  if (res.status === 401 || res.status === 403) return null; // нет ключа — read-only режим
  if (!res.ok) throw new Error(`fetchMe: HTTP ${res.status}`); // временная ошибка — не кэшируем
  const r = await res.json() as { user: User };
  return r.user;
}

export async function fetchUser(id: number): Promise<User> {
  const r = await json<{ user: User }>(await fetch(`/api/users/${id}.json`));
  return r.user;
}

export interface Person {
  id: number;
  login?: string;
  email?: string;
  firstname: string;
  middlename?: string;
  lastname: string;
  job_title?: string;
  department?: Named;
}

/** Профиль: сперва плагин People (должность/отдел), если его нет — обычный /users */
export async function fetchPerson(id: number): Promise<Person> {
  try {
    const r = await json<{ person: Person }>(await fetch(`/api/people/${id}.json`));
    return r.person;
  } catch {
    const u = await fetchUser(id);
    return { id: u.id, login: u.login, email: u.mail, firstname: u.firstname, lastname: u.lastname };
  }
}

interface IssueQuery {
  projectId?: number;
  parentId?: number;
  assignedToMe?: boolean;
  /** Задачи, где текущий пользователь стоит наблюдателем (issues.json?watcher_id=me). */
  watchedByMe?: boolean;
  closed?: boolean;
  /** Показывать задачи в любом статусе (status_id=*), а не только открытые. */
  allStatuses?: boolean;
  /** Сохранённый фильтр Redmine (queries.json) — сам несёт условия и сортировку. */
  queryId?: number;
  /** Все задачи версии (для страницы релизов); подразумевает status_id=*. */
  fixedVersionId?: number;
}

const MAX_ISSUES = 300;

export async function fetchIssues(q: IssueQuery): Promise<{ issues: Issue[]; total: number }> {
  const params = new URLSearchParams({
    limit: '100',
    sort: 'updated_on:desc',
  });
  // query_id уже несёт свои фильтр и статусы — не навязываем status_id
  if (q.queryId) params.set('query_id', String(q.queryId));
  else if (q.fixedVersionId || q.allStatuses) params.set('status_id', '*');
  else params.set('status_id', q.closed ? 'closed' : 'open');
  if (q.projectId) params.set('project_id', String(q.projectId));
  if (q.parentId) params.set('parent_id', String(q.parentId));
  if (q.fixedVersionId) params.set('fixed_version_id', String(q.fixedVersionId));
  if (q.assignedToMe) params.set('assigned_to_id', 'me');
  if (q.watchedByMe) params.set('watcher_id', 'me');

  params.set('offset', '0');
  const first = await json<IssuesResponse>(await fetch(`/api/issues.json?${params}`));
  const offsets: number[] = [];
  for (let offset = 100; offset < Math.min(first.total_count, MAX_ISSUES); offset += 100) offsets.push(offset);
  const pages = await Promise.all(offsets.map(async (offset) => {
    const pageParams = new URLSearchParams(params);
    pageParams.set('offset', String(offset));
    return json<IssuesResponse>(await fetch(`/api/issues.json?${pageParams}`));
  }));
  return { issues: [...first.issues, ...pages.flatMap((page) => page.issues)], total: first.total_count };
}

export async function fetchIssue(id: number): Promise<Issue> {
  const r = await json<{ issue: Issue }>(
    await fetch(`/api/issues/${id}.json?include=children,relations,journals,attachments,allowed_statuses,watchers`),
  );
  return r.issue;
}

/**
 * Один свежий срез для дашборда: самые недавно изменённые задачи по фильтру, без пагинации.
 * Список Redmine не отдаёт журналы — их доподкачиваем адресно через {@link fetchIssueJournals}.
 */
export async function fetchRecentIssues(q: IssueQuery, limit = 20): Promise<Issue[]> {
  const params = new URLSearchParams({ limit: String(limit), offset: '0', sort: 'updated_on:desc' });
  if (q.queryId) params.set('query_id', String(q.queryId));
  else if (q.allStatuses) params.set('status_id', '*');
  else params.set('status_id', q.closed ? 'closed' : 'open');
  if (q.projectId) params.set('project_id', String(q.projectId));
  if (q.assignedToMe) params.set('assigned_to_id', 'me');
  if (q.watchedByMe) params.set('watcher_id', 'me');
  const r = await json<IssuesResponse>(await fetch(`/api/issues.json?${params}`));
  return r.issues;
}

/** Только журналы задачи (комментарии + история полей) — для булетов «что поменялось» в дашборде. */
export async function fetchIssueJournals(id: number): Promise<Issue> {
  const r = await json<{ issue: Issue }>(await fetch(`/api/issues/${id}.json?include=journals`));
  return r.issue;
}

export function issueWorkflowKey(issue: Pick<Issue, 'project' | 'tracker' | 'status'>): string {
  return `${issue.project.id}:${issue.tracker.id}:${issue.status.id}`;
}

export interface BoardWorkflow {
  /** Разрешённые статусы для одной комбинации проект/трекер/текущий статус. */
  transitions: Record<string, number[]>;
  /** Объединение текущих и реально достижимых статусов — набор колонок доски. */
  statusIds: number[];
}

/**
 * В Redmine нет публичного project-workflow endpoint. Берём один образец каждой
 * комбинации проект/трекер/статус и читаем allowed_statuses из issue show.
 */
export async function fetchBoardWorkflow(issues: Issue[]): Promise<BoardWorkflow> {
  const representatives = new Map<string, Issue>();
  for (const issue of issues) {
    const key = issueWorkflowKey(issue);
    if (!representatives.has(key)) representatives.set(key, issue);
  }

  const entries = [...representatives.entries()];
  const transitions: Record<string, number[]> = {};
  const statusIds = new Set(issues.map((issue) => issue.status.id));
  let cursor = 0;
  const workers = Array.from({ length: Math.min(6, entries.length) }, async () => {
    while (cursor < entries.length) {
      const [key, issue] = entries[cursor++];
      try {
        const response = await json<{ issue: Issue }>(
          await fetch(`/api/issues/${issue.id}.json?include=allowed_statuses`),
        );
        const allowed = response.issue.allowed_statuses?.map((status) => status.id) ?? [issue.status.id];
        transitions[key] = [...new Set([issue.status.id, ...allowed])];
      } catch {
        transitions[key] = [issue.status.id];
      }
      for (const id of transitions[key]) statusIds.add(id);
    }
  });
  await Promise.all(workers);
  return { transitions, statusIds: [...statusIds] };
}

export async function fetchSubtasks(parentId: number): Promise<Issue[]> {
  const r = await json<IssuesResponse>(
    await fetch(`/api/issues.json?parent_id=${parentId}&status_id=*&limit=100&sort=id`),
  );
  return r.issues;
}

export async function fetchIssuesByIds(ids: number[]): Promise<Issue[]> {
  if (!ids.length) return [];
  const r = await json<IssuesResponse>(
    await fetch(`/api/issues.json?issue_id=${ids.join(',')}&status_id=*&limit=100`),
  );
  return r.issues;
}

export async function fetchTimeEntries(issueId: number): Promise<TimeEntry[]> {
  const r = await json<{ time_entries: TimeEntry[] }>(
    await fetch(`/api/time_entries.json?issue_id=${issueId}&limit=100`),
  );
  return r.time_entries;
}

export interface SearchResult {
  id: number;
  title: string;
  type: string;
  url: string;
  datetime: string;
}

export async function searchIssues(q: string): Promise<SearchResult[]> {
  const directId = q.trim().match(/^#?(\d+)$/)?.[1];
  if (directId) {
    const response = await fetch(`/api/issues/${directId}.json`);
    if (response.ok) {
      const { issue } = await response.json() as { issue: Issue };
      return [{
        id: issue.id,
        title: `#${issue.id} ${issue.subject}`,
        type: 'issue',
        url: `/issues/${issue.id}`,
        datetime: issue.updated_on,
      }];
    }
  }

  const r = await json<{ results: SearchResult[] }>(
    await fetch(`/api/search.json?q=${encodeURIComponent(q)}&issues=1&limit=10`),
  );
  return r.results.filter((x) => x.type.startsWith('issue'));
}

export interface CustomFieldDef {
  id: number;
  name: string;
  field_format: string;
  multiple?: boolean;
  possible_values?: { value: string; label?: string }[];
}

export async function fetchCustomFields(): Promise<CustomFieldDef[]> {
  try {
    const r = await json<{ custom_fields: CustomFieldDef[] }>(await fetch('/api/custom_fields.json'));
    return r.custom_fields;
  } catch {
    return [];
  }
}

export async function fetchTrackers(): Promise<Named[]> {
  const r = await json<{ trackers: Named[] }>(await fetch('/api/trackers.json'));
  return r.trackers;
}

export interface ProjectDetails extends Project {
  trackers: Named[];
  issue_categories?: IssueCategory[];
  enabled_modules?: Named[];
}

export async function fetchProjectDetails(projectId: number): Promise<ProjectDetails> {
  const r = await json<{ project: ProjectDetails }>(
    await fetch(`/api/projects/${projectId}.json?include=trackers,issue_categories,enabled_modules`),
  );
  return r.project;
}

/**
 * Какие разделы вообще показывать у проекта. Модули включаются на уровне проекта,
 * поэтому вкладки Timeline/Docs/Files прячем там, где Redmine их не отдаёт.
 */
export async function fetchProjectModules(projectId: number): Promise<string[]> {
  const r = await json<{ project: { enabled_modules?: Named[] } }>(
    await fetch(`/api/projects/${projectId}.json?include=enabled_modules`),
  );
  return (r.project.enabled_modules ?? []).map((m) => m.name);
}

// ─── Wiki (раздел Docs) ────────────────────────────────────────────────────────

/** В URL Redmine хранит заголовки с подчёркиваниями, а в тексте `[[ссылки]]` — с пробелами. */
export function wikiSlug(title: string): string {
  return encodeURIComponent(title.trim().replace(/\s+/g, '_'));
}

export function wikiTitleFromSlug(slug: string): string {
  return slug.replace(/_/g, ' ');
}

export async function fetchWikiIndex(projectId: number): Promise<WikiPageSummary[]> {
  const r = await json<{ wiki_pages: WikiPageSummary[] }>(
    await fetch(`/api/projects/${projectId}/wiki/index.json`),
  );
  return r.wiki_pages;
}

export async function fetchWikiPage(projectId: number, title: string): Promise<WikiPage> {
  const r = await json<{ wiki_page: WikiPage }>(
    await fetch(`/api/projects/${projectId}/wiki/${wikiSlug(title)}.json?include=attachments`),
  );
  return r.wiki_page;
}

/**
 * Создание и обновление — один и тот же PUT. `version` включает оптимистичную блокировку
 * Redmine: если страницу поменяли параллельно, вернётся 409, и мы не затираем чужую правку.
 */
export async function saveWikiPage(
  projectId: number,
  title: string,
  patch: { text: string; comments?: string; version?: number },
): Promise<void> {
  const res = await fetch(`/api/projects/${projectId}/wiki/${wikiSlug(title)}.json`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wiki_page: patch }),
  });
  if (res.ok || res.status === 204) return;
  if (res.status === 409) {
    throw new Error('Страницу изменили, пока вы редактировали. Обновите её и перенесите правки.');
  }
  if (res.status === 403) throw new Error('Нет прав на редактирование этой вики-страницы.');
  let detail = '';
  try {
    const body = await res.json() as { errors?: string[] };
    if (body.errors?.length) detail = `: ${body.errors.join(', ')}`;
  } catch {
    /* Redmine часто отвечает пустым телом */
  }
  throw new Error(`Не удалось сохранить страницу (HTTP ${res.status}${detail})`);
}

// ─── Files ─────────────────────────────────────────────────────────────────────

/**
 * Модуль «Файлы». `documents.json` на проверенном инстансе отдаёт 403,
 * поэтому раздел Files строим именно на files.json.
 */
export async function fetchProjectFiles(projectId: number): Promise<ProjectFile[]> {
  const r = await json<{ files: ProjectFile[] }>(await fetch(`/api/projects/${projectId}/files.json`));
  return r.files;
}

// ─── Filters (сохранённые фильтры) ──────────────────────────────────────────────

/** Все видимые сохранённые фильтры. Для проекта показываем глобальные + этого проекта. */
export async function fetchQueries(): Promise<SavedQuery[]> {
  const r = await json<{ queries: SavedQuery[] }>(await fetch('/api/queries.json?limit=100'));
  return r.queries;
}

/**
 * «Избранное» (механизм-сердечко Redmine) собирается общим сохранённым фильтром.
 * Отдельного API у избранного нет, поэтому опознаём фильтр по имени: глобальные
 * приоритетнее проектных. Пользователь может переопределить выбор вручную.
 */
export function findFavoritesQueryId(queries: SavedQuery[]): number | null {
  const isFav = (q: SavedQuery) => /избранн|favorit|сердеч/i.test(q.name);
  const global = queries.find((q) => q.project_id === null && isFav(q));
  return (global ?? queries.find(isFav))?.id ?? null;
}

// ─── News ────────────────────────────────────────────────────────────────────

export async function fetchNews(projectId: number): Promise<NewsItem[]> {
  const r = await json<{ news: NewsItem[] }>(
    await fetch(`/api/projects/${projectId}/news.json?limit=50`),
  );
  return r.news;
}

// ─── Releases (роадмап) ────────────────────────────────────────────────────────

/**
 * Версии проекта + число всех/закрытых задач в каждой. Списочный issues.json с limit=1
 * отдаёт total_count, поэтому прогресс считаем по нему, не выкачивая сами задачи.
 */
export async function fetchReleases(projectId: number): Promise<ReleaseVersion[]> {
  const versions = await fetchVersions(projectId);
  const counts = await Promise.all(versions.map(async (version) => {
    const count = async (statusId: string) => {
      const params = new URLSearchParams({ project_id: String(projectId), fixed_version_id: String(version.id), status_id: statusId, limit: '1' });
      try {
        return (await json<IssuesResponse>(await fetch(`/api/issues.json?${params}`))).total_count;
      } catch {
        return 0;
      }
    };
    const [total, closed] = await Promise.all([count('*'), count('closed')]);
    return { ...version, total, closed };
  }));
  return counts;
}

export async function fetchVersions(projectId: number): Promise<Version[]> {
  const r = await json<{ versions: Version[] }>(await fetch(`/api/projects/${projectId}/versions.json`));
  return r.versions;
}

export async function fetchIssueCategories(projectId: number): Promise<IssueCategory[]> {
  const r = await json<{ issue_categories: IssueCategory[] }>(
    await fetch(`/api/projects/${projectId}/issue_categories.json`),
  );
  return r.issue_categories;
}

export async function fetchProjectUsers(projectId: number): Promise<User[]> {
  const users = new Map<number, User>();
  type MembershipPage = {
      memberships: { user?: User & { name?: string } }[];
      total_count: number;
  };
  const first = await json<MembershipPage>(await fetch(`/api/projects/${projectId}/memberships.json?limit=100&offset=0`));
  const offsets: number[] = [];
  for (let offset = 100; offset < Math.min(first.total_count, 5000); offset += 100) offsets.push(offset);
  const rest = await Promise.all(offsets.map(async (offset) =>
    json<MembershipPage>(await fetch(`/api/projects/${projectId}/memberships.json?limit=100&offset=${offset}`)),
  ));
  for (const r of [first, ...rest]) {
    for (const membership of r.memberships) {
      const user = membership.user;
      if (!user) continue;
      const nameParts = user.name?.trim().split(/\s+/) ?? [];
      users.set(user.id, {
        ...user,
        firstname: user.firstname ?? nameParts.slice(1).join(' '),
        lastname: user.lastname ?? nameParts[0] ?? user.login ?? `#${user.id}`,
      });
    }
  }
  return [...users.values()].sort((a, b) =>
    `${a.lastname} ${a.firstname}`.localeCompare(`${b.lastname} ${b.firstname}`, 'ru'),
  );
}

export async function addWatcher(issueId: number, userId: number): Promise<void> {
  const res = await fetch(`/api/issues/${issueId}/watchers.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: userId }),
  });
  if (!res.ok) throw new Error(`Не удалось добавить наблюдателя (HTTP ${res.status})`);
}

export async function removeWatcher(issueId: number, userId: number): Promise<void> {
  const res = await fetch(`/api/issues/${issueId}/watchers/${userId}.json`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`Не удалось удалить наблюдателя (HTTP ${res.status})`);
}

export interface DirectoryUser {
  id: number;
  name: string;
  login?: string;
  email?: string;
  first?: string;
  last?: string;
}

/**
 * Справочник пользователей с логинами и почтой — нужен для резолва @упоминаний в имя и для автодополнения.
 * memberships.json логинов не отдаёт, поэтому берём People через серверный /api/_directory
 * (он ходит в Redmine один раз и кэширует на сутки — общий кэш для всех клиентов).
 * Заодно прогреваем кэш карточек профиля (person:id), чтобы карточка открывалась без запроса.
 */
export async function fetchUserDirectory(memberIds: number[]): Promise<DirectoryUser[]> {
  if (!memberIds.length) return [];
  try {
    const res = await fetch(`/api/_directory?ids=${memberIds.join(',')}`);
    if (!res.ok) return [];
    const people = await res.json() as Person[];
    for (const person of people) writeCache(`person:${person.id}`, person);
    return people.map((person) => ({
      id: person.id,
      name: `${person.lastname} ${person.firstname}${person.middlename ? ' ' + person.middlename : ''}`.trim() || person.login || `#${person.id}`,
      login: person.login,
      email: person.email,
      first: person.firstname,
      last: person.lastname,
    }));
  } catch {
    return [];
  }
}

/**
 * Весь справочник сотрудников (тонкий: id/имя/логин) — чтобы резолвить @упоминания даже на тех,
 * кто не участник проекта. Сервер собирает и кэширует список на сутки.
 */
export async function fetchAllEmployees(): Promise<DirectoryUser[]> {
  try {
    const res = await fetch('/api/_directory?all=1');
    if (!res.ok) return [];
    const people = await res.json() as Person[];
    return people.map((person) => ({
      id: person.id,
      name: `${person.lastname} ${person.firstname}${person.middlename ? ' ' + person.middlename : ''}`.trim() || person.login || `#${person.id}`,
      login: person.login,
      email: person.email,
      first: person.firstname,
      last: person.lastname,
    }));
  } catch {
    return [];
  }
}

export async function updateJournal(
  id: number,
  patch: { notes: string; private_notes?: boolean },
): Promise<void> {
  const res = await fetch(`/api/journals/${id}.json`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ journal: patch }),
  });
  if (res.ok) return;
  let detail = '';
  try {
    const body = await res.json() as { errors?: string[] };
    if (body.errors?.length) detail = `: ${body.errors.join(', ')}`;
  } catch {
    /* Redmine часто возвращает пустое тело для 403/404/405 */
  }
  if ([403, 404, 405].includes(res.status)) {
    throw new Error(`Этот Redmine не разрешает изменять комментарий (HTTP ${res.status}${detail})`);
  }
  throw new Error(`Не удалось изменить комментарий (HTTP ${res.status}${detail})`);
}

export async function updateIssue(
  id: number,
  patch: {
    status_id?: number;
    assigned_to_id?: number;
    notes?: string;
    private_notes?: boolean;
    priority_id?: number;
    done_ratio?: number;
    custom_field_values?: Record<string, string>;
  },
): Promise<void> {
  const res = await fetch(`/api/issues/${id}.json`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ issue: patch }),
  });
  if (!res.ok) {
    let detail = '';
    try {
      const body = await res.json();
      if (body?.errors) detail = `: ${body.errors.join(', ')}`;
    } catch {
      /* пустое тело */
    }
    throw new Error(`Не удалось обновить задачу (HTTP ${res.status}${detail})`);
  }
}

export async function createIssue(patch: {
  project_id: number;
  tracker_id: number;
  subject: string;
  description?: string;
  assigned_to_id?: number;
  priority_id?: number;
  fixed_version_id?: number;
  estimated_hours?: number;
  parent_issue_id?: number;
}): Promise<Issue> {
  const response = await json<{ issue: Issue }>(await fetch('/api/issues.json', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ issue: patch }),
  }));
  return response.issue;
}

export async function logTime(issueId: number, hours: number, activityId: number | null, comments: string): Promise<void> {
  const time_entry: Record<string, unknown> = { issue_id: issueId, hours, comments };
  if (activityId) time_entry.activity_id = activityId;
  const res = await fetch('/api/time_entries.json', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ time_entry }),
  });
  if (!res.ok) throw new Error(`Не удалось записать время (HTTP ${res.status})`);
}
