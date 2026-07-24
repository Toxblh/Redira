import { useEffect, useMemo, useState } from 'react';
import type { Issue, IssueStatus, Priority, User } from '../types';
import { fetchIssueJournals, fetchQueries, fetchRecentIssues, findFavoritesQueryId } from '../api';
import { readCache, useSWR, writeCache } from '../swr';
import { formatAbsoluteDate, formatRelativeTime } from '../activity-formatters';
import {
  collectNames,
  EMPTY_SEEN,
  isNew,
  issueBullets,
  markSeen,
  type BulletContext,
  type DashboardBullet,
  type SeenState,
} from '../dashboard-model';
import { Lozenge } from './Lozenge';
import { Avatar } from './Avatar';
import { ClipIcon, EyeGlyph, StarGlyph, UserGlyph } from './icons';

const HOUR = 3600 * 1000;
const FETCH_LIMIT = 20; // сколько свежих задач тянем на блок
const RENDER_PER_BLOCK = 8; // сколько показываем (и для скольких грузим журналы)
const JOURNAL_WORKERS = 6;
const SEEN_KEY = 'dashboardSeen';

type BlockKey = 'watched' | 'favorites' | 'mine';

interface Block {
  key: BlockKey;
  title: string;
  glyph: JSX.Element;
  empty: string;
  issues: Issue[];
  total: number;
}

interface DashboardData {
  blocks: Block[];
  journals: Record<number, Issue>;
}

/** Журналы для показанных задач — параллельно, с ограничением по числу воркеров. */
async function loadJournals(ids: number[]): Promise<Record<number, Issue>> {
  const out: Record<number, Issue> = {};
  let cursor = 0;
  const workers = Array.from({ length: Math.min(JOURNAL_WORKERS, ids.length) }, async () => {
    while (cursor < ids.length) {
      const id = ids[cursor++];
      try {
        out[id] = await fetchIssueJournals(id);
      } catch {
        /* без журналов — покажем только шапку задачи */
      }
    }
  });
  await Promise.all(workers);
  return out;
}

async function loadDashboard(favQueryId: number | null): Promise<DashboardData> {
  const [watched, favorites, mine] = await Promise.all([
    fetchRecentIssues({ watchedByMe: true, allStatuses: true }, FETCH_LIMIT),
    favQueryId ? fetchRecentIssues({ queryId: favQueryId }, FETCH_LIMIT) : Promise.resolve<Issue[]>([]),
    fetchRecentIssues({ assignedToMe: true, allStatuses: true }, FETCH_LIMIT),
  ]);
  const blocks: Block[] = [
    { key: 'watched', title: 'Наблюдаемые', glyph: <EyeGlyph />, empty: 'Вы ни за чем не наблюдаете.', issues: watched.slice(0, RENDER_PER_BLOCK), total: watched.length },
    { key: 'favorites', title: 'Избранное', glyph: <StarGlyph />, empty: favQueryId ? 'Нет избранных задач.' : 'Не найден фильтр избранного.', issues: favorites.slice(0, RENDER_PER_BLOCK), total: favorites.length },
    { key: 'mine', title: 'Мои задачи', glyph: <UserGlyph />, empty: 'Нет задач на вас.', issues: mine.slice(0, RENDER_PER_BLOCK), total: mine.length },
  ];
  const ids = [...new Set(blocks.flatMap((b) => b.issues.map((i) => i.id)))];
  const journals = await loadJournals(ids);
  return { blocks, journals };
}

interface Props {
  me: User | null;
  statuses: IssueStatus[];
  priorities: Priority[];
  onOpen: (id: number, subject: string) => void;
}

