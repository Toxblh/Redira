import type { KeyboardEvent } from 'react';
import { journalWasEdited, type CommentEvent } from '../activity-model';
import type { Attachment, User } from '../types';
import { ActivityAuthor, ActivityTime, authorName } from './ActivityCommon';
import { TextileContent } from './TextileContent';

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
  onEditorChange: (editor: CommentEditor) => void;
  onSaveEditor: (event: CommentEvent, editor: NonNullable<CommentEditor>) => void;
  onDelete: (event: CommentEvent) => void;
  onOpenIssue: (id: number) => void;
}

export function CommentItem(props: Props) {
  const { event, issueId, attachments, me, canWrite, nested, editor, busy, error, onEditorChange, onSaveEditor, onDelete, onOpenIssue } = props;
  const own = !!me && event.author?.id === me.id;
  const activeEditor = editor?.journalId === event.journalId ? editor : null;
  const cancelOnEscape = (keyboard: KeyboardEvent) => {
    if (keyboard.key !== 'Escape') return;
    keyboard.preventDefault();
    keyboard.stopPropagation();
    onEditorChange(null);
  };

  const copyLink = async () => {
    const link = `${location.origin}${location.pathname}${location.search}#/issues/${issueId}/note-${event.journalId}`;
    await navigator.clipboard?.writeText(link);
  };

  return (
    <article className={`activity-item comment-item${nested ? ' nested' : ''}`} id={`note-${event.journalId}`}>
      <ActivityAuthor user={event.author} />
      <div className="activity-body">
        <div className="activity-head">
          <strong>{authorName(event.author)}</strong>
          <ActivityTime date={event.date} />
          {journalWasEdited(event) && <span className="edited-label" title={event.updatedOn}>изменено</span>}
          {event.privateNotes && <span className="private-label" title="Приватный комментарий">🔒 Приватный</span>}
        </div>
        <TextileContent text={event.displayNotes} issueId={issueId} attachments={attachments} onOpenIssue={onOpenIssue} />
        <div className="comment-actions">
          {canWrite && <button onClick={() => onEditorChange({ type: 'reply', journalId: event.journalId, draft: '', privateNotes: event.privateNotes })}>Ответить</button>}
          {own && <button onClick={() => onEditorChange({ type: 'edit', journalId: event.journalId, draft: event.displayNotes, privateNotes: event.privateNotes })}>Редактировать</button>}
          {own && <button className="danger-action" disabled={busy} onClick={() => onDelete(event)}>Удалить</button>}
          <button onClick={() => void copyLink()}>Скопировать ссылку</button>
        </div>
        {activeEditor && (
          <div className="inline-comment-editor">
            <textarea
              autoFocus
              value={activeEditor.draft}
              placeholder={activeEditor.type === 'reply' ? 'Написать ответ…' : 'Комментарий…'}
              onKeyDown={cancelOnEscape}
              onChange={(change) => onEditorChange({ ...activeEditor, draft: change.target.value })}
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
