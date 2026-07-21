import { useMemo } from 'react';
import { fetchIssues, fetchQueries } from '../api';
import { useSWR } from '../swr';
import { IssueList } from './IssueList';

const HOUR = 3600 * 1000;

interface Props {
  projectId: number;
  /** id выбранного сохранённого фильтра из URL. */
  queryId: number | null;
  onSelectQuery: (id: number | null) => void;
  onOpenIssue: (id: number, subject: string) => void;
}

export function Filters({ projectId, queryId, onSelectQuery, onOpenIssue }: Props) {
  const queriesSWR = useSWR('queries:all', fetchQueries, { maxAgeMs: HOUR });

  // Показываем глобальные фильтры и фильтры этого проекта
  const queries = useMemo(() => {
    const all = queriesSWR.data ?? [];
    return all
      .filter((q) => q.project_id === null || q.project_id === projectId)
      .sort((a, b) => Number(a.project_id === null) - Number(b.project_id === null) || a.name.localeCompare(b.name, 'ru'));
  }, [queriesSWR.data, projectId]);

  const resultSWR = useSWR(
    queryId ? `query-run:${queryId}` : null,
    () => fetchIssues({ queryId: queryId! }),
  );

  return (
    <div className="filters-view">
      <aside className="filters-side">
        {!queriesSWR.data && !queriesSWR.error && <div className="loading">Загружаю фильтры…</div>}
        {queriesSWR.error && <div className="readonly-note">⚠ {queriesSWR.error}</div>}
        {queriesSWR.data && !queries.length && <div className="sidebar-empty">Нет доступных фильтров.</div>}
        {queries.map((query) => (
          <button
            key={query.id}
            className={`filter-item${query.id === queryId ? ' active' : ''}`}
            onClick={() => onSelectQuery(query.id === queryId ? null : query.id)}
            title={query.name}
          >
            <span className="filter-name">{query.name}</span>
            {query.project_id === null && <span className="filter-global" title="Глобальный фильтр">глоб.</span>}
          </button>
        ))}
      </aside>

      <section className="filters-result">
        {!queryId && <div className="sidebar-empty">Выберите фильтр слева.</div>}
        {queryId && !resultSWR.data && !resultSWR.error && <div className="loading">Выполняю фильтр…</div>}
        {queryId && resultSWR.error && <div className="readonly-note">⚠ Не удалось выполнить фильтр: {resultSWR.error}</div>}
        {queryId && resultSWR.data && (
          <>
            <div className="filters-count">Найдено: {resultSWR.data.total}{resultSWR.data.issues.length < resultSWR.data.total ? ` (показаны первые ${resultSWR.data.issues.length})` : ''}</div>
            <IssueList issues={resultSWR.data.issues} onOpen={onOpenIssue} />
          </>
        )}
      </section>
    </div>
  );
}
