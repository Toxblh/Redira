export interface Named {
  id: number;
  name: string;
  login?: string;
}

export interface Project {
  id: number;
  name: string;
  identifier: string;
  parent?: Named;
}

export interface IssueStatus {
  id: number;
  name: string;
  is_closed?: boolean;
}

export interface Priority {
  id: number;
  name: string;
  is_default: boolean;
  active: boolean;
}

export interface CustomField {
  id: number;
  name: string;
  value: string | string[] | null;
}

export interface Issue {
  id: number;
  project: Named;
  tracker: Named;
  status: IssueStatus;
  priority: Named;
  author: Named;
  assigned_to?: Named;
  watchers?: Named[];
  parent?: { id: number };
  fixed_version?: Version | null;
  subject: string;
  description?: string;
  done_ratio: number;
  due_date?: string | null;
  start_date?: string | null;
  estimated_hours?: number | null;
  spent_hours?: number;
  total_estimated_hours?: number | null;
  total_spent_hours?: number;
  custom_fields?: CustomField[];
  created_on: string;
  updated_on: string;
  closed_on?: string | null;
  journals?: Journal[];
  children?: { id: number; tracker: Named; subject: string }[];
  relations?: Relation[];
  allowed_statuses?: IssueStatus[];
  attachments?: Attachment[];
}

export interface Relation {
  id: number;
  issue_id: number;
  issue_to_id: number;
  relation_type: string;
  delay?: number | null;
}

export interface Journal {
  id: number;
  user?: Named;
  notes: string;
  created_on: string;
  updated_on?: string;
  updated_by?: Named;
  private_notes?: boolean;
  details: JournalDetail[];
}

export interface JournalDetail {
  property: string;
  name: string;
  old_value?: string | null;
  new_value?: string | null;
}

export interface Version extends Named {
  status?: string;
  /** Дата выпуска — веха на Timeline. */
  due_date?: string | null;
}

export interface IssueCategory extends Named {
  assigned_to?: Named;
}

export interface Attachment {
  id: number;
  filename: string;
  filesize: number;
  content_type?: string;
  content_url: string;
  created_on?: string;
  author?: Named;
}

/** Строка из /projects/:id/wiki/index.json — без текста, только дерево и версии. */
export interface WikiPageSummary {
  title: string;
  parent?: { title: string };
  version: number;
  created_on: string;
  updated_on: string;
}

/** Полная страница из /projects/:id/wiki/:title.json. Текст в разметке инстанса (у нас Textile). */
export interface WikiPage extends WikiPageSummary {
  text: string;
  author?: Named;
  comments?: string;
  attachments?: Attachment[];
}

/** Файл из /projects/:id/files.json — модуль «Файлы», он же «Документы» в UI Redmine. */
export interface ProjectFile {
  id: number;
  filename: string;
  filesize: number;
  content_type?: string;
  description?: string;
  content_url: string;
  author?: Named;
  created_on: string;
  digest?: string;
  downloads?: number;
  version?: Named | null;
}

/** Сохранённый фильтр Redmine (queries.json) — аналог Jira saved filter / доски. */
export interface SavedQuery {
  id: number;
  name: string;
  is_public: boolean;
  project_id: number | null;
}

/** Новость проекта. Список сразу отдаёт description, поэтому детальный запрос не нужен. */
export interface NewsItem {
  id: number;
  project?: Named;
  author?: Named;
  title: string;
  summary?: string;
  description?: string;
  created_on: string;
}

/** Версия с посчитанными задачами — для страницы релизов (роадмапа). */
export interface ReleaseVersion extends Version {
  due_date?: string | null;
  total: number;
  closed: number;
}

export interface TimeEntry {
  id: number;
  user: Named;
  activity?: Named;
  hours: number;
  comments: string;
  spent_on: string;
  created_on: string;
}

export interface User {
  id: number;
  login?: string;
  firstname: string;
  lastname: string;
  mail?: string;
  created_on?: string;
  last_login_on?: string;
  custom_fields?: CustomField[];
}

export type IssuesResponse = { issues: Issue[]; total_count: number; offset: number; limit: number };
