import type { Issue, IssueStatus, Journal, JournalDetail, Named, Priority } from './types';
import { parseReply } from './activity-model';

/**
 * Дашборд-лента: для каждой задачи берём последние события из её журнала и сжимаем
 * их в короткие булеты («сменил статус», «коммент», …), чтобы «что поменялось» было
 * видно сразу, не заходя в карточку. Полноценные форматтеры истории живут в
 * activity-formatters, но там нужны полные справочники — здесь достаточно статусов,
 * приоритетов и карты имён.
 */

export type BulletKind = 'comment' | 'status' | 'assignee' | 'field' | 'created';

export interface DashboardBullet {
  id: string;
  date: string;
  author?: Named;
  kind: BulletKind;
  /** Готовый текст булета. Для kind==='status' пустой — статус рисуется леденцом. */
  text: string;
  /** Для kind==='status' — id нового статуса. */
  statusId?: number;
  /** Сколько вложений приложено вместе с этим комментарием (скрепка с числом). */
  attachCount?: number;
}

export interface BulletContext {
  statuses: IssueStatus[];
  priorities: Priority[];
  /** id пользователя → отображаемое имя (собирается из уже загруженных задач). */
  nameById: Map<number, string>;
}

const FIELD_LABELS: Record<string, string> = {
  done_ratio: 'готовность',
  subject: 'тему',
  description: 'описание',
  fixed_version_id: 'версию',
  tracker_id: 'трекер',
  category_id: 'категорию',
  due_date: 'срок',
  start_date: 'дату начала',
  estimated_hours: 'оценку',
  parent_id: 'родителя',
};

