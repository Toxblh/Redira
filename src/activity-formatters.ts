import type { CustomFieldDef } from './api';
import type { HistoryEvent } from './activity-model';
import type { Attachment, IssueCategory, IssueStatus, Named, Priority, User, Version } from './types';

export interface ActivityLookups {
  statuses: IssueStatus[];
  priorities: Priority[];
  trackers: Named[];
  versions: Version[];
  categories: IssueCategory[];
  users: User[];
  customFields: CustomFieldDef[];
  attachments: Attachment[];
}

export type FormattedValueKind = 'text' | 'status' | 'priority' | 'user' | 'issue' | 'empty';

export interface FormattedValue {
  kind: FormattedValueKind;
  text: string;
  id?: number;
}

export interface FormattedHistory {
  label: string;
  action: string;
  oldValue: FormattedValue;
  newValue: FormattedValue;
}

const FIELD_NAMES: Record<string, string> = {
  status_id: 'статус',
  assigned_to_id: 'исполнителя',
  priority_id: 'приоритет',
  done_ratio: 'готовность',
  subject: 'тему',
  description: 'описание',
  fixed_version_id: 'версию',
  tracker_id: 'трекер',
  category_id: 'категорию',
  due_date: 'срок',
  start_date: 'дату начала',
  estimated_hours: 'оценку',
  parent_id: 'родительскую задачу',
  is_private: 'приватность',
};

const EMPTY: FormattedValue = { kind: 'empty', text: 'Не задано' };

function byId<T extends { id: number }>(items: T[], value: string): T | undefined {
  return items.find((item) => item.id === Number(value));
}

function userName(user: User): string {
  return [user.lastname, user.firstname].filter(Boolean).join(' ') || user.login || `#${user.id}`;
}

function localizedNumber(value: string): string {
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed.toLocaleString('ru-RU') : value;
}

function valueFor(name: string, property: string, raw: string | null | undefined, lookups: ActivityLookups): FormattedValue {
  if (raw == null || raw === '') return EMPTY;
  if (name === 'status_id') {
    const item = byId(lookups.statuses, raw);
    return { kind: 'status', text: item?.name ?? raw, id: item?.id ?? (Number(raw) || undefined) };
  }
  if (name === 'priority_id') {
    const item = byId(lookups.priorities, raw);
    return { kind: 'priority', text: item?.name ?? raw, id: item?.id ?? (Number(raw) || undefined) };
  }
  if (name === 'assigned_to_id') {
    const item = byId(lookups.users, raw);
    return { kind: 'user', text: item ? userName(item) : raw, id: item?.id ?? (Number(raw) || undefined) };
  }
  if (name === 'tracker_id') return { kind: 'text', text: byId(lookups.trackers, raw)?.name ?? raw };
  if (name === 'fixed_version_id') return { kind: 'text', text: byId(lookups.versions, raw)?.name ?? raw };
  if (name === 'category_id') return { kind: 'text', text: byId(lookups.categories, raw)?.name ?? raw };
  if (name === 'parent_id' || property === 'relation') {
    const issueId = Number(raw.replace(/^#/, ''));
    return Number.isFinite(issueId) ? { kind: 'issue', text: `#${issueId}`, id: issueId } : { kind: 'text', text: raw };
  }
  if (name === 'done_ratio') return { kind: 'text', text: `${localizedNumber(raw)}%` };
  if (name === 'estimated_hours' || name === 'spent_hours') return { kind: 'text', text: `${localizedNumber(raw)} ч` };
  if (name === 'start_date' || name === 'due_date') {
    const date = new Date(`${raw}T00:00:00`);
    return { kind: 'text', text: Number.isNaN(date.getTime()) ? raw : date.toLocaleDateString('ru-RU') };
  }
  if (property === 'cf') {
    const def = lookups.customFields.find((field) => field.id === Number(name));
    const possible = def?.possible_values?.find((item) => item.value === raw);
    return { kind: 'text', text: possible?.label ?? raw };
  }
  if (property === 'attachment') {
    const attachment = byId(lookups.attachments, raw);
    return { kind: 'text', text: attachment?.filename ?? raw };
  }
  return { kind: 'text', text: raw };
}

export function formatHistoryEvent(event: HistoryEvent, lookups: ActivityLookups): FormattedHistory {
  const { detail } = event;
  const customField = detail.property === 'cf'
    ? lookups.customFields.find((field) => field.id === Number(detail.name))
    : undefined;
  const label = customField?.name ?? FIELD_NAMES[detail.name] ?? (detail.name || detail.property || 'поле');
  let action = ['status_id', 'assigned_to_id', 'priority_id'].includes(detail.name)
    ? `изменил ${label}`
    : `обновил ${label}`;

  if (detail.property === 'attachment') {
    action = detail.new_value ? 'добавил вложение' : 'удалил вложение';
  } else if (detail.property === 'relation') {
    action = detail.new_value ? 'добавил связь' : 'удалил связь';
  }

  let oldValue = valueFor(detail.name, detail.property, detail.old_value, lookups);
  let newValue = valueFor(detail.name, detail.property, detail.new_value, lookups);
  if (detail.property === 'attachment') {
    const filename = detail.new_value || detail.old_value;
    const attachment = byId(lookups.attachments, detail.name);
    const value = { kind: 'text' as const, text: attachment?.filename ?? filename ?? detail.name };
    if (detail.new_value) newValue = value;
    else oldValue = value;
  }
  return { label, action, oldValue, newValue };
}

export function formatAbsoluteDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('ru-RU', {
    day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function plural(value: number, one: string, few: string, many: string): string {
  const n10 = value % 10;
  const n100 = value % 100;
  if (n10 === 1 && n100 !== 11) return one;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
  return many;
}

export function formatRelativeTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const seconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));
  if (seconds < 45) return 'только что';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} ${plural(minutes, 'минуту', 'минуты', 'минут')} назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${plural(hours, 'час', 'часа', 'часов')} назад`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} ${plural(days, 'день', 'дня', 'дней')} назад`;
  return formatAbsoluteDate(iso);
}
