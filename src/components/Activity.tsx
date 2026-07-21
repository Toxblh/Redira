import { useMemo } from 'react';
import type { Issue } from '../types';
import { fetchIssues } from '../api';
import { useSWR } from '../swr';
import { Lozenge } from './Lozenge';
import { Avatar } from './Avatar';

/**
 * Лента активности проекта. Полноценного JSON-эндпоинта событий в Redmine нет
 * (activity.atom требует feed-key, а список задач не отдаёт журналы), поэтому
 * показываем недавно обновлённые задачи, сгруппированные по дням — как «Recent activity» в Jira.
 */

function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

function dayLabel(key: string): string {
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  if (key === today) return 'Сегодня';
  if (key === yesterday) return 'Вчера';
  return new Date(`${key}T00:00:00`).toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' });
}

function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
}

interface Props {
  projectId: number;
  onOpen: (id: number, subject: string) => void;
}

export function Activity({ projectId, onOpen }: Props) {
  const swr = useSWR(`activity:${projectId}`, () => fetchIssues({ projectId, closed: true }).then(async (closed) => {
    const open = await fetchIssues({ projectId });
    // объединяем открытые и закрытые, сортируем по времени изменения
    const all = [...open.issues, ...closed.issues];
    all.sort((a, b) => new Date(b.updated_on).getTime() - new Date(a.updated_on).getTime());
    return all;
  }));

  const groups = useMemo(() => {
    const map = new Map<string, Issue[]>();
    for (const issue of swr.data ?? []) {
      const key = dayKey(issue.updated_on);
      map.set(key, [...(map.get(key) ?? []), issue]);
    }
    return [...map.entries()];
  }, [swr.data]);

  if (!swr.data && !swr.error) return <div className="loading">Загружаю ленту…</div>;
  if (swr.error) return <div className="readonly-note">⚠ {swr.error}</div>;
  if (!groups.length) return <div className="sidebar-empty">Пока нет активности.</div>;

  return (
    <div className="activity-feed">
      {groups.map(([key, issues]) => (
        <div key={key} className="activity-day">
          <h3 className="activity-date">{dayLabel(key)}</h3>
          {issues.map((issue) => (
            <button key={issue.id} className="activity-row" onClick={() => onOpen(issue.id, issue.subject)}>
              <span className="activity-time">{timeLabel(issue.updated_on)}</span>
              <span className="activity-tracker">{issue.tracker.name}</span>
              <span className="activity-id">#{issue.id}</span>
              <span className="activity-subj">{issue.subject}</span>
              <span className="activity-right">
                <Lozenge status={issue.status} />
                {issue.assigned_to && <Avatar name={issue.assigned_to.name} userId={issue.assigned_to.id} size={22} />}
              </span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
