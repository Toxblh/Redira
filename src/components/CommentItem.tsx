import { useState, type KeyboardEvent } from 'react';
import { journalWasEdited, type CommentEvent } from '../activity-model';
import type { Attachment, User } from '../types';
import { ActivityAuthor, ActivityTime, authorName } from './ActivityCommon';
import { TextileContent, type MentionUser } from './TextileContent';
import { CommentAttachments } from './CommentAttachments';
import { MentionTextarea } from './MentionTextarea';
import { CheckCircleIcon, EditIcon, LinkIcon, ReplyIcon, ShareIcon, TrashIcon } from './icons';

export type CommentEditor = { type: 'reply' | 'edit'; journalId: number; draft: string; privateNotes: boolean } | null;

interface Props {
  event: CommentEvent;
  issueId: number;
  attachments: Attachment[];
  me: User | null;
  canWrite: boolean;
  nested?: boolean;
  editor: CommentEditor;
  busy: boolean;
  error: string;
  mentions?: Map<string, MentionUser>;
  mentionUsers: MentionUser[];
  onPreviewAttachment?: (attachment: Attachment) => void;
  onEditorChange: (editor: CommentEditor) => void;
  onSaveEditor: (event: CommentEvent, editor: NonNullable<CommentEditor>) => void;
  onDelete: (event: CommentEvent) => void;
  onOpenIssue: (id: number) => void;
}

export function CommentItem(props: Props) {
  const { event, issueId, attachments, me, canWrite, nested, editor, busy, error, mentions, mentionUsers, onPreviewAttachment, onEditorChange, onSaveEditor, onDelete, onOpenIssue } = props;
  const own = !!me && event.author?.id === me.id;
  const activeEditor = editor?.journalId === event.journalId ? editor : null;
  const [copied, setCopied] = useState(false);
  const cancelOnEscape = (keyboard: KeyboardEvent) => {
    if (keyboard.key !== 'Escape') return;
    keyboard.preventDefault();
    keyboard.stopPropagation();
    onEditorChange(null);
  };

  const copyLink = async () => {
    const link = `${location.origin}${location.pathname}${location.search}#/issues/${issueId}/note-${event.journalId}`;
    await navigator.clipboard?.writeText(link);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <article className={`activity-item comment-item${nested ? ' nested' : ''}`} id={`note-${event.journalId}`}>
      <ActivityAuthor user={event.author} />
      <div className="activity-body">
        <div className="activity-head">
          <div className="activity-head-main">
            <strong>{authorName(event.author)}</strong>
            <button
              className={`copy-link-btn${copied ? ' copied' : ''}`}
              onClick={() => void copyLink()}
              aria-label="Скопировать ссылку на комментарий"
            >
              {copied ? <CheckCircleIcon size={15} /> : <LinkIcon />}
              <span className="copy-tip">{copied ? 'Скопировано!' : 'Скопировать ссылку'}</span>
            </button>
          </div>
          <div className="activity-meta">
            <ActivityTime date={event.date} />
            {journalWasEdited(event) && <span className="edited-label" title={event.updatedOn}>изменено</span>}
            {event.privateNotes && <span className="private-label" title="Приватный комментарий">🔒 Приватный</span>}
          </div>
        </div>
        <TextileContent text={event.displayNotes} issueId={issueId} attachments={attachments} mentions={mentions} onOpenIssue={onOpenIssue} />
        {event.attachments?.length ? <CommentAttachments refs={event.attachments} attachments={attachments} onPreview={onPreviewAttachment} /> : null}
        <div className="comment-actions">
          {canWrite && (
            <button className="comment-action" title="Ответить" aria-label="Ответить" onClick={() => onEditorChange({ type: 'reply', journalId: event.journalId, draft: '', privateNotes: event.privateNotes })}>
              <ReplyIcon />
            </button>
          )}
          {own && (
            <button className="comment-action" title="Редактировать" aria-label="Редактировать" onClick={() => onEditorChange({ type: 'edit', journalId: event.journalId, draft: event.displayNotes, privateNotes: event.privateNotes })}>
              <EditIcon />
            </button>
          )}
          {own && (
            <button className="comment-action danger-action" title="Удалить" aria-label="Удалить" disabled={busy} onClick={() => onDelete(event)}>
              <TrashIcon />
            </button>
          )}
          <button className="comment-action" title="Поделиться" aria-label="Поделиться" onClick={() => void copyLink()}>
            <ShareIcon />
          </button>
        </div>
        {activeEditor && (
          <div className="inline-comment-editor">
            <MentionTextarea
              autoFocus
              value={activeEditor.draft}
              users={mentionUsers}
              placeholder={activeEditor.type === 'reply' ? 'Написать ответ…' : 'Комментарий…'}
              onKeyDown={cancelOnEscape}
              onChange={(draft) => onEditorChange({ ...activeEditor, draft })}
            />
            <div className="composer-controls">
              <label><input type="checkbox" checked={activeEditor.privateNotes} onChange={(change) => onEditorChange({ ...activeEditor, privateNotes: change.target.checked })} /> Приватный комментарий</label>
              <span className="spacer" />
              <button className="btn-secondary" disabled={busy} onClick={() => onEditorChange(null)}>Отмена</button>
              <button className="btn-primary" disabled={busy || !activeEditor.draft.trim()} onClick={() => onSaveEditor(event, activeEditor)}>
                {busy ? 'Сохраняю…' : activeEditor.type === 'reply' ? 'Ответить' : 'Сохранить'}
              </button>
            </div>
            {error && <div className="activity-error">{error}</div>}
          </div>
        )}
      </div>
    </article>
  );
}
