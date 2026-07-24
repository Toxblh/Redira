import { describe, expect, it } from 'vitest';
import type { Issue, IssueStatus, Named, Priority } from './types';
import {
  collectNames,
  commentSnippet,
  EMPTY_SEEN,
  isNew,
  issueBullets,
  markSeen,
  type BulletContext,
  type SeenState,
} from './dashboard-model';

const statuses: IssueStatus[] = [
  { id: 1, name: 'Новая' },
  { id: 2, name: 'В работе' },
  { id: 3, name: 'Закрыта', is_closed: true },
];
const priorities: Priority[] = [
  { id: 5, name: 'Обычный', is_default: true, active: true },
  { id: 6, name: 'Высокий', is_default: false, active: true },
];

const ctx: BulletContext = {
  statuses,
  priorities,
  nameById: new Map([[42, 'Иванов Пётр'], [43, 'Петрова Анна']]),
};

function issue(overrides: Partial<Issue>): Issue {
  return {
    id: 100,
    project: { id: 1, name: 'P' },
    tracker: { id: 1, name: 'Задача' },
    status: statuses[1],
    priority: { id: 5, name: 'Обычный' },
    author: { id: 42, name: 'Иванов Пётр' },
    subject: 'Тест',
    done_ratio: 0,
    created_on: '2026-07-20T10:00:00Z',
    updated_on: '2026-07-24T10:00:00Z',
    ...overrides,
  };
}

describe('commentSnippet', () => {
  it('срезает textile-разметку и длину', () => {
    expect(commentSnippet('*жирный* и _курсив_ текст')).toBe('жирный и курсив текст');
    expect(commentSnippet('"ссылка":http://x.y осталась')).toBe('ссылка осталась');
    expect(commentSnippet('a'.repeat(200)).endsWith('…')).toBe(true);
  });
});

