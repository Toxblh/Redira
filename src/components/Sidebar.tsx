import { useMemo, useState } from 'react';
import type { Project } from '../types';
import { readList, writeCache } from '../swr';
import { BoardGlyph, DashboardGlyph, UserGlyph } from './icons';

const PALETTE = ['#0052cc', '#00875a', '#de350b', '#5243aa', '#ff8b00', '#00a3bf', '#403294'];
const FAV_KEY = 'favProjects';

export interface RecentIssue {
  id: number;
  subject: string;
}

interface Props {
  projects: Project[];
  projectsReady: boolean;
  activeProjectId: number | null;
  viewKind: 'dashboard' | 'mine' | 'project' | 'parent' | null;
  hasMe: boolean;
  recentIssues: RecentIssue[];
  onSelectProject: (id: number) => void;
  onSelectDashboard: () => void;
  onSelectMine: () => void;
  onOpenIssue: (id: number) => void;
}

export function Sidebar(props: Props) {
  const [filter, setFilter] = useState('');
  const [favs, setFavs] = useState<number[]>(() => readList<number>(FAV_KEY));
  const [showRecent, setShowRecent] = useState(true);

  const toggleFav = (id: number) => {
    const next = favs.includes(id) ? favs.filter((f) => f !== id) : [...favs, id];
    setFavs(next);
    writeCache(FAV_KEY, next);
  };

  const byId = useMemo(() => new Map(props.projects.map((p) => [p.id, p])), [props.projects]);
  const favProjects = favs.map((id) => byId.get(id)).filter((p): p is Project => !!p);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (q) return props.projects.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 30);
    return props.projects.filter((p) => !favs.includes(p.id)).slice(0, 15);
  }, [props.projects, filter, favs]);

  const row = (p: Project, isFav: boolean) => (
    <div className="proj-row" key={p.id}>
      <button
        className={`proj${p.id === props.activeProjectId && (props.viewKind === 'project' || props.viewKind === 'parent') ? ' active' : ''}`}
        onClick={() => props.onSelectProject(p.id)}
        title={p.name}
      >
        <span className="dot" style={{ background: PALETTE[p.id % PALETTE.length] }}>
          {p.name[0]?.toUpperCase()}
        </span>
        <span className="proj-name">{p.name}</span>
      </button>
      <button className={`star${isFav ? ' faved' : ''}`} title={isFav ? 'Убрать из избранного' : 'В избранное'} onClick={() => toggleFav(p.id)}>
        {isFav ? '★' : '☆'}
      </button>
    </div>
  );

  return (
    <div className="sidebar">
      {props.hasMe && (
        <button className={`menu-item${props.viewKind === 'dashboard' ? ' active' : ''}`} onClick={props.onSelectDashboard}>
          <DashboardGlyph /> Дашборд
        </button>
      )}
      {props.hasMe && (
        <button className={`menu-item${props.viewKind === 'mine' ? ' active' : ''}`} onClick={props.onSelectMine}>
          <UserGlyph /> Для вас
        </button>
      )}
      <button className={`menu-item${props.viewKind === 'project' || props.viewKind === 'parent' ? ' active' : ''}`} disabled>
        <BoardGlyph /> Доски проектов
      </button>

      {props.recentIssues.length > 0 && (
        <>
          <h3 onClick={() => setShowRecent(!showRecent)} style={{ cursor: 'pointer' }}>
            {showRecent ? '▾' : '▸'} Недавние
          </h3>
          {showRecent &&
            props.recentIssues.map((r) => (
              <button key={r.id} className="recent-issue" onClick={() => props.onOpenIssue(r.id)} title={r.subject || `#${r.id}`}>
                <span className="recent-id">#{r.id}</span>
                {r.subject && <span className="recent-subj">{r.subject}</span>}
              </button>
            ))}
        </>
      )}

      {favProjects.length > 0 && (
        <>
          <h3>★ Избранные проекты</h3>
          {favProjects.map((p) => row(p, true))}
        </>
      )}

      <h3>Проекты {!props.projectsReady && <span className="sync">синхронизация…</span>}</h3>
      <input
        className="proj-filter"
        placeholder={`Найти проект (${props.projects.length})…`}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      {shown.map((p) => row(p, favs.includes(p.id)))}
      {filter && shown.length === 0 && <div className="sidebar-empty">Не найдено</div>}
    </div>
  );
}
