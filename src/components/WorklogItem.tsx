import type { WorklogEvent } from '../activity-model';
import { ActivityAuthor, ActivityTime, authorName } from './ActivityCommon';

export function WorklogItem({ event }: { event: WorklogEvent }) {
  const { entry } = event;
  return (
    <article className="activity-item worklog-item">
      <ActivityAuthor user={event.author} />
      <div className="activity-body">
        <div className="history-action"><strong>{authorName(event.author)}</strong> зарегистрировал трудозатраты</div>
        <div className="history-date"><ActivityTime date={event.date} /></div>
        <div className="worklog-value">
          <strong>{entry.hours.toLocaleString('ru-RU')} ч</strong>
          {entry.activity && <> · {entry.activity.name}</>}
          {entry.comments && <> — {entry.comments}</>}
          <span> · {new Date(entry.spent_on).toLocaleDateString('ru-RU')}</span>
        </div>
      </div>
    </article>
  );
}
