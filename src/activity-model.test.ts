import { describe, expect, it } from 'vitest';
import { groupCommentThreads, normalizeActivity, parseReply } from './activity-model';
import type { Issue, Journal, TimeEntry } from './types';

const baseIssue: Issue = {
  id: 42,
  project: { id: 1, name: 'P' },
  tracker: { id: 1, name: 'Task' },
  status: { id: 1, name: 'New' },
  priority: { id: 1, name: 'Normal' },
  author: { id: 1, name: 'Author' },
  subject: 'Subject',
  done_ratio: 0,
  created_on: '2025-01-01T10:00:00Z',
  updated_on: '2025-01-01T11:00:00Z',
};

function journal(id: number, notes: string, details: Journal['details'] = []): Journal {
  return { id, user: { id, name: `User ${id}` }, notes, details, created_on: '2025-01-01T11:00:00Z' };
}

describe('activity model', () => {
  it('splits a journal into a comment and one event per detail', () => {
    const events = normalizeActivity({ ...baseIssue, journals: [journal(2, 'note', [
      { property: 'attr', name: 'status_id', old_value: '1', new_value: '2' },
      { property: 'attr', name: 'priority_id', old_value: '1', new_value: '3' },
    ])] }, []);
    expect(events.map((event) => event.type)).toEqual(['created', 'comment', 'history', 'history']);
  });

  it('keeps equal-date events stable and always includes creation', () => {
    const entries: TimeEntry[] = [{ id: 1, user: { id: 3, name: 'W' }, hours: 1, comments: '', spent_on: '2025-01-01', created_on: '2025-01-01T11:00:00Z' }];
    const events = normalizeActivity({ ...baseIssue, journals: [journal(1, 'first'), journal(2, 'second')] }, entries);
    expect(events[0].type).toBe('created');
    expect(events.slice(1).map((event) => event.id)).toEqual(['comment:1', 'comment:2', 'worklog:1']);
  });

  it('detects replies, hides their generated quote and flattens replies to one level', () => {
    const notes = '@first написал в #note-1:\n\n> original\n> line\n\nanswer';
    expect(parseReply(notes)).toMatchObject({ parentJournalId: 1, replyLogin: 'first', displayNotes: 'answer' });
    const events = normalizeActivity({ ...baseIssue, journals: [
      journal(1, 'root'), journal(2, notes), journal(3, '@second написал в #note-2:\n\n> answer\n\nthird'),
    ] }, []);
    const comments = events.filter((event) => event.type === 'comment');
    const threads = groupCommentThreads(comments);
    expect(threads).toHaveLength(1);
    expect(threads[0].root.journalId).toBe(1);
    expect(threads[0].replies.map((reply) => reply.journalId)).toEqual([2, 3]);
  });
});
