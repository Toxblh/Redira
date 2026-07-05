import { useEffect, useMemo, useState } from 'react';
import {
  fetchAllEmployees,
  fetchCustomFields,
  fetchIssueCategories,
  fetchProjectUsers,
  fetchTrackers,
  fetchUserDirectory,
  fetchVersions,
  logTime,
  updateIssue,
  updateJournal,
} from '../api';
import { groupCommentThreads, normalizeActivity, quoteForReply, type CommentEvent } from '../activity-model';
import type { ActivityLookups } from '../activity-formatters';
import { useSWR } from '../swr';
import type { Attachment, Issue, Named, Priority, TimeEntry, User, IssueStatus } from '../types';
import { CommentItem, type CommentEditor } from './CommentItem';
import { CreatedItem, HistoryItem } from './HistoryItem';
import { WorklogItem } from './WorklogItem';
import { MentionTextarea } from './MentionTextarea';
import type { MentionUser } from './TextileContent';

type Tab = 'comments' | 'all' | 'history' | 'worklog';
const DAY = 24 * 3600 * 1000;
const TAB_KEY = 'redira.activityTab';

interface Props {
  issue: Issue;
  statuses: IssueStatus[];
  priorities: Priority[];
  me: User | null;
  canWrite: boolean;
  timeEntries: TimeEntry[];
  timeLoading: boolean;
  timeError: string;
  activities: Named[];
  escapeEditorSignal: number;
  onEditorStateChange: (active: boolean) => void;
  onRefresh: () => void;
  onRefreshTime: () => void;
  onChanged: () => void;
  onOpenIssue: (id: number) => void;
  onPreviewAttachment?: (attachment: Attachment) => void;
}

function asLookupUser(user: Named): User {
  const parts = user.name.trim().split(/\s+/);
  return { id: user.id, login: user.login, lastname: parts[0] ?? '', firstname: parts.slice(1).join(' ') };
}

