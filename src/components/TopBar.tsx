import { useEffect, useRef, useState } from 'react';
import { searchIssues, type SearchResult } from '../api';
import type { User } from '../types';
import { SearchIcon } from './icons';
import { UserLink } from './UserLink';

export function TopBar({ me, onOpenIssue, onCreate }: { me: User | null; onOpenIssue: (id: number) => void; onCreate?: () => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [focused, setFocused] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    clearTimeout(timer.current);
    if (q.trim().length < 3) {
      setResults(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    let cancelled = false;
    timer.current = setTimeout(async () => {
      try {
        const found = await searchIssues(q.trim());
        if (!cancelled) setResults(found);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer.current);
    };
  }, [q]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setFocused(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const showDrop = focused && (searching || results !== null);

  return (
    <header className="topbar">
      <div className="topbar-logo">
        <span className="logo-mark">R</span> Redira
      </div>
      <div className="topbar-search" ref={boxRef}>
        <SearchIcon />
        <input
          placeholder="Поиск задач (минимум 3 символа)…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => setFocused(true)}
        />
        {showDrop && (
          <div className="search-drop">
            {searching && <div className="search-empty">Ищу…</div>}
            {!searching && results?.length === 0 && <div className="search-empty">Ничего не найдено</div>}
            {!searching &&
              results?.map((r) => (
                <button
                  key={`${r.type}-${r.id}`}
                  className="search-item"
                  onClick={() => {
                    setFocused(false);
                    onOpenIssue(r.id);
                  }}
                >
                  <span className="search-title">{r.title}</span>
                  <span className="search-date">{new Date(r.datetime).toLocaleDateString('ru-RU')}</span>
                </button>
              ))}
          </div>
        )}
      </div>
      {onCreate && <button className="topbar-create" onClick={onCreate}>+ Создать</button>}
      <div className="topbar-right">{me && <UserLink user={{ id: me.id, name: `${me.firstname} ${me.lastname}` }} nameless avatarSize={32} />}</div>
    </header>
  );
}
