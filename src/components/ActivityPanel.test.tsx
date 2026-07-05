import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Issue, Priority, TimeEntry, User } from '../types';
import { ActivityPanel } from './ActivityPanel';

const apiMocks = vi.hoisted(() => ({
  fetchCustomFields: vi.fn(async () => []),
  fetchIssueCategories: vi.fn(async () => []),
  fetchProjectUsers: vi.fn(async () => []),
  fetchTrackers: vi.fn(async () => []),
  fetchVersions: vi.fn(async () => []),
  logTime: vi.fn(async () => undefined),
  updateIssue: vi.fn(async () => undefined),
  updateJournal: vi.fn(async () => undefined),
}));

vi.mock('../api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api')>(),
  ...apiMocks,
}));

const me: User = { id: 2, login: 'ivan', firstname: 'Иван', lastname: 'Иванов' };
const priorities: Priority[] = [{ id: 1, name: 'Normal', active: true, is_default: true }];
const issue: Issue = {
  id: 42,
  project: { id: 1, name: 'Project' },
  tracker: { id: 1, name: 'Task' },
  status: { id: 1, name: 'New' },
  priority: priorities[0],
  author: { id: 1, name: 'Author' },
  subject: 'Subject',
  done_ratio: 0,
  created_on: '2025-01-01T10:00:00Z',
  updated_on: '2025-01-01T11:00:00Z',
  journals: [{
    id: 10,
    user: { id: 2, name: 'Иванов Иван', login: 'ivan' },
    notes: 'Исходный комментарий',
    created_on: '2025-01-01T11:00:00Z',
    details: [{ property: 'attr', name: 'status_id', old_value: '0', new_value: '1' }],
  }],
};
const timeEntries: TimeEntry[] = [{
  id: 3, user: { id: 2, name: 'Иванов Иван' }, activity: { id: 1, name: 'Разработка' },
  hours: 2, comments: 'Сделано', spent_on: '2025-01-01', created_on: '2025-01-01T12:00:00Z',
}];

function renderPanel(extra: Partial<React.ComponentProps<typeof ActivityPanel>> = {}) {
  return render(<ActivityPanel
    issue={issue}
    statuses={[{ id: 1, name: 'New' }]}
    priorities={priorities}
    me={me}
    canWrite
    timeEntries={timeEntries}
    timeLoading={false}
    timeError=""
    activities={[{ id: 1, name: 'Разработка' }]}
    escapeEditorSignal={0}
    onEditorStateChange={vi.fn()}
    onRefresh={vi.fn()}
    onRefreshTime={vi.fn()}
    onChanged={vi.fn()}
    onOpenIssue={vi.fn()}
    {...extra}
  />);
}

describe('ActivityPanel', () => {
  beforeEach(() => {
    Object.values(apiMocks).forEach((mock) => mock.mockClear());
    localStorage.clear();
  });

  it('switches all four tabs without losing worklog content', () => {
    renderPanel();
    expect(screen.getByText('Исходный комментарий')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Все' }));
    expect(screen.getByText('создал задачу', { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'История 1' }));
    expect(screen.getByText('изменил статус', { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Трудозатраты 1' }));
    expect(screen.getByText('2 ч', { exact: false })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Часы')).toBeInTheDocument();
  });

  it('creates a Textile reply and Escape cancels an inline editor', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('tab', { name: 'Комментарии 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ответить' }));
    const textarea = screen.getByPlaceholderText('Написать ответ…');
    fireEvent.keyDown(textarea, { key: 'Escape' });
    expect(screen.queryByPlaceholderText('Написать ответ…')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ответить' }));
    const reply = screen.getByPlaceholderText('Написать ответ…');
    fireEvent.change(reply, { target: { value: 'Новый ответ' } });
    const editor = reply.closest('.inline-comment-editor') as HTMLElement;
    fireEvent.click(within(editor).getByRole('button', { name: 'Ответить' }));
    await waitFor(() => expect(apiMocks.updateIssue).toHaveBeenCalled());
    const submittedNotes = (apiMocks.updateIssue.mock.calls[0] as unknown as [number, { notes: string }])[1].notes;
    expect(submittedNotes).toContain('@ivan написал в #note-10:');
    expect(submittedNotes).toContain('> Исходный комментарий');
    expect(submittedNotes).toContain('Новый ответ');
  });

  it('keeps edited text after an API error and deletes only journal notes', async () => {
    apiMocks.updateJournal.mockRejectedValueOnce(new Error('HTTP 405'));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderPanel();
    fireEvent.click(screen.getByRole('tab', { name: 'Комментарии 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Редактировать' }));
    const edit = screen.getByPlaceholderText('Комментарий…');
    fireEvent.change(edit, { target: { value: 'Не потерять этот текст' } });
    fireEvent.click(within(edit.closest('.inline-comment-editor')!).getByRole('button', { name: 'Сохранить' }));
    await screen.findByText('HTTP 405');
    expect(screen.getByDisplayValue('Не потерять этот текст')).toBeInTheDocument();

    apiMocks.updateJournal.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Удалить' }));
    await waitFor(() => expect(apiMocks.updateJournal).toHaveBeenLastCalledWith(10, { notes: '', private_notes: false }));
  });

  it('submits worklog with existing business fields', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('tab', { name: 'Трудозатраты 1' }));
    fireEvent.change(screen.getByPlaceholderText('Часы'), { target: { value: '1.5' } });
    fireEvent.change(screen.getByPlaceholderText('Комментарий к работе…'), { target: { value: 'Проверка' } });
    fireEvent.click(screen.getByRole('button', { name: 'Записать' }));
    await waitFor(() => expect(apiMocks.logTime).toHaveBeenCalledWith(42, 1.5, 1, 'Проверка'));
  });
});