export function ActivityPanel(props: Props) {
  const {
    issue, statuses, priorities, me, canWrite, timeEntries, timeLoading, timeError, activities,
    escapeEditorSignal, onEditorStateChange, onRefresh, onRefreshTime, onChanged, onOpenIssue, onPreviewAttachment,
  } = props;
  const [open, setOpen] = useState(true);
  const [tab, setTabState] = useState<Tab>(() => {
    try { return (localStorage.getItem(TAB_KEY) as Tab) || 'comments'; } catch { return 'comments'; }
  });
  const setTab = (value: Tab) => {
    setTabState(value);
    try { localStorage.setItem(TAB_KEY, value); } catch { /* приватный режим — просто не запоминаем */ }
  };
  const [editor, setEditor] = useState<CommentEditor>(null);
  const [editorBusy, setEditorBusy] = useState(false);
  const [actionJournalId, setActionJournalId] = useState<number | null>(null);
  const [editorError, setEditorError] = useState('');
  const [comment, setComment] = useState('');
  const [commentPrivate, setCommentPrivate] = useState(false);
  const [commentFocused, setCommentFocused] = useState(false);
  const [commentBusy, setCommentBusy] = useState(false);
  const [commentError, setCommentError] = useState('');
  const [hours, setHours] = useState('');
  const [workComment, setWorkComment] = useState('');
  const [workBusy, setWorkBusy] = useState(false);
  const [workError, setWorkError] = useState('');

  const trackersSWR = useSWR('activity:trackers', fetchTrackers, { maxAgeMs: 7 * DAY });
  const versionsSWR = useSWR(`activity:versions:${issue.project.id}`, () => fetchVersions(issue.project.id), { maxAgeMs: DAY });
  const categoriesSWR = useSWR(`activity:categories:${issue.project.id}`, () => fetchIssueCategories(issue.project.id), { maxAgeMs: DAY });
  const usersSWR = useSWR(`activity:users:${issue.project.id}`, () => fetchProjectUsers(issue.project.id), { maxAgeMs: DAY });
  const fieldsSWR = useSWR('custom_fields_defs', fetchCustomFields, { maxAgeMs: DAY });

  const events = useMemo(() => normalizeActivity(issue, timeEntries), [issue, timeEntries]);
  const comments = useMemo(() => events.filter((event): event is Extract<typeof event, { type: 'comment' }> => event.type === 'comment'), [events]);
  const historyEvents = useMemo(() => events.filter((event): event is Extract<typeof event, { type: 'history' }> => event.type === 'history'), [events]);
  const worklogs = useMemo(() => events.filter((event): event is Extract<typeof event, { type: 'worklog' }> => event.type === 'worklog'), [events]);
  const threads = useMemo(() => groupCommentThreads(comments), [comments]);

  const knownUsers = useMemo(() => {
    const map = new Map<number, User>();
    for (const user of usersSWR.data ?? []) map.set(user.id, user);
    for (const user of [issue.author, issue.assigned_to, me, ...events.map((event) => event.author)]) {
      if (user && !map.has(user.id)) map.set(user.id, 'firstname' in user ? user as User : asLookupUser(user));
    }
    return [...map.values()];
  }, [events, issue.assigned_to, issue.author, me, usersSWR.data]);

  const memberIds = useMemo(() => (usersSWR.data ?? []).map((user) => user.id), [usersSWR.data]);
  const directorySWR = useSWR(
    memberIds.length ? `user-directory:${issue.project.id}` : null,
    () => fetchUserDirectory(memberIds),
    { maxAgeMs: DAY },
  );

  // Каталог с логинами/почтой (для @упоминаний) + участники проекта как запасной источник имён
  const mentionUsers = useMemo<MentionUser[]>(() => {
    const byId = new Map<number, MentionUser>();
    for (const user of directorySWR.data ?? []) byId.set(user.id, { id: user.id, name: user.name, login: user.login, email: user.email, first: user.first, last: user.last });
    for (const user of knownUsers) {
      if (byId.has(user.id)) continue;
      byId.set(user.id, { id: user.id, name: `${user.lastname} ${user.firstname}`.trim() || user.login || `#${user.id}`, login: user.login, first: user.firstname, last: user.lastname });
    }
    return [...byId.values()];
  }, [directorySWR.data, knownUsers]);
  // Весь справочник сотрудников — чтобы резолвить @упоминания на не-участников проекта
  const allEmployeesSWR = useSWR('employees:all', fetchAllEmployees, { maxAgeMs: DAY });
  // Резолвим не только по логину, но и по «склеенному» имени в обоих порядках —
  // ловим ручные и старые @упоминания вида @ФамилияИмя, а не только @login.
  // Сначала весь справочник, затем участники проекта — они перекрывают (полные данные).
  const mentionMap = useMemo(() => {
    const map = new Map<string, MentionUser>();
    const add = (key: string | undefined, user: MentionUser) => { if (key) map.set(key.toLowerCase(), user); };
    const addUser = (user: MentionUser) => {
      add(user.login, user);
      add(user.name.replace(/\s+/g, ''), user);
      if (user.first && user.last) {
        add(`${user.last}${user.first}`.replace(/\s+/g, ''), user);
        add(`${user.first}${user.last}`.replace(/\s+/g, ''), user);
      }
    };
    for (const user of allEmployeesSWR.data ?? []) addUser(user);
    for (const user of mentionUsers) addUser(user);
    return map;
  }, [allEmployeesSWR.data, mentionUsers]);
  // В автодополнении показываем только тех, у кого есть логин — иначе вставим невалидное @упоминание
  const mentionCandidates = useMemo(() => {
    const withLogin = mentionUsers.filter((user) => user.login);
    return withLogin.length ? withLogin : mentionUsers;
  }, [mentionUsers]);

  const lookups: ActivityLookups = useMemo(() => ({
    statuses,
    priorities,
    trackers: trackersSWR.data ?? [],
    versions: versionsSWR.data ?? [],
    categories: categoriesSWR.data ?? [],
    users: knownUsers,
    customFields: fieldsSWR.data ?? [],
    attachments: issue.attachments ?? [],
  }), [categoriesSWR.data, fieldsSWR.data, issue.attachments, knownUsers, priorities, statuses, trackersSWR.data, versionsSWR.data]);

  useEffect(() => onEditorStateChange(editor !== null), [editor, onEditorStateChange]);
  useEffect(() => {
    setEditor(null);
    setEditorError('');
    setComment('');
    setCommentError('');
  }, [issue.id]);
  useEffect(() => {
    if (!escapeEditorSignal || !editor) return;
    setEditor(null);
    setEditorError('');
  }, [escapeEditorSignal]); // editor намеренно не в deps: сигнал отменяет текущее состояние

  useEffect(() => {
    const note = location.hash.match(/\/note-(\d+)$/)?.[1];
    if (!note || !comments.length) return;
    requestAnimationFrame(() => document.getElementById(`note-${note}`)?.scrollIntoView({ block: 'center' }));
  }, [comments.length, issue.id]);

  const changeEditor = (next: CommentEditor) => {
    setEditor(next);
    setEditorError('');
  };

  const refreshIssue = () => {
    onRefresh();
    onChanged();
  };

  const saveEditor = async (event: CommentEvent, active: NonNullable<CommentEditor>) => {
    setEditorBusy(true);
    setActionJournalId(event.journalId);
    setEditorError('');
    try {
      if (active.type === 'reply') {
        const target = knownUsers.find((user) => user.id === event.author?.id);
        const login = target?.login || event.author?.login || event.author?.name.replace(/\s+/g, '.') || `user-${event.author?.id ?? 'unknown'}`;
        const quote = quoteForReply(event.notes);
        const notes = `@${login} написал в #note-${event.journalId}:\n\n${quote}\n\n${active.draft.trim()}`;
        await updateIssue(issue.id, { notes, private_notes: active.privateNotes });
      } else {
        const index = event.parentJournalId ? event.notes.lastIndexOf(event.displayNotes) : -1;
        const notes = index >= 0 ? `${event.notes.slice(0, index)}${active.draft.trim()}` : active.draft.trim();
        await updateJournal(event.journalId, { notes, private_notes: active.privateNotes });
      }
      setEditor(null);
      refreshIssue();
    } catch (error) {
      setEditorError(String((error as Error).message ?? error));
    } finally {
      setEditorBusy(false);
      setActionJournalId(null);
    }
  };

  const deleteComment = async (event: CommentEvent) => {
    if (!confirm('Удалить этот комментарий? История изменений останется.')) return;
    setEditorBusy(true);
    setActionJournalId(event.journalId);
    setEditorError('');
    try {
      await updateJournal(event.journalId, { notes: '', private_notes: event.privateNotes });
      if (editor?.journalId === event.journalId) setEditor(null);
      refreshIssue();
    } catch (error) {
      setEditor({ type: 'edit', journalId: event.journalId, draft: event.displayNotes, privateNotes: event.privateNotes });
      setEditorError(String((error as Error).message ?? error));
    } finally {
      setEditorBusy(false);
      setActionJournalId(null);
    }
  };

  const commentNode = (event: CommentEvent, nested = false) => (
    <CommentItem
      key={event.id}
      event={event}
      issueId={issue.id}
      attachments={issue.attachments ?? []}
      me={me}
      canWrite={canWrite}
      nested={nested}
      editor={editor}
      busy={editorBusy && actionJournalId === event.journalId}
      error={editor?.journalId === event.journalId ? editorError : ''}
      mentions={mentionMap}
      mentionUsers={mentionCandidates}
      onPreviewAttachment={onPreviewAttachment}
      onEditorChange={changeEditor}
      onSaveEditor={(item, active) => void saveEditor(item, active)}
      onDelete={(item) => void deleteComment(item)}
      onOpenIssue={onOpenIssue}
    />
  );

  const renderAll = () => events.map((event) => {
    if (event.type === 'created') return <CreatedItem key={event.id} event={event} issue={issue} />;
    if (event.type === 'comment') return commentNode(event);
    if (event.type === 'history') return <HistoryItem key={event.id} event={event} lookups={lookups} onOpenIssue={onOpenIssue} />;
    return <WorklogItem key={event.id} event={event} />;
  });

  const submitComment = async () => {
    setCommentBusy(true);
    setCommentError('');
    try {
      await updateIssue(issue.id, { notes: comment.trim(), private_notes: commentPrivate });
      setComment('');
      setCommentPrivate(false);
      setCommentFocused(false);
      refreshIssue();
    } catch (error) {
      setCommentError(String((error as Error).message ?? error));
    } finally {
      setCommentBusy(false);
    }
  };

  const submitWorklog = async () => {
    setWorkBusy(true);
    setWorkError('');
    try {
      await logTime(issue.id, Number(hours), activities[0]?.id ?? null, workComment);
      setHours('');
      setWorkComment('');
      onRefreshTime();
      onChanged();
    } catch (error) {
      setWorkError(String((error as Error).message ?? error));
    } finally {
      setWorkBusy(false);
    }
  };

  return (
    <section className="activity-panel">
      <button className="activity-title" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>Активность</span><span className="activity-chevron">{open ? '⌃' : '⌄'}</span>
      </button>
      {open && (
        <>
          <div className="activity-tabs" role="tablist">
            {([
              ['comments', `Комментарии ${comments.length}`],
              ['all', 'Все'],
              ['history', `История ${historyEvents.length}`],
              ['worklog', `Трудозатраты ${worklogs.length}`],
            ] as [Tab, string][]).map(([value, label]) => (
              <button key={value} role="tab" aria-selected={tab === value} className={tab === value ? 'active' : ''} onClick={() => setTab(value)}>{label}</button>
            ))}
          </div>

          <div className="activity-feed">
            {tab === 'all' && renderAll()}
            {tab === 'comments' && threads.map((thread) => (
              <div className="comment-thread" key={thread.root.id}>
                {commentNode(thread.root)}
                {thread.replies.length > 0 && <div className="thread-replies">{thread.replies.map((reply) => commentNode(reply, true))}</div>}
              </div>
            ))}
            {tab === 'history' && historyEvents.map((event) => <HistoryItem key={event.id} event={event} lookups={lookups} onOpenIssue={onOpenIssue} />)}
            {tab === 'worklog' && worklogs.map((event) => <WorklogItem key={event.id} event={event} />)}
            {tab === 'comments' && !comments.length && <div className="activity-empty">Комментариев пока нет</div>}
            {tab === 'history' && !historyEvents.length && <div className="activity-empty">История изменений пуста</div>}
            {tab === 'worklog' && timeLoading && !timeEntries.length && <div className="activity-loading">Загружаю трудозатраты…</div>}
            {tab === 'worklog' && !timeLoading && !timeEntries.length && <div className="activity-empty">Трудозатрат пока нет</div>}
            {tab === 'worklog' && timeError && <div className="activity-error">{timeError}</div>}
          </div>

          {canWrite && (tab === 'all' || tab === 'comments') && (
            <div className={`new-comment-composer${commentFocused || comment ? ' expanded' : ''}`}>
              <MentionTextarea
                value={comment}
                users={mentionCandidates}
                rows={commentFocused || comment ? 4 : 1}
                placeholder="Добавить комментарий…"
                onFocus={() => setCommentFocused(true)}
                onChange={setComment}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    setCommentFocused(false);
                  }
                }}
              />
              {(commentFocused || comment) && (
                <div className="composer-controls">
                  <label><input type="checkbox" checked={commentPrivate} onChange={(event) => setCommentPrivate(event.target.checked)} /> Приватный комментарий</label>
                  <span className="spacer" />
                  <button className="btn-secondary" disabled={commentBusy} onClick={() => { setComment(''); setCommentFocused(false); setCommentError(''); }}>Отмена</button>
                  <button className="btn-primary" disabled={commentBusy || !comment.trim()} onClick={() => void submitComment()}>{commentBusy ? 'Отправляю…' : 'Отправить'}</button>
                </div>
              )}
              {commentError && <div className="activity-error">{commentError}</div>}
            </div>
          )}

          {canWrite && tab === 'worklog' && (
            <div className="worklog-form activity-worklog-form">
              <input type="number" min="0.1" step="0.1" placeholder="Часы" value={hours} onChange={(event) => setHours(event.target.value)} />
              <input placeholder="Комментарий к работе…" value={workComment} onChange={(event) => setWorkComment(event.target.value)} />
              <button className="btn-primary" disabled={workBusy || !Number(hours)} onClick={() => void submitWorklog()}>{workBusy ? 'Сохраняю…' : 'Записать'}</button>
              {workError && <div className="activity-error">{workError}</div>}
            </div>
          )}
        </>
      )}
    </section>
  );
}
