import { useEffect, useMemo, useState } from 'react';
import type { Attachment, Issue, IssueStatus, Journal, Priority, TimeEntry, User } from '../types';
import {
  fetchActivities,
  fetchCustomFields,
  fetchIssue,
  fetchIssuesByIds,
  fetchSubtasks,
  fetchTimeEntries,
  logTime,
  proxyUrl,
  REDMINE_URL,
  thumbnailUrl,
  updateIssue,
} from '../api';
import { useSWR } from '../swr';
import { PriorityIcon, TrackerIcon } from './icons';
import { Avatar } from './Avatar';
import { UserLink } from './UserLink';
import { Lozenge, LozengeSelect } from './Lozenge';
import { OfficeViewer } from './OfficeViewer';
import { PrioritySelect } from './PrioritySelect';

const ODF_TYPES = new Set([
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
  'application/vnd.oasis.opendocument.graphics',
]);
const ODF_EXTS = new Set(['odt', 'ods', 'odp', 'odg', 'fodt', 'fods', 'fodp']);
const OFFICE_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);
const OFFICE_EXTS = new Set(['docx', 'pptx']);
const THUMBNAIL_EXTS = new Set([
  'bmp', 'gif', 'jpeg', 'jpg', 'png', 'webp', 'pdf',
  'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'odt', 'ods', 'odp', 'odg',
]);

function AttachmentPreview({ attachment, extension }: { attachment: Attachment; extension: string }) {
  const isImage = attachment.content_type?.startsWith('image/');
  const canThumbnail = isImage || attachment.content_type === 'application/pdf' || THUMBNAIL_EXTS.has(extension);
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const [thumbnailLoaded, setThumbnailLoaded] = useState(false);

  useEffect(() => {
    setThumbnailFailed(false);
    setThumbnailLoaded(false);
  }, [attachment.id]);

  if (canThumbnail && !thumbnailFailed) {
    return (
      <>
        {!thumbnailLoaded && <span className="attach-ext">{extension.toUpperCase()}</span>}
        <img
          className={`attachment-thumbnail${thumbnailLoaded ? ' loaded' : ''}`}
          src={thumbnailUrl(attachment.id)}
          alt=""
          loading="lazy"
          onLoad={() => setThumbnailLoaded(true)}
          onError={() => setThumbnailFailed(true)}
        />
      </>
    );
  }
  if (isImage) return <img src={proxyUrl(attachment.content_url)} alt="" loading="lazy" />;
  return <span className="attach-ext">{extension.toUpperCase()}</span>;
}

const FIELD_RU: Record<string, string> = {
  status_id: 'Статус',
  assigned_to_id: 'Исполнитель',
  priority_id: 'Приоритет',
  done_ratio: 'Готовность',
  subject: 'Тема',
  description: 'Описание',
  fixed_version_id: 'Версия',
  tracker_id: 'Трекер',
  category_id: 'Категория',
  due_date: 'Срок',
  start_date: 'Начало',
  estimated_hours: 'Оценка',
  parent_id: 'Родитель',
  attachment: 'Вложение',
};

const RELATION_RU: Record<string, string> = {
  relates: 'связана с',
  duplicates: 'дублирует',
  duplicated: 'дублируется',
  blocks: 'блокирует',
  blocked: 'блокируется',
  precedes: 'предшествует',
  follows: 'следует за',
  copied_to: 'скопирована в',
  copied_from: 'скопирована из',
};

