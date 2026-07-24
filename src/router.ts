import { useEffect, useState } from 'react';

/**
 * Единый хеш-роутер: любое состояние навигации живёт в URL, поэтому на любой раздел,
 * вики-страницу, файл, релиз, фильтр или задачу можно дать ссылку.
 *
 * Грамматика хеша:
 *   #/dashboard
 *   #/my
 *   #/parent/:parentId
 *   #/projects/:projectId/:section[/:sub]
 *   …любой из них + ?issue=:id[&note=:id] — карточка задачи поверх текущего вида
 *   #/issues/:id[/note-:id] — легаси-ссылки (чипы задач, упоминания, старые деплойлинки)
 */

export type Section = 'board' | 'filters' | 'timeline' | 'releases' | 'docs' | 'files' | 'activity' | 'news';

export const SECTIONS: Section[] = ['board', 'filters', 'timeline', 'releases', 'docs', 'files', 'activity', 'news'];

export type Route =
  | { kind: 'dashboard' }
  | { kind: 'mine' }
  | { kind: 'parent'; parentId: number }
  | { kind: 'project'; projectId: number; section: Section; sub: string | null };

export interface RouterState {
  route: Route;
  issueId: number | null;
  noteId: number | null;
}

const DEFAULT: RouterState = { route: { kind: 'mine' }, issueId: null, noteId: null };

export function parseHash(hash: string): RouterState {
  const raw = hash.replace(/^#/, '');
  const [path, queryString] = raw.split('?');
  const params = new URLSearchParams(queryString ?? '');
  const issueId = params.get('issue') ? Number(params.get('issue')) : null;
  let noteId = params.get('note') ? Number(params.get('note')) : null;

  const segments = path.split('/').filter(Boolean).map(decodeURIComponent);

  // Легаси: #/issues/123 и #/issues/123/note-5 — открываем задачу поверх «Для вас»
  if (segments[0] === 'issues' && /^\d+$/.test(segments[1] ?? '')) {
    const note = segments[2]?.match(/^note-(\d+)$/);
    if (note) noteId = Number(note[1]);
    return { route: { kind: 'mine' }, issueId: Number(segments[1]), noteId };
  }

  if (segments[0] === 'parent' && /^\d+$/.test(segments[1] ?? '')) {
    return { route: { kind: 'parent', parentId: Number(segments[1]) }, issueId, noteId };
  }

  if (segments[0] === 'projects' && /^\d+$/.test(segments[1] ?? '')) {
    const section = (SECTIONS as string[]).includes(segments[2]) ? (segments[2] as Section) : 'board';
    const sub = segments.slice(3).join('/') || null;
    return { route: { kind: 'project', projectId: Number(segments[1]), section, sub }, issueId, noteId };
  }

  if (segments[0] === 'dashboard') return { route: { kind: 'dashboard' }, issueId, noteId };

  if (segments[0] === 'my') return { route: { kind: 'mine' }, issueId, noteId };

  return { ...DEFAULT, issueId, noteId };
}

export function buildHash(state: RouterState): string {
  const { route } = state;
  let path: string;
  if (route.kind === 'dashboard') path = '/dashboard';
  else if (route.kind === 'mine') path = '/my';
  else if (route.kind === 'parent') path = `/parent/${route.parentId}`;
  else {
    path = `/projects/${route.projectId}/${route.section}`;
    if (route.sub) path += `/${route.sub.split('/').map(encodeURIComponent).join('/')}`;
  }
  const params = new URLSearchParams();
  if (state.issueId) params.set('issue', String(state.issueId));
  if (state.noteId) params.set('note', String(state.noteId));
  const query = params.toString();
  return `#${path}${query ? `?${query}` : ''}`;
}

export function useRouter() {
  const [state, setState] = useState<RouterState>(() => parseHash(window.location.hash));

  useEffect(() => {
    const sync = () => setState(parseHash(window.location.hash));
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);

  const push = (next: RouterState) => {
    const hash = buildHash(next);
    if (hash === window.location.hash) return;
    window.location.hash = hash; // добавляет запись в историю, стрельнёт hashchange → sync
  };

  // Замена без новой записи истории (закрытие карточки, чистка note) — событие не летит, обновляем сами
  const replace = (next: RouterState) => {
    history.replaceState(null, '', buildHash(next));
    setState(next);
  };

  return { state, push, replace };
}
