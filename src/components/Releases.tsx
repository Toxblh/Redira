import { fetchIssues, fetchReleases } from '../api';
import { useSWR } from '../swr';
import { IssueList } from './IssueList';

const HOUR = 3600 * 1000;

function fmtDate(value?: string | null): string | null {
  if (!value) return null;
  return new Date(`${value}T00:00:00`).toLocaleDateString('ru', { day: 'numeric', month: 'short', year: 'numeric' });
}

function statusLabel(status?: string): string {
  return status === 'closed' ? 'закрыта' : status === 'locked' ? 'заблокирована' : 'открыта';
}

interface Props {
  projectId: number;
  /** id развёрнутой версии из URL. */
  openVersionId: number | null;
  onToggleVersion: (id: number | null) => void;
  onOpenIssue: (id: number, subject: string) => void;
}

export function Releases({ projectId, openVersionId, onToggleVersion, onOpenIssue }: Props) {
  const swr = useSWR(`releases:${projectId}`, () => fetchReleases(projectId), { maxAgeMs: HOUR });
  // задачи тянем только для раскрытой версии
  const issuesSWR = useSWR(
    openVersionId ? `release-issues:${openVersionId}` : null,
    () => fetchIssues({ projectId, fixedVersionId: openVersionId! }),
  );

  const versions = swr.data;
  if (!versions && !swr.error) return <div className="loading">Загружаю релизы…</div>;
  if (swr.error) return <div className="readonly-note">⚠ {swr.error}</div>;
  if (!versions?.length) return <div className="sidebar-empty">В проекте нет версий.</div>;

  return (
    <div className="releases">
      {versions.map((version) => {
        const percent = version.total ? Math.round((version.closed / version.total) * 100) : 0;
        const due = fmtDate(version.due_date);
        const open = version.id === openVersionId;
        return (
          <div key={version.id} className={`release${open ? ' open' : ''}`}>
            <button className="release-head" onClick={() => onToggleVersion(open ? null : version.id)}>
              <span className="release-caret">{open ? '▾' : '▸'}</span>
              <span className="release-name">{version.name}</span>
              <span className={`release-status release-${version.status ?? 'open'}`}>{statusLabel(version.status)}</span>
              {due && <span className="release-due">до {due}</span>}
              <span className="release-progress">
                <span className="release-bar"><span className="release-bar-fill" style={{ width: `${percent}%` }} /></span>
                <span className="release-count">{version.closed}/{version.total} · {percent}%</span>
              </span>
            </button>
            {open && (
              !issuesSWR.data && !issuesSWR.error
                ? <div className="loading">Загружаю задачи версии…</div>
                : issuesSWR.error
                  ? <div className="readonly-note">⚠ {issuesSWR.error}</div>
                  : <IssueList issues={issuesSWR.data!.issues} onOpen={onOpenIssue} />
            )}
          </div>
        );
      })}
    </div>
  );
}
