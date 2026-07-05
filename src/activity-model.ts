import type { Issue, Journal, JournalDetail, Named, TimeEntry } from './types';

interface EventBase {
  id: string;
  date: string;
  sequence: number;
  author?: Named;
}

export interface AttachmentRef {
  id: number;
  filename: string;
}

export interface CommentEvent extends EventBase {
  type: 'comment';
  journalId: number;
  notes: string;
  displayNotes: string;
  updatedOn?: string;
  updatedBy?: Named;
  privateNotes: boolean;
  parentJournalId?: number;
  replyLogin?: string;
  attachments?: AttachmentRef[];
}

export interface HistoryEvent extends EventBase {
  type: 'history';
  journalId: number;
  detail: JournalDetail;
}

export interface WorklogEvent extends EventBase {
  type: 'worklog';
  entry: TimeEntry;
}

export interface CreatedEvent extends EventBase {
  type: 'created';
  issueId: number;
}

export type ActivityEvent = CommentEvent | HistoryEvent | WorklogEvent | CreatedEvent;

export interface CommentThread {
  root: CommentEvent;
  replies: CommentEvent[];
}

const REPLY_HEADER = /^@([^\s]+)\s+написал(?:а)?\s+в\s+#note-(\d+):[ \t]*(?:\r?\n)+/i;

export function parseReply(notes: string): {
  parentJournalId?: number;
  replyLogin?: string;
  displayNotes: string;
} {
  const match = notes.match(REPLY_HEADER);
  if (!match) return { displayNotes: notes };

  let body = notes.slice(match[0].length);
  const lines = body.split(/\r?\n/);
  let index = 0;
  while (index < lines.length && /^\s*>/.test(lines[index])) index += 1;
  if (index > 0) {
    while (index < lines.length && !lines[index].trim()) index += 1;
    body = lines.slice(index).join('\n');
  }
  return {
    parentJournalId: Number(match[2]),
    replyLogin: match[1],
    displayNotes: body.trim() || notes,
  };
}

function validDate(value: string | undefined, fallback: string): string {
  return value && !Number.isNaN(Date.parse(value)) ? value : fallback;
}

export function normalizeActivity(issue: Issue, timeEntries: TimeEntry[]): ActivityEvent[] {
  let sequence = 0;
  const events: ActivityEvent[] = [{
    type: 'created',
    id: `created:${issue.id}`,
    issueId: issue.id,
    date: validDate(issue.created_on, new Date(0).toISOString()),
    sequence: sequence++,
    author: issue.author,
  }];

  for (const journal of issue.journals ?? []) {
    const date = validDate(journal.created_on, issue.created_on);
    // Файлы, приложенные к этому комментарию, Redmine хранит как details (property: attachment),
    // а не внутри notes — поэтому вытаскиваем их и показываем прямо в комментарии.
    const attachmentRefs = (journal.details ?? [])
      .filter((detail) => detail?.property === 'attachment' && detail.new_value)
      .map((detail) => ({ id: Number(detail.name), filename: String(detail.new_value) }))
      .filter((ref) => Number.isFinite(ref.id));
    if (journal.notes?.trim()) {
      const reply = parseReply(journal.notes);
      events.push({
        type: 'comment',
        id: `comment:${journal.id}`,
        journalId: journal.id,
        date,
        sequence: sequence++,
        author: journal.user,
        notes: journal.notes,
        displayNotes: reply.displayNotes,
        updatedOn: journal.updated_on,
        updatedBy: journal.updated_by,
        privateNotes: journal.private_notes === true,
        parentJournalId: reply.parentJournalId,
        replyLogin: reply.replyLogin,
        attachments: attachmentRefs.length ? attachmentRefs : undefined,
      });
    }
    for (const detail of journal.details ?? []) {
      if (!detail || (!detail.name && !detail.property)) continue;
      events.push({
        type: 'history',
        id: `history:${journal.id}:${sequence}`,
        journalId: journal.id,
        date,
        sequence: sequence++,
        author: journal.user,
        detail,
      });
    }
  }

  for (const entry of timeEntries) {
    events.push({
      type: 'worklog',
      id: `worklog:${entry.id}`,
      date: validDate(entry.created_on, entry.spent_on),
      sequence: sequence++,
      author: entry.user,
      entry,
    });
  }

  return events.sort((a, b) => {
    const byDate = Date.parse(a.date) - Date.parse(b.date);
    return byDate || a.sequence - b.sequence;
  });
}

export function groupCommentThreads(comments: CommentEvent[]): CommentThread[] {
  const sorted = [...comments].sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || a.sequence - b.sequence);
  const byId = new Map(sorted.map((comment) => [comment.journalId, comment]));
  const rootId = (comment: CommentEvent): number => {
    const visited = new Set<number>([comment.journalId]);
    let current = comment;
    while (current.parentJournalId && byId.has(current.parentJournalId) && !visited.has(current.parentJournalId)) {
      visited.add(current.parentJournalId);
      current = byId.get(current.parentJournalId)!;
    }
    return current.journalId;
  };

  const threads = new Map<number, CommentThread>();
  for (const comment of sorted) {
    const id = rootId(comment);
    const root = byId.get(id)!;
    if (!threads.has(id)) threads.set(id, { root, replies: [] });
    if (comment.journalId !== id) threads.get(id)!.replies.push(comment);
  }
  return [...threads.values()];
}

export function quoteForReply(notes: string, maxLength = 600): string {
  const text = parseReply(notes).displayNotes.trim();
  const clipped = text.length > maxLength ? `${text.slice(0, maxLength).trimEnd()}…` : text;
  return clipped.split(/\r?\n/).map((line) => `> ${line}`).join('\n');
}

export function journalWasEdited(event: CommentEvent): boolean {
  return !!event.updatedOn && Date.parse(event.updatedOn) > Date.parse(event.date);
}

export function journalFromComment(event: CommentEvent): Pick<Journal, 'id' | 'notes' | 'private_notes'> {
  return { id: event.journalId, notes: event.notes, private_notes: event.privateNotes };
}
