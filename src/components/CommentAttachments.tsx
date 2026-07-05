import { useState } from 'react';
import type { AttachmentRef } from '../activity-model';
import type { Attachment } from '../types';
import { proxyUrl, thumbnailUrl } from '../api';
import { attachmentKind, extOf, THUMBNAIL_EXTS } from '../attachments';

function fmtSize(bytes: number): string {
  if (bytes > 1048576) return `${(bytes / 1048576).toFixed(1)} МБ`;
  if (bytes > 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${bytes} Б`;
}

function AttachChip({
  refItem,
  attachment,
  onPreview,
}: {
  refItem: AttachmentRef;
  attachment?: Attachment;
  onPreview?: (a: Attachment) => void;
}) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const filename = attachment?.filename ?? refItem.filename;
  const ext = attachment ? attachmentKind(attachment).ext : extOf(filename);
  const href = attachment
    ? proxyUrl(attachment.content_url)
    : `/api/attachments/download/${refItem.id}/${encodeURIComponent(filename)}`;
  const canThumbnail = (attachment ? attachmentKind(attachment).canThumbnail : THUMBNAIL_EXTS.has(ext)) && !thumbFailed;

  const inner = (
    <>
      <span className="comment-attach-thumb">
        {canThumbnail
          ? <img src={thumbnailUrl(refItem.id, 120)} alt="" loading="lazy" onError={() => setThumbFailed(true)} />
          : <span className="comment-attach-ext">{ext.toUpperCase() || '—'}</span>}
      </span>
      <span className="comment-attach-info">
        <span className="comment-attach-name">{filename}</span>
        {attachment && <span className="comment-attach-size">{fmtSize(attachment.filesize)}</span>}
      </span>
    </>
  );

  // Знакомые форматы открываем во встроенном просмотрщике — как вложения самой задачи
  if (attachment && onPreview && attachmentKind(attachment).canPreview) {
    return (
      <button className="comment-attach" onClick={() => onPreview(attachment)} title={filename}>
        {inner}
      </button>
    );
  }
  return (
    <a className="comment-attach" href={href} target="_blank" rel="noopener noreferrer" title={filename}>
      {inner}
    </a>
  );
}

export function CommentAttachments({
  refs,
  attachments,
  onPreview,
}: {
  refs: AttachmentRef[];
  attachments: Attachment[];
  onPreview?: (a: Attachment) => void;
}) {
  if (!refs.length) return null;
  const byId = new Map(attachments.map((item) => [item.id, item]));
  return (
    <div className="comment-attachments">
      {refs.map((refItem) => (
        <AttachChip key={refItem.id} refItem={refItem} attachment={byId.get(refItem.id)} onPreview={onPreview} />
      ))}
    </div>
  );
}