function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function fmtSize(bytes: number): string {
  if (bytes > 1048576) return `${(bytes / 1048576).toFixed(1)} МБ`;
  if (bytes > 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${bytes} Б`;
}

type Tab = 'all' | 'comments' | 'history' | 'worklog';

interface Props {
  issueId: number;
  statuses: IssueStatus[];
  priorities: Priority[];
  me: User | null;
  canWrite: boolean;
  onClose: () => void;
  onChanged: () => void;
  onOpen: (id: number) => void;
}

export function IssueModal(props: Props) {
  const { issueId, statuses, priorities, me, canWrite, onClose, onChanged, onOpen } = props;
  const [tab, setTab] = useState<Tab>('comments');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [hours, setHours] = useState('');
  const [workComment, setWorkComment] = useState('');
  const [previewAtt, setPreviewAtt] = useState<Attachment | null>(null);

  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (previewAtt) setPreviewAtt(null);
      else onClose();
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [onClose, previewAtt]);

  const statusById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses]);
  const withClosed = (s: IssueStatus): IssueStatus => ({ ...s, is_closed: s.is_closed ?? statusById.get(s.id)?.is_closed });

  const issueSWR = useSWR(`issue:${issueId}`, () => fetchIssue(issueId));
  const issue = issueSWR.data;

  const subtasksSWR = useSWR(
    issue?.children?.length ? `issue:${issueId}:subtasks` : null,
    () => fetchSubtasks(issueId),
  );
  const relationIds = useMemo(
    () => (issue?.relations ?? []).map((r) => (r.issue_id === issueId ? r.issue_to_id : r.issue_id)),
    [issue, issueId],
  );
  const relatedSWR = useSWR(
    relationIds.length ? `issue:${issueId}:related` : null,
    () => fetchIssuesByIds(relationIds),
  );
  const timeSWR = useSWR(`issue:${issueId}:time`, () => fetchTimeEntries(issueId));
  const activitiesSWR = useSWR('enum:activities', fetchActivities, { maxAgeMs: 24 * 3600 * 1000 });
  const cfDefsSWR = useSWR('custom_fields_defs', fetchCustomFields, { maxAgeMs: 24 * 3600 * 1000 });
  const cfDefsMap = useMemo(
    () => new Map((cfDefsSWR.data ?? []).map((f) => [f.id, f])),
    [cfDefsSWR.data],
  );

  const refreshAll = () => {
    issueSWR.revalidate();
    timeSWR.revalidate();
    onChanged();
  };

  const mutate = async (patch: Parameters<typeof updateIssue>[1]) => {
    setBusy(true);
    setError('');
    try {
      await updateIssue(issueId, patch);
      refreshAll();
    } catch (e) {
      setError(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const cfNames = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of issue?.custom_fields ?? []) m.set(String(f.id), f.name);
    return m;
  }, [issue]);

  const journals = issue?.journals ?? [];
  const comments = journals.filter((j) => j.notes);
  const history = journals.filter((j) => j.details.length > 0);
  const timeEntries = timeSWR.data ?? [];

  const relatedById = new Map((relatedSWR.data ?? []).map((i) => [i.id, i]));
  const relationGroups = useMemo(() => {
    const groups = new Map<string, { otherId: number }[]>();
    for (const r of issue?.relations ?? []) {
      // тип показываем с точки зрения текущей задачи
      const outgoing = r.issue_id === issueId;
      let type = r.relation_type;
      if (!outgoing) {
        if (type === 'blocks') type = 'blocked';
        else if (type === 'duplicates') type = 'duplicated';
        else if (type === 'precedes') type = 'follows';
        else if (type === 'copied_to') type = 'copied_from';
      }
      const otherId = outgoing ? r.issue_to_id : r.issue_id;
      if (!groups.has(type)) groups.set(type, []);
      groups.get(type)!.push({ otherId });
    }
    return groups;
  }, [issue, issueId]);

  const subtasks = subtasksSWR.data ?? [];
  const subDone = subtasks.filter((s) => withClosed(s.status).is_closed).length;

  const detailValue = (d: Journal['details'][number]): string => {
    const fieldName =
      d.property === 'cf' ? cfNames.get(d.name) ?? `Поле ${d.name}` : FIELD_RU[d.name] ?? d.name;
    const resolve = (v?: string | null) => {
      if (v == null || v === '') return '—';
      if (d.name === 'status_id') return statusById.get(Number(v))?.name ?? v;
      return v.length > 60 ? v.slice(0, 60) + '…' : v;
    };
    return `${fieldName}: ${resolve(d.old_value)} → ${resolve(d.new_value)}`;
  };

  const statusOptions: IssueStatus[] = issue
    ? issue.allowed_statuses !== undefined
      ? issue.allowed_statuses.map(withClosed)
      : statuses
    : [];

  const issueRow = (linked: Issue | undefined, fallbackId: number, key: string | number) => (
    <button className="rel-row" key={key} onClick={() => onOpen(linked?.id ?? fallbackId)}>
      {linked ? (
        <>
          <TrackerIcon tracker={linked.tracker} />
          <span className={`rel-id${withClosed(linked.status).is_closed ? ' closed' : ''}`}>#{linked.id}</span>
          <span className="rel-subject">{linked.subject}</span>
          {linked.priority && <PriorityIcon priority={linked.priority} priorities={priorities} size={14} />}
          {linked.assigned_to ? <Avatar name={linked.assigned_to.name} userId={linked.assigned_to.id} size={22} /> : <span className="no-av" />}
          <Lozenge status={withClosed(linked.status)} />
        </>
      ) : (
        <span className="rel-subject">#{fallbackId}</span>
      )}
    </button>
  );

  const attachmentCard = (a: Attachment) => {
    const isImage = a.content_type?.startsWith('image/');
    const isPdf = a.content_type === 'application/pdf';
    const ext = a.filename.split('.').pop()?.toLowerCase() ?? '';
    const isOdf = ODF_TYPES.has(a.content_type ?? '') || ODF_EXTS.has(ext);
    const isOffice = OFFICE_TYPES.has(a.content_type ?? '') || OFFICE_EXTS.has(ext);
    const canPreview = isImage || isPdf || isOdf || isOffice;

    const inner = (
      <>
        <div className="attach-preview">
          <AttachmentPreview attachment={a} extension={ext} />
        </div>
        <div className="attach-name">{a.filename}</div>
        <div className="attach-meta">
          {fmtSize(a.filesize)}
          {a.created_on && ` · ${new Date(a.created_on).toLocaleDateString('ru-RU')}`}
        </div>
      </>
    );

    if (canPreview) {
      return (
        <button className="attach" key={a.id} onClick={() => setPreviewAtt(a)} title={a.filename}>
          {inner}
        </button>
      );
    }
    return (
      <a className="attach" key={a.id} href={proxyUrl(a.content_url)} target="_blank" rel="noreferrer" title={a.filename}>
        {inner}
      </a>
    );
  };

  const commentBlock = (j: Journal, showNotes: boolean, showDetails: boolean) => (
    <div className="comment" key={j.id}>
      <UserLink user={j.user} nameless avatarSize={28} />
      <div className="body">
        <div className="head">
          <b>{j.user.name}</b>
          <span>{fmtDateTime(j.created_on)}</span>
        </div>
        {showDetails && j.details.length > 0 && (
          <div className="changes">
            {j.details.map((d, i) => (
              <div key={i}>{detailValue(d)}</div>
            ))}
          </div>
        )}
        {showNotes && j.notes && <div className="notes">{j.notes}</div>}
      </div>
    </div>
  );

  const timeBlock = (t: TimeEntry) => (
    <div className="comment" key={`t${t.id}`}>
      <UserLink user={t.user} nameless avatarSize={28} />
      <div className="body">
        <div className="head">
          <b>{t.user.name}</b>
          <span>{new Date(t.spent_on).toLocaleDateString('ru-RU')}</span>
        </div>
        <div className="notes">
          ⏱ {t.hours} ч{t.activity ? ` · ${t.activity.name}` : ''}
          {t.comments ? ` — ${t.comments}` : ''}
        </div>
      </div>
    </div>
  );

  const allFeed = useMemo(() => {
    const items: { date: string; el: JSX.Element }[] = [
      ...journals.map((j) => ({ date: j.created_on, el: commentBlock(j, true, true) })),
      ...timeEntries.map((t) => ({ date: t.created_on, el: timeBlock(t) })),
    ];
    return items.sort((a, b) => a.date.localeCompare(b.date)).map((x) => x.el);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journals, timeEntries, cfNames]);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-top">
          {issue && (
            <span className="crumbs">
              Проекты <span className="sep">/</span> {issue.project.name}
              {issue.parent && (
                <>
                  <span className="sep">/</span>
                  <button className="crumb-link" onClick={() => onOpen(issue.parent!.id)}>
                    #{issue.parent.id}
                  </button>
                </>
              )}
              <span className="sep">/</span>
              <TrackerIcon tracker={issue.tracker} size={14} /> {issue.tracker.name} #{issue.id}
            </span>
          )}
          <span className="spacer" />
          {issue && (
            <LozengeSelect
              status={withClosed(issue.status)}
              options={statusOptions}
              disabled={!canWrite || busy}
              onSelect={(id) => mutate({ status_id: id })}
            />
          )}
          <a href={`${REDMINE_URL}/issues/${issueId}`} target="_blank" rel="noreferrer">
            Redmine ↗
          </a>
          <button className="close" onClick={onClose} title="Закрыть (Esc)">×</button>
        </div>

        {error && <div className="readonly-note">⚠ {error}</div>}
        {!issue && !issueSWR.error && <div className="loading">Загрузка…</div>}
        {issueSWR.error && !issue && <div className="readonly-note">⚠ {issueSWR.error}</div>}

        {issue && (
          <div className="modal-cols">
            <div className="modal-left">
              <h1>{issue.subject}</h1>

              <h4>Описание</h4>
              {issue.description ? <div className="descr">{issue.description}</div> : <div className="empty">Нет описания</div>}

              {(issue.attachments?.length ?? 0) > 0 && (
                <>
                  <h4>
                    Вложения <span className="badge">{issue.attachments!.length}</span>
                  </h4>
                  <div className="attach-grid">{issue.attachments!.map(attachmentCard)}</div>
                </>
              )}

              {(issue.children?.length ?? 0) > 0 && (
                <>
                  <h4>
                    Подзадачи <span className="badge">{issue.children!.length}</span>
                    {subtasks.length > 0 && <span className="done-label">{Math.round((subDone / subtasks.length) * 100)}% готово</span>}
                  </h4>
                  {subtasks.length > 0 && (
                    <div className="progress">
                      <div className="progress-fill" style={{ width: `${(subDone / subtasks.length) * 100}%` }} />
                    </div>
                  )}
                  {(subtasks.length ? subtasks : issue.children!.map((c) => undefined)).map((s, i) =>
                    issueRow(s as Issue | undefined, issue.children![i]?.id ?? 0, s ? (s as Issue).id : `c${i}`),
                  )}
                </>
              )}

              {relationGroups.size > 0 && (
                <>
                  <h4>Связанные задачи</h4>
                  {[...relationGroups.entries()].map(([type, list]) => (
                    <div key={type}>
                      <div className="rel-type">{RELATION_RU[type] ?? type}</div>
                      {list.map((r) => issueRow(relatedById.get(r.otherId), r.otherId, r.otherId))}
                    </div>
                  ))}
                </>
              )}

              <h4>Активность</h4>
              <div className="tabs">
                {(
                  [
                    ['all', 'Все'],
                    ['comments', `Комментарии${comments.length ? ` ${comments.length}` : ''}`],
                    ['history', 'История'],
                    ['worklog', `Трудозатраты${timeEntries.length ? ` ${timeEntries.length}` : ''}`],
                  ] as [Tab, string][]
                ).map(([t, label]) => (
                  <button key={t} className={`tab${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
                    {label}
                  </button>
                ))}
              </div>

              {tab === 'all' && allFeed}
              {tab === 'comments' && comments.map((j) => commentBlock(j, true, false))}
              {tab === 'history' && history.map((j) => commentBlock(j, false, true))}
              {tab === 'worklog' && (
                <>
                  {timeEntries.map(timeBlock)}
                  {canWrite && (
                    <div className="worklog-form">
                      <input
                        type="number"
                        min="0.1"
                        step="0.1"
                        placeholder="Часы"
                        value={hours}
                        onChange={(e) => setHours(e.target.value)}
                      />
                      <input
                        placeholder="Комментарий к работе…"
                        value={workComment}
                        onChange={(e) => setWorkComment(e.target.value)}
                        style={{ flex: 1 }}
                      />
                      <button
                        className="btn-primary"
                        style={{ marginTop: 0 }}
                        disabled={busy || !Number(hours)}
                        onClick={async () => {
                          setBusy(true);
                          setError('');
                          try {
                            await logTime(issueId, Number(hours), activitiesSWR.data?.[0]?.id ?? null, workComment);
                            setHours('');
                            setWorkComment('');
                            timeSWR.revalidate();
                          } catch (e) {
                            setError(String((e as Error).message ?? e));
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        Записать
                      </button>
                    </div>
                  )}
                </>
              )}

              {canWrite && (tab === 'all' || tab === 'comments') && (
                <div className="comment-form">
                  <textarea placeholder="Добавить комментарий…" value={comment} onChange={(e) => setComment(e.target.value)} />
                  <button
                    className="btn-primary"
                    disabled={busy || !comment.trim()}
                    onClick={async () => {
                      await mutate({ notes: comment });
                      setComment('');
                    }}
                  >
                    Отправить
                  </button>
                </div>
              )}
            </div>

            <div className="modal-right">
              <div className="details-card">
                <div className="details-title">Детали</div>

                <div className="detail-row">
                  <span className="detail-label">Исполнитель</span>
                  <span>
                    {issue.assigned_to ? <UserLink user={issue.assigned_to} /> : <span className="empty">Не назначена</span>}
                  </span>
                </div>
                {canWrite && me && issue.assigned_to?.id !== me.id && (
                  <button className="link-btn indent" disabled={busy} onClick={() => mutate({ assigned_to_id: me.id })}>
                    Назначить на меня
                  </button>
                )}

                <div className="detail-row">
                  <span className="detail-label">Приоритет</span>
                  {canWrite ? (
                    <PrioritySelect
                      priority={issue.priority}
                      priorities={priorities}
                      disabled={busy}
                      onSelect={(id) => mutate({ priority_id: id })}
                    />
                  ) : (
                    <span className="detail-flex">
                      <PriorityIcon priority={issue.priority} priorities={priorities} size={14} />
                      {issue.priority.name}
                    </span>
                  )}
                </div>

                <div className="detail-row">
                  <span className="detail-label">Автор</span>
                  <UserLink user={issue.author} />
                </div>

                {issue.due_date && (
                  <div className="detail-row">
                    <span className="detail-label">Срок</span>
                    <span>{issue.due_date}</span>
                  </div>
                )}
                {issue.done_ratio > 0 && (
                  <div className="detail-row">
                    <span className="detail-label">Готовность</span>
                    <span>{issue.done_ratio}%</span>
                  </div>
                )}
                {issue.estimated_hours != null && (
                  <div className="detail-row">
                    <span className="detail-label">Оценка</span>
                    <span>{issue.estimated_hours} ч</span>
                  </div>
                )}
                {(issue.spent_hours ?? 0) > 0 && (
                  <div className="detail-row">
                    <span className="detail-label">Затрачено</span>
                    <span>{issue.spent_hours} ч</span>
                  </div>
                )}

                {(issue.custom_fields ?? [])
                  .filter((f) => {
                    const v = f.value;
                    return v !== null && v !== undefined && String(v).trim() !== '' && !(Array.isArray(v) && v.length === 0);
                  })
                  .map((f) => {
                    const def = cfDefsMap.get(f.id);
                    const possibleValues = def?.possible_values ?? [];
                    const isEditable = canWrite && def?.field_format === 'list' && !def.multiple && possibleValues.length > 0;
                    const displayVal = Array.isArray(f.value) ? f.value.join(', ') : String(f.value ?? '');
                    return (
                      <div className="detail-row" key={f.id}>
                        <span className="detail-label" title={f.name}>{f.name}</span>
                        {isEditable ? (
                          <select
                            className="inline-select"
                            value={displayVal}
                            disabled={busy}
                            onChange={(e) => mutate({ custom_field_values: { [String(f.id)]: e.target.value } })}
                          >
                            {possibleValues.map((v) => (
                              <option key={v.value} value={v.value}>{v.label ?? v.value}</option>
                            ))}
                          </select>
                        ) : (
                          <span className="detail-cf" title={displayVal.length > 60 ? displayVal : undefined}>
                            {displayVal.length > 120 ? displayVal.slice(0, 120) + '…' : displayVal}
                          </span>
                        )}
                      </div>
                    );
                  })}
              </div>
              <div className="dates">
                Создана {fmtDateTime(issue.created_on)}
                <br />
                Обновлена {fmtDateTime(issue.updated_on)}
              </div>
            </div>
          </div>
        )}
      </div>

      {previewAtt && (() => {
        const ext = previewAtt.filename.split('.').pop()?.toLowerCase() ?? '';
        const isImg = previewAtt.content_type?.startsWith('image/');
        const isPdf = previewAtt.content_type === 'application/pdf';
        const isOdf = ODF_TYPES.has(previewAtt.content_type ?? '') || ODF_EXTS.has(ext);
        const isOffice = OFFICE_TYPES.has(previewAtt.content_type ?? '') || OFFICE_EXTS.has(ext);
        const proxied = proxyUrl(previewAtt.content_url);
        // ViewerJS получает URL документа через hash; т.к. сам viewer живёт на том же хосте,
        // передаём абсолютный URL чтобы webodf мог его загрузить через XMLHttpRequest
        const viewerSrc = `/ViewerJS/index.html#${encodeURIComponent(proxied)}`;
        return (
          <div className="lightbox-overlay" onMouseDown={(e) => e.target === e.currentTarget && setPreviewAtt(null)}>
            <button className="lightbox-close" onClick={() => setPreviewAtt(null)} title="Закрыть">×</button>
            <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
              {isImg && <img src={proxied} alt={previewAtt.filename} />}
              {isPdf && <iframe src={proxied} title={previewAtt.filename} />}
              {isOdf && <iframe src={viewerSrc} title={previewAtt.filename} className="odf-frame" />}
              {isOffice && <OfficeViewer src={proxied} filename={previewAtt.filename} />}
              <div className="lightbox-footer">
                <span className="lightbox-name">{previewAtt.filename}</span>
                <a href={proxied} target="_blank" rel="noreferrer">Скачать ↓</a>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
