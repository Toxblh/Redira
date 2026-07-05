import { useEffect, useRef, useState } from 'react';
import { fetchPerson, REDMINE_URL } from '../api';
import { useSWR } from '../swr';
import type { Named } from '../types';
import { Avatar } from './Avatar';

/** Имя + аватар; по клику — карточка профиля (email, должность, отдел) */
export function UserLink({ user, avatarSize = 24, nameless = false }: { user: Named; avatarSize?: number; nameless?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const { data: p, error } = useSWR(
    open ? `person:${user.id}` : null,
    () => fetchPerson(user.id),
    { maxAgeMs: 30 * 60 * 1000 },
  );

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  // Корректируем позицию попапа чтобы не выходил за границы экрана
  useEffect(() => {
    if (!open || !popRef.current) return;
    const pop = popRef.current;
    const rect = pop.getBoundingClientRect();
    if (rect.right > window.innerWidth) {
      pop.style.left = 'auto';
      pop.style.right = '0';
    }
    if (rect.bottom > window.innerHeight) {
      pop.style.top = 'auto';
      pop.style.bottom = 'calc(100% + 6px)';
    }
  }, [open]);

  return (
    <span className="user-link" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button className="user-chip" onClick={() => setOpen(!open)} title={user.name}>
        <Avatar name={user.name} userId={user.id} size={avatarSize} />
        {!nameless && <span className="user-name">{user.name}</span>}
      </button>
      {open && (
        <div className="profile-pop" ref={popRef}>
          <div className="profile-head">
            <Avatar name={user.name} userId={user.id} size={56} />
            <div className="profile-title">
              {p ? `${p.lastname} ${p.firstname}${p.middlename ? ' ' + p.middlename : ''}` : user.name}
            </div>
          </div>
          <div className="profile-body">
            {p?.job_title && <div className="profile-row"><b>{p.job_title}</b></div>}
            {p?.department && <div className="profile-row">{p.department.name}</div>}
            {p?.email && (
              <div className="profile-row">
                ✉ <a href={`mailto:${p.email}`}>{p.email}</a>
              </div>
            )}
            {p?.login && <div className="profile-row muted">@{p.login}</div>}
            {error && <div className="profile-row muted">Профиль недоступен ({error})</div>}
            <a className="profile-open" href={`${REDMINE_URL}/users/${user.id}`} target="_blank" rel="noreferrer">
              Открыть профиль в Redmine ↗
            </a>
          </div>
        </div>
      )}
    </span>
  );
}