/** Textile-разметку в булете не рендерим — сводим коммент к короткой строке. */
export function commentSnippet(notes: string, maxLength = 90): string {
  const plain = notes
    .replace(/\r/g, '')
    .replace(/!\S+!/g, '')
    .replace(/^h[1-6]\.\s*/gim, '')
    .replace(/"([^"]+)":\S+/g, '$1')
    .replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, '$1')
    .replace(/^[>#]+\s?/gim, '')
    .replace(/^[*#-]\s+/gim, '')
    .replace(/[*_+@]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > maxLength ? `${plain.slice(0, maxLength).trimEnd()}…` : plain;
}

function personName(rawId: string | null | undefined, ctx: BulletContext): string {
  if (!rawId) return '';
  return ctx.nameById.get(Number(rawId)) ?? `#${rawId}`;
}

function formatDate(raw: string): string {
  const date = new Date(`${raw}T00:00:00`);
  return Number.isNaN(date.getTime()) ? raw : date.toLocaleDateString('ru-RU');
}

function pluralAttach(n: number): string {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return 'вложение';
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return 'вложения';
  return 'вложений';
}

/** Одно нефайловое изменение поля → булет (статус/исполнитель/приоритет/…). */
function detailBullet(detail: JournalDetail, base: Omit<DashboardBullet, 'kind' | 'text'>, ctx: BulletContext): DashboardBullet | null {
  if (detail.property === 'relation') {
    return { ...base, kind: 'field', text: detail.new_value ? 'добавил связь' : 'удалил связь' };
  }
  if (detail.property === 'cf') {
    return { ...base, kind: 'field', text: 'обновил поле' };
  }
  switch (detail.name) {
    case 'status_id': {
      const id = Number(detail.new_value);
      if (!Number.isFinite(id)) return { ...base, kind: 'field', text: 'сменил статус' };
      return { ...base, kind: 'status', text: '', statusId: id };
    }
    case 'assigned_to_id': {
      const to = personName(detail.new_value, ctx);
      return { ...base, kind: 'assignee', text: to ? `назначил: ${to}` : 'снял исполнителя' };
    }
    case 'priority_id': {
      const name = ctx.priorities.find((p) => p.id === Number(detail.new_value))?.name ?? detail.new_value ?? '';
      return { ...base, kind: 'field', text: `приоритет → ${name}` };
    }
    case 'done_ratio':
      return { ...base, kind: 'field', text: `готовность → ${detail.new_value ?? 0}%` };
    case 'due_date':
    case 'start_date': {
      const label = FIELD_LABELS[detail.name];
      return { ...base, kind: 'field', text: detail.new_value ? `${label} → ${formatDate(detail.new_value)}` : `убрал ${label}` };
    }
    default: {
      const label = FIELD_LABELS[detail.name] ?? detail.name;
      return { ...base, kind: 'field', text: `изменил ${label}` };
    }
  }
}

/**
 * Булеты одной записи журнала. Вложения схлопываются: без комментария — «добавил N
 * вложений» одной строкой; с комментарием — сам комментарий несёт счётчик-скрепку
 * (attachCount), отдельными строками файлы не раздуваем.
 */
function journalBullets(journal: Journal, ctx: BulletContext): DashboardBullet[] {
  const date = journal.created_on;
  const base = { id: `j${journal.id}`, date, author: journal.user };
  const details = journal.details ?? [];
  const attachAdds = details.filter((d) => d.property === 'attachment' && d.new_value).length;
  const attachRemoves = details.filter((d) => d.property === 'attachment' && !d.new_value).length;
  const hasNotes = !!journal.notes?.trim();

  const bullets: DashboardBullet[] = [];
  if (hasNotes) {
    bullets.push({
      ...base,
      kind: 'comment',
      text: commentSnippet(parseReply(journal.notes).displayNotes || journal.notes),
      attachCount: attachAdds || undefined,
    });
  } else if (attachAdds > 0) {
    bullets.push({ ...base, kind: 'field', text: attachAdds === 1 ? 'добавил вложение' : `добавил ${attachAdds} ${pluralAttach(attachAdds)}`, attachCount: attachAdds });
  } else if (attachRemoves > 0) {
    bullets.push({ ...base, kind: 'field', text: attachRemoves === 1 ? 'удалил вложение' : `удалил ${attachRemoves} ${pluralAttach(attachRemoves)}` });
  }

  details.forEach((detail, index) => {
    if (detail.property === 'attachment') return; // уже схлопнуты выше
    if (!detail.name && !detail.property) return;
    const bullet = detailBullet(detail, { ...base, id: `j${journal.id}:${index}` }, ctx);
    if (bullet) bullets.push(bullet);
  });
  return bullets;
}

/**
 * Последние `max` булетов задачи, свежие сверху. История берётся из уже загруженных
 * журналов (issue с include=journals). Если журналов нет — показываем событие создания.
 */
export function issueBullets(issue: Issue, ctx: BulletContext, max = 3): DashboardBullet[] {
  const journals = [...(issue.journals ?? [])].sort((a, b) => Date.parse(b.created_on) - Date.parse(a.created_on));
  const bullets: DashboardBullet[] = [];
  for (const journal of journals) {
    if (bullets.length >= max) break;
    for (const bullet of journalBullets(journal, ctx)) {
      bullets.push(bullet);
      if (bullets.length >= max) break;
    }
  }
  if (bullets.length < max) {
    bullets.push({ id: `created:${issue.id}`, date: issue.created_on, author: issue.author, kind: 'created', text: 'создал задачу' });
  }
  return bullets;
}

/** Карта id→имя из всех Named, которые встречаются в задачах и их журналах. */
export function collectNames(issues: Issue[]): Map<number, string> {
  const map = new Map<number, string>();
  const add = (person?: Named) => {
    if (person?.id && person.name) map.set(person.id, person.name);
  };
  for (const issue of issues) {
    add(issue.author);
    add(issue.assigned_to);
    issue.watchers?.forEach(add);
    for (const journal of issue.journals ?? []) {
      add(journal.user);
      add(journal.updated_by);
    }
  }
  return map;
}

// ─── «Что нового с прошлого визита» ────────────────────────────────────────────

export type SeenMap = Record<number, string>;

export interface SeenState {
  /** Время последнего просмотра дашборда — порог для задач, которых раньше не видели. */
  lastVisit: string | null;
  /** id задачи → её updated_on на момент, когда её последний раз «прочитали». */
  seen: SeenMap;
}

export const EMPTY_SEEN: SeenState = { lastVisit: null, seen: {} };

/** Изменилась ли задача после того, как её видели в прошлый раз. */
export function isNew(issue: Pick<Issue, 'id' | 'updated_on'>, state: SeenState): boolean {
  const prev = state.seen[issue.id];
  const threshold = prev ?? state.lastVisit;
  return !!threshold && Date.parse(issue.updated_on) > Date.parse(threshold);
}

/** Пометить показанные задачи прочитанными: обновляем их отметки и время визита. */
export function markSeen(issues: Pick<Issue, 'id' | 'updated_on'>[], state: SeenState): SeenState {
  const seen: SeenMap = { ...state.seen };
  for (const issue of issues) seen[issue.id] = issue.updated_on;
  return { lastVisit: new Date().toISOString(), seen };
}
