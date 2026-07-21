import type { Issue } from '../types';
import { Lozenge } from './Lozenge';
import { Avatar } from './Avatar';

/** Плоский список задач в стиле Jira issue navigator — для результатов фильтра и релизов. */
export function IssueList({ issues, onOpen }: { issues: Issue[]; onOpen: (id: number, subject: string) => void }) {
  if (!issues.length) return <div className="sidebar-empty">Нет задач.</div>;
  return (
    <div className="issue-list">
      {issues.map((issue) => (
        <button key={issue.id} className="issue-list-row" onClick={() => onOpen(issue.id, issue.subject)}>
          <span className="issue-list-tracker">{issue.tracker.name}</span>
          <span className="issue-list-id">#{issue.id}</span>
          <span className={`issue-list-subj${issue.status.is_closed ? ' closed' : ''}`}>{issue.subject}</span>
          <span className="issue-list-right">
            {issue.fixed_version && <span className="issue-list-version">{issue.fixed_version.name}</span>}
            <Lozenge status={issue.status} />
            {issue.assigned_to && <Avatar name={issue.assigned_to.name} userId={issue.assigned_to.id} size={22} />}
          </span>
        </button>
      ))}
    </div>
  );
}
