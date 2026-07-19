import { afterEach, describe, expect, it, vi } from 'vitest';
import { addWatcher, createIssue, fetchBoardWorkflow, issueWorkflowKey, removeWatcher } from './api';
import type { Issue } from './types';

function issue(id: number, projectId: number, trackerId: number, statusId: number): Issue {
  return {
    id,
    project: { id: projectId, name: `P${projectId}` },
    tracker: { id: trackerId, name: `T${trackerId}` },
    status: { id: statusId, name: `S${statusId}` },
    priority: { id: 1, name: 'Normal' },
    author: { id: 1, name: 'Author' },
    subject: `Issue ${id}`,
    done_ratio: 0,
    created_on: '2026-01-01',
    updated_on: '2026-01-01',
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('board workflow', () => {
  it('requests one representative per project/tracker/status and unions allowed columns', async () => {
    const issues = [issue(10, 1, 2, 1), issue(11, 1, 2, 1), issue(12, 1, 2, 2)];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const id = Number(String(input).match(/issues\/(\d+)/)?.[1]);
      const current = id === 10 ? issues[0] : issues[2];
      const allowed = id === 10
        ? [{ id: 1, name: 'New' }, { id: 2, name: 'Doing' }]
        : [{ id: 2, name: 'Doing' }, { id: 5, name: 'Done', is_closed: true }];
      return new Response(JSON.stringify({ issue: { ...current, allowed_statuses: allowed } }), {
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const workflow = await fetchBoardWorkflow(issues);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(workflow.transitions[issueWorkflowKey(issues[0])]).toEqual([1, 2]);
    expect(workflow.transitions[issueWorkflowKey(issues[2])]).toEqual([2, 5]);
    expect(new Set(workflow.statusIds)).toEqual(new Set([1, 2, 5]));
  });
});

describe('watchers API', () => {
  it('uses Redmine watcher endpoints for add and remove', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await addWatcher(42, 7);
    await removeWatcher(42, 7);

    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/issues/42/watchers.json', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ user_id: 7 }),
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/issues/42/watchers/7.json', { method: 'DELETE' });
  });
});

describe('create issue API', () => {
  it('sends project tracker and optional parent in the Redmine payload', async () => {
    const created = issue(99, 1, 2, 1);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ issue: created }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    await createIssue({ project_id: 1, tracker_id: 2, subject: 'Feature', parent_issue_id: 40 });

    expect(fetchMock).toHaveBeenCalledWith('/api/issues.json', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ issue: { project_id: 1, tracker_id: 2, subject: 'Feature', parent_issue_id: 40 } }),
    }));
  });
});