describe('issueBullets', () => {
  it('свежие события сверху: коммент и смена статуса', () => {
    const bullets = issueBullets(issue({
      journals: [
        {
          id: 1, user: { id: 43, name: 'Петрова Анна' }, notes: '', created_on: '2026-07-24T09:00:00Z',
          details: [{ property: 'attr', name: 'status_id', old_value: '1', new_value: '2' }],
        },
        {
          id: 2, user: { id: 43, name: 'Петрова Анна' }, notes: 'Проверил логи, всё ок', created_on: '2026-07-24T10:00:00Z',
          details: [],
        },
      ],
    }), ctx);

    expect(bullets[0]).toMatchObject({ kind: 'comment', text: 'Проверил логи, всё ок' });
    expect(bullets[1]).toMatchObject({ kind: 'status', statusId: 2 });
  });

  it('назначение исполнителя резолвит имя', () => {
    const [bullet] = issueBullets(issue({
      journals: [{
        id: 1, user: { id: 42, name: 'Иванов Пётр' }, notes: '', created_on: '2026-07-24T09:00:00Z',
        details: [{ property: 'attr', name: 'assigned_to_id', old_value: null, new_value: '43' }],
      }],
    }), ctx);
    expect(bullet).toMatchObject({ kind: 'assignee', text: 'назначил: Петрова Анна' });
  });

  it('вложения без комментария схлопываются в одну строку', () => {
    const [bullet, ...rest] = issueBullets(issue({
      journals: [{
        id: 1, user: { id: 42, name: 'Иванов Пётр' }, notes: '', created_on: '2026-07-24T09:00:00Z',
        details: [
          { property: 'attachment', name: '1', old_value: null, new_value: 'a.docx' },
          { property: 'attachment', name: '2', old_value: null, new_value: 'b.docx' },
          { property: 'attachment', name: '3', old_value: null, new_value: 'c.docx' },
        ],
      }],
    }), ctx);
    expect(bullet).toMatchObject({ kind: 'field', text: 'добавил 3 вложения' });
    expect(rest.filter((b) => b.kind === 'field')).toHaveLength(0); // не раздуваем на 3 строки
  });

  it('коммент с вложениями: сам коммент + счётчик-скрепка', () => {
    const [bullet] = issueBullets(issue({
      journals: [{
        id: 1, user: { id: 43, name: 'Петрова Анна' }, notes: 'Внёс правки в договор', created_on: '2026-07-24T09:00:00Z',
        details: [
          { property: 'attachment', name: '1', old_value: null, new_value: 'v1.docx' },
          { property: 'attachment', name: '2', old_value: null, new_value: 'v2.docx' },
        ],
      }],
    }), ctx);
    expect(bullet).toMatchObject({ kind: 'comment', text: 'Внёс правки в договор', attachCount: 2 });
  });

  it('коммент и смена статуса в одной записи — два булета', () => {
    const bullets = issueBullets(issue({
      journals: [{
        id: 1, user: { id: 43, name: 'Петрова Анна' }, notes: 'Готово', created_on: '2026-07-24T09:00:00Z',
        details: [{ property: 'attr', name: 'status_id', old_value: '2', new_value: '3' }],
      }],
    }), ctx);
    expect(bullets.slice(0, 2).map((b) => b.kind)).toEqual(['comment', 'status']);
    expect(bullets[1].statusId).toBe(3);
  });

  it('без журналов — только событие создания', () => {
    const bullets = issueBullets(issue({ journals: [] }), ctx);
    expect(bullets).toHaveLength(1);
    expect(bullets[0].kind).toBe('created');
  });

  it('ограничивает число булетов', () => {
    const details = ['1', '2', '3', '2', '1'].map((v) => ({ property: 'attr', name: 'status_id', old_value: null, new_value: v }));
    const journals = details.map((d, i) => ({
      id: i + 1, user: { id: 42, name: 'И' } as Named, notes: '',
      created_on: `2026-07-24T0${i}:00:00Z`, details: [d],
    }));
    expect(issueBullets(issue({ journals }), ctx, 2)).toHaveLength(2);
  });
});

describe('collectNames', () => {
  it('собирает имена из задач и журналов', () => {
    const map = collectNames([issue({
      assigned_to: { id: 43, name: 'Петрова Анна' },
      journals: [{ id: 1, user: { id: 44, name: 'Сидоров' }, notes: '', created_on: '2026-07-24T09:00:00Z', details: [] }],
    })]);
    expect(map.get(42)).toBe('Иванов Пётр');
    expect(map.get(43)).toBe('Петрова Анна');
    expect(map.get(44)).toBe('Сидоров');
  });
});

describe('since-last-visit', () => {
  const iss = { id: 100, updated_on: '2026-07-24T10:00:00Z' };

  it('первый визит — ничего не новое', () => {
    expect(isNew(iss, EMPTY_SEEN)).toBe(false);
  });

  it('изменение после отметки — новое', () => {
    const state: SeenState = { lastVisit: null, seen: { 100: '2026-07-24T08:00:00Z' } };
    expect(isNew(iss, state)).toBe(true);
    expect(isNew({ id: 100, updated_on: '2026-07-24T08:00:00Z' }, state)).toBe(false);
  });

  it('незнакомая задача сверяется с временем визита', () => {
    const state: SeenState = { lastVisit: '2026-07-24T09:00:00Z', seen: {} };
    expect(isNew(iss, state)).toBe(true);
    const older: SeenState = { lastVisit: '2026-07-24T11:00:00Z', seen: {} };
    expect(isNew(iss, older)).toBe(false);
  });

  it('markSeen проставляет отметки и время визита', () => {
    const next = markSeen([iss], EMPTY_SEEN);
    expect(next.seen[100]).toBe('2026-07-24T10:00:00Z');
    expect(next.lastVisit).not.toBeNull();
    expect(isNew(iss, next)).toBe(false);
  });
});
