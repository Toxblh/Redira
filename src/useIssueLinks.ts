import { useMemo } from 'react';
import { fetchIssuesByIds } from './api';
import { useSWR } from './swr';
import type { IssueLink } from './components/TextileContent';

const HOUR = 3600 * 1000;

/**
 * Ссылки на задачи в Redmine пишутся как `#123` (и `##123`). Вытаскиваем номера,
 * пропуская `#note-5` и хвосты вроде `#123-2` (там 123 — это задача).
 */
export function extractIssueIds(text: string): number[] {
  const ids = new Set<number>();
  for (const match of text.matchAll(/(?:^|[^\w&#])##?(\d+)\b/g)) ids.add(Number(match[1]));
  return [...ids].slice(0, 100); // fetchIssuesByIds тянет одной страницей на 100
}

/**
 * Резолвим упомянутые в тексте задачи в трекер/тему/статус, чтобы показать их
 * инлайном как smart-link в Jira. Кэш общий (useSWR по набору id).
 */
export function useIssueLinks(text: string | null): Map<number, IssueLink> {
  const ids = useMemo(() => (text ? extractIssueIds(text) : []), [text]);
  const key = ids.length ? `issue-links:${[...ids].sort((a, b) => a - b).join(',')}` : null;
  const swr = useSWR(key, () => fetchIssuesByIds(ids), { maxAgeMs: HOUR });

  return useMemo(() => {
    const map = new Map<number, IssueLink>();
    for (const issue of swr.data ?? []) {
      map.set(issue.id, { id: issue.id, tracker: issue.tracker.name, subject: issue.subject, status: issue.status });
    }
    return map;
  }, [swr.data]);
}
