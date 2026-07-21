import { useEffect, useMemo, useState } from 'react';
import type { Attachment, ProjectFile } from '../types';
import { fetchProjectFiles, inlineAttachmentUrl, proxyUrl, thumbnailUrl } from '../api';
import { attachmentKind } from '../attachments';
import { useSWR } from '../swr';
import { Avatar } from './Avatar';
import { OfficeViewer } from './OfficeViewer';

const HOUR = 3600 * 1000;

function fmtSize(bytes: number): string {
  if (bytes > 1073741824) return `${(bytes / 1073741824).toFixed(1)} ГБ`;
  if (bytes > 1048576) return `${(bytes / 1048576).toFixed(1)} МБ`;
  if (bytes > 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${bytes} Б`;
}

function fmtDate(value: string): string {
  return new Date(value).toLocaleDateString('ru', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** ProjectFile и Attachment совпадают по полям, которые нужны просмотрщику. */
function asAttachment(file: ProjectFile): Attachment {
  return {
    id: file.id,
    filename: file.filename,
    filesize: file.filesize,
    content_type: file.content_type,
    content_url: file.content_url,
    created_on: file.created_on,
    author: file.author,
  };
}

type SortKey = 'date' | 'name' | 'size' | 'downloads';

interface Props {
  projectId: number;
  /** id открытого файла из URL. */
  openFileId: number | null;
  onOpenFile: (id: number | null) => void;
}

export function Files({ projectId, openFileId, onOpenFile }: Props) {
  const filesSWR = useSWR(`files:${projectId}`, () => fetchProjectFiles(projectId), { maxAgeMs: HOUR });
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('date');
  const [thumbFailed, setThumbFailed] = useState<Set<number>>(new Set());

  const files = filesSWR.data ?? [];
  // Предпросмотр управляется URL: файл из адреса разворачиваем в лайтбокс
  const openFile = openFileId != null ? files.find((f) => f.id === openFileId) : undefined;
  const preview: Attachment | null = openFile ? asAttachment(openFile) : null;

  // Файл из URL есть, но не умеем показывать инлайн — чистим адрес, чтобы не завис пустой лайтбокс
  useEffect(() => {
    if (openFileId != null && filesSWR.data && (!openFile || !attachmentKind(asAttachment(openFile)).canPreview)) {
      onOpenFile(null);
    }
  }, [openFileId, filesSWR.data, openFile, onOpenFile]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? files.filter((f) => f.filename.toLowerCase().includes(q) || (f.description ?? '').toLowerCase().includes(q))
      : [...files];
    list.sort((a, b) => {
      if (sort === 'name') return a.filename.localeCompare(b.filename, 'ru');
      if (sort === 'size') return b.filesize - a.filesize;
      if (sort === 'downloads') return (b.downloads ?? 0) - (a.downloads ?? 0);
      return new Date(b.created_on).getTime() - new Date(a.created_on).getTime();
    });
    return list;
  }, [files, query, sort]);

  // Файлы можно вешать на версию проекта — группируем, как это делает Redmine
  const groups = useMemo(() => {
    const map = new Map<string, ProjectFile[]>();
    for (const file of shown) {
      const key = file.version?.name ?? '';
      map.set(key, [...(map.get(key) ?? []), file]);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ru'));
  }, [shown]);

  if (!filesSWR.data && !filesSWR.error) return <div className="loading">Загружаю файлы…</div>;
  if (filesSWR.error) return <div className="readonly-note">⚠ {filesSWR.error}</div>;
  if (!files.length) return <div className="sidebar-empty">В проекте нет файлов.</div>;

  const row = (file: ProjectFile) => {
    const attachment = asAttachment(file);
    const { ext, canPreview, canThumbnail } = attachmentKind(attachment);
    const showThumb = canThumbnail && !thumbFailed.has(file.id);
    return (
      <div className="file-row" key={file.id}>
        <button
          className="file-main"
          onClick={() => canPreview && onOpenFile(file.id)}
          disabled={!canPreview}
          title={canPreview ? `Открыть ${file.filename}` : file.filename}
        >
          <span className="file-thumb">
            {showThumb ? (
              <img
                src={thumbnailUrl(file.id, 120)}
                alt=""
                loading="lazy"
                onError={() => setThumbFailed((cur) => new Set(cur).add(file.id))}
              />
            ) : (
              <span className="file-ext">{ext.toUpperCase() || '—'}</span>
            )}
          </span>
          <span className="file-info">
            <span className="file-name">{file.filename}</span>
            {file.description && <span className="file-desc">{file.description}</span>}
            <span className="file-meta">
              {fmtSize(file.filesize)}
              <span className="sep">·</span>
              {fmtDate(file.created_on)}
              {file.downloads !== undefined && (
                <>
                  <span className="sep">·</span>
                  {file.downloads} скачиваний
                </>
              )}
            </span>
          </span>
        </button>
        {file.author && (
          <span className="file-author" title={file.author.name}>
            <Avatar name={file.author.name} userId={file.author.id} size={24} />
          </span>
        )}
        <a className="file-download" href={proxyUrl(file.content_url)} target="_blank" rel="noreferrer" title="Скачать">
          ↓
        </a>
      </div>
    );
  };

  return (
    <div className="files">
      <div className="filters">
        <div className="search-box">
          <input placeholder="Поиск по файлам…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <select className="board-select" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
          <option value="date">Сначала новые</option>
          <option value="name">По имени</option>
          <option value="size">По размеру</option>
          <option value="downloads">По скачиваниям</option>
        </select>
        <span className="timeline-hint">{shown.length} из {files.length}</span>
      </div>

      {groups.map(([version, list]) => (
        <div key={version || '_'}>
          {version && <h3 className="file-group">{version}</h3>}
          <div className="file-list">{list.map(row)}</div>
        </div>
      ))}

      {preview && (() => {
        const { isImage, isPdf, isOdf, isOffice, isText } = attachmentKind(preview);
        const inlineSrc = inlineAttachmentUrl(preview.id);
        const viewerSrc = `/ViewerJS/index.html#${encodeURIComponent(inlineSrc)}`;
        return (
          <div className="lightbox-overlay" onMouseDown={(e) => e.target === e.currentTarget && onOpenFile(null)}>
            <button className="lightbox-close" onClick={() => onOpenFile(null)} title="Закрыть">×</button>
            <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
              {isImage && <img src={inlineSrc} alt={preview.filename} />}
              {isPdf && <iframe src={inlineSrc} title={preview.filename} />}
              {isOdf && <iframe src={viewerSrc} title={preview.filename} className="odf-frame" />}
              {isOffice && <OfficeViewer src={inlineSrc} filename={preview.filename} />}
              {isText && <iframe src={inlineSrc} title={preview.filename} />}
              <div className="lightbox-footer">
                <span className="lightbox-name">{preview.filename}</span>
                <span className="lightbox-actions">
                  <a href={inlineSrc} target="_blank" rel="noreferrer">Открыть ↗</a>
                  <a href={proxyUrl(preview.content_url)} target="_blank" rel="noreferrer">Скачать ↓</a>
                </span>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
