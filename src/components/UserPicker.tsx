import { useEffect, useMemo, useRef, useState } from 'react';
import type { Named, User } from '../types';
import { Avatar } from './Avatar';

function userName(user: User): string {
  return `${user.lastname ?? ''} ${user.firstname ?? ''}`.trim() || user.login || `#${user.id}`;
}

interface Props {
  value?: Named;
  users: User[];
  loading?: boolean;
  disabled?: boolean;
  allowEmpty?: boolean;
  placeholder?: string;
  onOpen?: () => void;
  onSelect: (userId: number) => void;
}

export function UserPicker({ value, users, loading, disabled, allowEmpty, placeholder = 'Выбрать…', onOpen, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const visible = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('ru');
    if (!normalized) return users.slice(0, 80);
    return users.filter((user) =>
      `${userName(user)} ${user.login ?? ''}`.toLocaleLowerCase('ru').includes(normalized),
    ).slice(0, 80);
  }, [query, users]);

  return (
    <div className="user-picker" ref={rootRef}>
      <button
        type="button"
        className="user-picker-trigger"
        disabled={disabled}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) onOpen?.();
        }}
      >
        {value ? <><Avatar name={value.name} userId={value.id} size={22} /><span>{value.name}</span></> : <span className="empty">{placeholder}</span>}
        <span className="picker-arrow">▾</span>
      </button>
      {open && (
        <div className="user-picker-menu">
          <input autoFocus placeholder="Имя или логин…" value={query} onChange={(event) => setQuery(event.target.value)} />
          <div className="user-picker-list">
            {allowEmpty && (
              <button type="button" onClick={() => { onSelect(0); setOpen(false); }}>
                <span className="picker-empty-avatar">—</span><span>Не назначена</span>
              </button>
            )}
            {visible.map((user) => {
              const name = userName(user);
              return (
                <button type="button" key={user.id} onClick={() => { onSelect(user.id); setOpen(false); }}>
                  <Avatar name={name} userId={user.id} size={24} />
                  <span>{name}</span>
                  {user.login && <small>@{user.login}</small>}
                </button>
              );
            })}
            {loading && <div className="user-picker-empty">Загружаю участников…</div>}
            {!loading && visible.length === 0 && <div className="user-picker-empty">Никого не найдено</div>}
          </div>
        </div>
      )}
    </div>
  );
}