export function Dashboard({ me, statuses, priorities, onOpen }: Props) {
  const queriesSWR = useSWR('queries:all', fetchQueries, { maxAgeMs: HOUR });
  const favQueryId = useMemo(() => findFavoritesQueryId(queriesSWR.data ?? []), [queriesSWR.data]);

  // Ждём справочник фильтров (обычно уже в кэше), чтобы не грузить дашборд дважды из-за смены favQueryId.
  const dashboardSWR = useSWR<DashboardData>(
    me && queriesSWR.data ? `dashboard:${favQueryId ?? 'none'}` : null,
    () => loadDashboard(favQueryId),
  );

  const [seen, setSeen] = useState<SeenState>(() => readCache<SeenState>(SEEN_KEY) ?? EMPTY_SEEN);

  const data = dashboardSWR.data;
  const shownIssues = useMemo(() => data?.blocks.flatMap((b) => b.issues) ?? [], [data]);

  // Первый визит: ставим отметку времени, чтобы со следующего раза «новое» подсвечивалось само.
  useEffect(() => {
    if (!data || readCache<SeenState>(SEEN_KEY)) return;
    writeCache(SEEN_KEY, { lastVisit: new Date().toISOString(), seen: {} });
  }, [data]);

  const nameById = useMemo(
    () => collectNames([...shownIssues, ...Object.values(data?.journals ?? {})]),
    [shownIssues, data],
  );
  const ctx: BulletContext = useMemo(() => ({ statuses, priorities, nameById }), [statuses, priorities, nameById]);
  const statusById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses]);

  const newCount = useMemo(() => shownIssues.filter((i) => isNew(i, seen)).length, [shownIssues, seen]);

  const markAll = () => {
    const next = markSeen(shownIssues, seen);
    setSeen(next);
    writeCache(SEEN_KEY, next);
  };

  if (!me) return <div className="readonly-note">Дашборд доступен после входа по API-ключу.</div>;
  if (!data && !dashboardSWR.error) return <div className="loading">Собираю активность…</div>;
  if (dashboardSWR.error && !data) return <div className="readonly-note">⚠ {dashboardSWR.error}</div>;

  return (
    <div className="dashboard">
      <div className="dashboard-head">
        <span className="dashboard-sub">
          Свежая активность по вашим задачам{!dashboardSWR.fresh && data && ' · обновляю…'}
        </span>
        {newCount > 0 && (
          <button className="btn-filter" onClick={markAll}>Отметить прочитанным ({newCount})</button>
        )}
      </div>

      <div className="dashboard-cols">
        {data!.blocks.map((block) => (
          <section key={block.key} className="dash-col">
            <h2 className="dash-col-title">
              <span className="dash-col-glyph">{block.glyph}</span>
              {block.title}
              <span className="dash-count">{block.total}</span>
              {block.issues.some((i) => isNew(i, seen)) && (
                <span className="dash-new-badge">{block.issues.filter((i) => isNew(i, seen)).length} новых</span>
              )}
            </h2>
            {block.issues.length === 0
              ? <div className="sidebar-empty">{block.empty}</div>
              : (
                <div className="dash-col-scroll">
                  {block.issues.map((issue) => (
                    <IssueCard
                      key={issue.id}
                      issue={issue}
                      bullets={data!.journals[issue.id] ? issueBullets(data!.journals[issue.id], ctx) : []}
                      fresh={isNew(issue, seen)}
                      statusById={statusById}
                      onOpen={onOpen}
                    />
                  ))}
                </div>
              )}
          </section>
        ))}
      </div>
    </div>
  );
}

function IssueCard({
  issue,
  bullets,
  fresh,
  statusById,
  onOpen,
}: {
  issue: Issue;
  bullets: DashboardBullet[];
  fresh: boolean;
  statusById: Map<number, IssueStatus>;
  onOpen: (id: number, subject: string) => void;
}) {
  const open = () => onOpen(issue.id, issue.subject);
  return (
    <div
      className={`dash-card${fresh ? ' is-new' : ''}`}
      role="button"
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }}
    >
      <div className="dash-card-top">
        {fresh && <span className="dash-dot" title="Изменилось с прошлого визита" />}
        <span className="dash-tracker">{issue.tracker.name}</span>
        <span className="dash-id">#{issue.id}</span>
        <span className="dash-subj">{issue.subject}</span>
        <span className="dash-card-right">
          <Lozenge status={issue.status} />
          {issue.assigned_to && <Avatar name={issue.assigned_to.name} userId={issue.assigned_to.id} size={22} />}
        </span>
      </div>
      {bullets.length > 0 && (
        <ul className="dash-bullets">
          {bullets.map((bullet) => {
            const status = bullet.statusId != null ? statusById.get(bullet.statusId) : undefined;
            return (
              <li key={bullet.id} className={`dash-bullet dash-bullet-${bullet.kind}`}>
                {bullet.author && <Avatar name={bullet.author.name} userId={bullet.author.id} size={16} />}
                <span className="dash-bullet-text">
                  {bullet.kind === 'status' && status
                    ? <>сменил статус <Lozenge status={status} /></>
                    : bullet.text}
                </span>
                {bullet.kind === 'comment' && bullet.attachCount && (
                  <span className="dash-clip" title={`Вложений: ${bullet.attachCount}`}>
                    <ClipIcon />{bullet.attachCount}
                  </span>
                )}
                <time className="dash-bullet-time" dateTime={bullet.date} title={formatAbsoluteDate(bullet.date)}>
                  {formatRelativeTime(bullet.date)}
                </time>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
