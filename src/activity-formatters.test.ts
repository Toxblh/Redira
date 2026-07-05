import { describe, expect, it } from 'vitest';
import { formatHistoryEvent, formatRelativeTime, type ActivityLookups } from './activity-formatters';
import type { HistoryEvent } from './activity-model';

const lookups: ActivityLookups = {
  statuses: [{ id: 2, name: 'В работе' }],
  priorities: [{ id: 3, name: 'Высокий', active: true, is_default: false }],
  trackers: [{ id: 4, name: 'Ошибка' }],
  versions: [{ id: 5, name: '1.0' }],
  categories: [{ id: 6, name: 'Backend' }],
  users: [{ id: 7, firstname: 'Иван', lastname: 'Иванов' }],
  customFields: [{ id: 8, name: 'Команда', field_format: 'list', possible_values: [{ value: 'a', label: 'Альфа' }] }],
  attachments: [{ id: 9, filename: 'spec.pdf', filesize: 1, content_url: '/attachments/9', created_on: '' }],
};

function event(property: string, name: string, oldValue: string | null, newValue: string | null): HistoryEvent {
  return { type: 'history', id: 'h', journalId: 1, date: '2025-01-01', sequence: 1, detail: { property, name, old_value: oldValue, new_value: newValue } };
}

describe('activity formatters', () => {
  it('resolves statuses, users, custom fields, attachments and relations', () => {
    expect(formatHistoryEvent(event('attr', 'status_id', null, '2'), lookups).newValue).toMatchObject({ kind: 'status', text: 'В работе' });
    expect(formatHistoryEvent(event('attr', 'assigned_to_id', null, '7'), lookups).newValue.text).toBe('Иванов Иван');
    expect(formatHistoryEvent(event('cf', '8', null, 'a'), lookups).newValue.text).toBe('Альфа');
    expect(formatHistoryEvent(event('attachment', '9', null, '9'), lookups).newValue.text).toBe('spec.pdf');
    expect(formatHistoryEvent(event('relation', '1', null, '42'), lookups).newValue).toMatchObject({ kind: 'issue', id: 42 });
  });

  it('uses a safe raw-value fallback for unknown fields', () => {
    const result = formatHistoryEvent(event('attr', 'mystery', 'old', 'new'), lookups);
    expect(result.action).toBe('обновил mystery');
    expect(result.newValue.text).toBe('new');
  });

  it('switches from relative to absolute time for old events', () => {
    const now = new Date('2025-01-10T12:00:00Z');
    expect(formatRelativeTime('2025-01-10T11:55:00Z', now)).toBe('5 минут назад');
    expect(formatRelativeTime('2025-01-01T12:00:00Z', now)).toContain('2025');
  });
});
