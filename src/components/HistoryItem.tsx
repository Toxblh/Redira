import { useState } from 'react';
import { formatHistoryEvent, type ActivityLookups, type FormattedValue } from '../activity-formatters';
import type { CreatedEvent, HistoryEvent } from '../activity-model';
import type { Issue, Named } from '../types';
import { PriorityIcon } from './icons';
import { Lozenge } from './Lozenge';
import { ActivityAuthor, ActivityTime, authorName } from './ActivityCommon';
import { Avatar } from './Avatar';

function HistoryValue({ value, lookups, onOpenIssue }: { value: FormattedValue; lookups: ActivityLookups; onOpenIssue: (id: number) => void }) {
  const [expanded, setExpanded] = useState(false);
  if (value.kind === 'empty') return <span className="history-empty">{value.text}</span>;
  if (value.kind === 'status') {
    const status = lookups.statuses.find((item) => item.id === value.id);
    return status ? <Lozenge status={status} /> : <span>{value.text}</span>;
  }
  if (value.kind === 'priority') {
    const priority = lookups.priorities.find((item) => item.id === value.id);
    return <span className="history-person">{priority && <PriorityIcon priority={priority} priorities={lookups.priorities} size={14} />}{value.text}</span>;
  }
  if (value.kind === 'user') return <span className="history-person"><Avatar name={value.text} userId={value.id} size={20} />{value.text}</span>;
  if (value.kind === 'issue' && value.id) return <button className="history-issue" onClick={() => onOpenIssue(value.id!)}>{value.text}</button>;
  const long = value.text.length > 180;
  return (
    <span className={`history-text${expanded ? ' expanded' : ''}`}>
      {long && !expanded ? `${value.text.slice(0, 180)}…` : value.text}
      {long && <button onClick={() => setExpanded(!expanded)}>{expanded ? 'Свернуть' : 'Показать полностью'}</button>}
    </span>
  );
}

export function CreatedItem({ event, issue }: { event: CreatedEvent; issue: Issue }) {
  return (
    <article className="activity-item history-item">
      <ActivityAuthor user={event.author} />
      <div className="activity-body">
        <div className="history-action"><strong>{authorName(event.author)}</strong> создал задачу</div>
        <div className="history-date"><ActivityTime date={event.date} /></div>
        <div className="history-created">#{issue.id} {issue.subject}</div>
      </div>
    </article>
  );
}

export function HistoryItem({ event, lookups, onOpenIssue }: { event: HistoryEvent; lookups: ActivityLookups; onOpenIssue: (id: number) => void }) {
  const formatted = formatHistoryEvent(event, lookups);
  return (
    <article className="activity-item history-item">
      <ActivityAuthor user={event.author} />
      <div className="activity-body">
        <div className="history-action"><strong>{authorName(event.author)}</strong> {formatted.action}</div>
        <div className="history-date"><ActivityTime date={event.date} /></div>
        <div className="history-change">
          <HistoryValue value={formatted.oldValue} lookups={lookups} onOpenIssue={onOpenIssue} />
          <span className="history-arrow">→</span>
          <HistoryValue value={formatted.newValue} lookups={lookups} onOpenIssue={onOpenIssue} />
        </div>
      </div>
    </article>
  );
}
