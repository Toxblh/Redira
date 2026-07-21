import { useEffect, useRef } from 'react';
import { fetchNews } from '../api';
import { useSWR } from '../swr';
import { TextileContent } from './TextileContent';
import { Avatar } from './Avatar';

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' });
}

interface Props {
  projectId: number;
  /** id новости из URL — к ней прокручиваем и подсвечиваем. */
  focusId: number | null;
  onOpenNews: (id: number | null) => void;
  onOpenIssue: (id: number) => void;
}

export function News({ projectId, focusId, onOpenNews, onOpenIssue }: Props) {
  const swr = useSWR(`news:${projectId}`, () => fetchNews(projectId));
  const focusRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusId && focusRef.current) focusRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [focusId, swr.data]);

  const items = swr.data;
  if (!items && !swr.error) return <div className="loading">Загружаю новости…</div>;
  if (swr.error) return <div className="readonly-note">⚠ {swr.error}</div>;
  if (!items?.length) return <div className="sidebar-empty">В проекте нет новостей.</div>;

  return (
    <div className="news-list">
      {items.map((item) => (
        <article
          key={item.id}
          ref={item.id === focusId ? focusRef : undefined}
          className={`news-item${item.id === focusId ? ' focused' : ''}`}
        >
          <div className="news-head">
            <button className="news-title" onClick={() => onOpenNews(item.id === focusId ? null : item.id)}>
              {item.title}
            </button>
            <div className="news-meta">
              {item.author && (
                <>
                  <Avatar name={item.author.name} userId={item.author.id} size={20} />
                  {item.author.name}
                  <span className="sep">·</span>
                </>
              )}
              {fmtDate(item.created_on)}
            </div>
          </div>
          {item.summary && <p className="news-summary">{item.summary}</p>}
          {item.description && (
            <TextileContent
              text={item.description}
              issueId={0}
              className="news-body"
              onOpenIssue={onOpenIssue}
            />
          )}
        </article>
      ))}
    </div>
  );
}
