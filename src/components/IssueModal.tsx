import { useEffect, useMemo, useState } from 'react';
import type { Attachment, Issue, IssueStatus, Priority, User } from '../types';
import {
  fetchActivities,
  fetchCustomFields,
  fetchIssue,
  fetchIssuesByIds,
  fetchProjectUsers,
  fetchSubtasks,
  fetchTimeEntries,
  inlineAttachmentUrl,
  addWatcher,
  proxyUrl,
  REDMINE_URL,
  removeWatcher,
  thumbnailUrl,
  updateIssue,
} from '../api';
import { useSWR } from '../swr';
import { attachmentKind } from '../attachments';
import { useMentions } from '../useMentions';
import { TextileContent } from './TextileContent';
import { PriorityIcon, TrackerIcon } from './icons';
import { Avatar } from './Avatar';
import { UserLink } from './UserLink';
import { Lozenge, LozengeSelect } from './Lozenge';
import { OfficeViewer } from './OfficeViewer';
import { PrioritySelect } from './PrioritySelect';
import { ActivityPanel } from './ActivityPanel';
import { UserPicker } from './UserPicker';

function AttachmentPreview({ attachment, extension }: { attachment: Attachment; extension: string }) {
  const { isImage, canThumbnail } = attachmentKind(attachment);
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

interface Props {
  issueId: number;
  statuses: IssueStatus[];
  priorities: Priority[];
  me: User | null;
  canWrite: boolean;
  onClose: () => void;
  onChanged: () => void;
  onOpen: (id: number) => void;
  onLoaded?: (issue: Issue) => void;
  onOpenBoard?: (issue: Issue) => void;
  onCreateChild?: (issue: Issue) => void;
}

export function IssueModal(props: Props) {
  const { issueId, statuses, priorities, me, canWrite, onClose, onChanged, onOpen, onLoaded, onOpenBoard, onCreateChild } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [previewAtt, setPreviewAtt] = useState<Attachment | null>(null);
  const [activityEditing, setActivityEditing] = useState(false);
  const [escapeEditorSignal, setEscapeEditorSignal] = useState(0);
  const [peopleNeeded, setPeopleNeeded] = useState(false);

  useEffect(() => setPeopleNeeded(false), [issueId]);

  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.create-overlay')) return;
      e.preventDefault();
      e.stopPropagation();
      if (activityEditing) setEscapeEditorSignal((value) => value + 1);
      else if (previewAtt) setPreviewAtt(null);
      else onClose();
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [activityEditing, onClose, previewAtt]);

  const statusById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses]);
  const withClosed = (s: IssueStatus): IssueStatus => ({ ...s, is_closed: s.is_closed ?? statusById.get(s.id)?.is_closed });

  const issueSWR = useSWR(`issue:${issueId}`, () => fetchIssue(issueId));
  const issue = issueSWR.data;
  const membersSWR = useSWR(
    peopleNeeded && issue ? `project:${issue.project.id}:members` : null,
    () => fetchProjectUsers(issue!.project.id),
    { maxAgeMs: 6 * 3600 * 1000 },
  );

  // Как только известен реальный заголовок — сообщаем наверх (для списка «Недавние»)
  useEffect(() => {
    if (issue) onLoaded?.(issue);
  }, [issue, onLoaded]);

  // @упоминания резолвим один раз — и для описания, и для ленты активности
  const { mentionMap, mentionCandidates } = useMentions(issue ?? null, me);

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

  const mutateWatcher = async (action: 'add' | 'remove', userId: number) => {
    setBusy(true);
    setError('');
    try {
      if (action === 'add') await addWatcher(issueId, userId);
      else await removeWatcher(issueId, userId);
      await issueSWR.revalidate();
      onChanged();
    } catch (e) {
      setError(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };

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
    const { ext, canPreview } = attachmentKind(a);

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
          {issue && (issue.children?.length ?? 0) > 0 && onOpenBoard && (
            <button className="modal-top-action" onClick={() => onOpenBoard(issue)}>Доска цели</button>
          )}
          {issue && canWrite && onCreateChild && (
            <button className="modal-top-action" onClick={() => onCreateChild(issue)}>+ Подзадача</button>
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
              {issue.description
                ? <TextileContent text={issue.description} issueId={issue.id} attachments={issue.attachments ?? []} mentions={mentionMap} onOpenIssue={onOpen} />
                : <div className="empty">Нет описания</div>}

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

              <ActivityPanel
                issue={issue}
                statuses={statuses}
                priorities={priorities}
                me={me}
                canWrite={canWrite}
                timeEntries={timeEntries}
                timeLoading={!timeSWR.fresh && !timeSWR.data}
                timeError={timeSWR.error}
                activities={activitiesSWR.data ?? []}
                escapeEditorSignal={escapeEditorSignal}
                onEditorStateChange={setActivityEditing}
                onRefresh={issueSWR.revalidate}
                onRefreshTime={timeSWR.revalidate}
                onChanged={onChanged}
                onOpenIssue={onOpen}
                onPreviewAttachment={setPreviewAtt}
                mentions={mentionMap}
                mentionCandidates={mentionCandidates}
              />
            </div>

            <div className="modal-right">
              <div className="details-card">
                <div className="details-title">Детали</div>

                <div className="detail-row">
                  <span className="detail-label">Исполнитель</span>
                  {canWrite ? (
                    <UserPicker
                      value={issue.assigned_to}
                      users={membersSWR.data ?? []}
                      loading={peopleNeeded && !membersSWR.data && !membersSWR.error}
                      disabled={busy}
                      allowEmpty
                      placeholder="Не назначена"
                      onOpen={() => setPeopleNeeded(true)}
                      onSelect={(id) => mutate({ assigned_to_id: id })}
                    />
                  ) : (
                    <span>{issue.assigned_to ? <UserLink user={issue.assigned_to} /> : <span className="empty">Не назначена</span>}</span>
                  )}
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

                <div className="detail-row detail-watchers">
                  <span className="detail-label">Наблюдатели</span>
                  <span className="watcher-list">
                    {(issue.watchers ?? []).length === 0 && <span className="empty">Нет</span>}
                    {(issue.watchers ?? []).map((watcher) => (
                      <span className="watcher-chip" key={watcher.id}>
                        <UserLink user={watcher} />
                        {canWrite && (
                          <button type="button" disabled={busy} title="Удалить наблюдателя" onClick={() => mutateWatcher('remove', watcher.id)}>×</button>
                        )}
                      </span>
                    ))}
                    {canWrite && (
                      <UserPicker
                        users={(membersSWR.data ?? []).filter((user) => !(issue.watchers ?? []).some((watcher) => watcher.id === user.id))}
                        loading={peopleNeeded && !membersSWR.data && !membersSWR.error}
                        disabled={busy}
                        placeholder="+ Добавить"
                        onOpen={() => setPeopleNeeded(true)}
                        onSelect={(id) => mutateWatcher('add', id)}
                      />
                    )}
                  </span>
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
        const { isImage: isImg, isPdf, isOdf, isOffice, isText } = attachmentKind(previewAtt);
        const inlineSrc = inlineAttachmentUrl(previewAtt.id);
        const downloadSrc = proxyUrl(previewAtt.content_url);
        // ViewerJS получает URL документа через hash; т.к. сам viewer живёт на том же хосте,
        // передаём абсолютный URL чтобы webodf мог его загрузить через XMLHttpRequest
        const viewerSrc = `/ViewerJS/index.html#${encodeURIComponent(inlineSrc)}`;
        return (
          <div className="lightbox-overlay" onMouseDown={(e) => e.target === e.currentTarget && setPreviewAtt(null)}>
            <button className="lightbox-close" onClick={() => setPreviewAtt(null)} title="Закрыть">×</button>
            <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
              {isImg && <img src={inlineSrc} alt={previewAtt.filename} />}
              {isPdf && <iframe src={inlineSrc} title={previewAtt.filename} />}
              {isOdf && <iframe src={viewerSrc} title={previewAtt.filename} className="odf-frame" />}
              {isOffice && <OfficeViewer src={inlineSrc} filename={previewAtt.filename} />}
              {isText && <iframe src={inlineSrc} title={previewAtt.filename} />}
              <div className="lightbox-footer">
                <span className="lightbox-name">{previewAtt.filename}</span>
                <span className="lightbox-actions">
                  <a href={inlineSrc} target="_blank" rel="noreferrer">Открыть ↗</a>
                  <a href={downloadSrc} target="_blank" rel="noreferrer">Скачать ↓</a>
                </span>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
