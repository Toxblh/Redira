import { useEffect, useRef, useState } from 'react';
import type { Named } from '../types';
import { Avatar } from './Avatar';
import { ProfileCard } from './ProfileCard';

/** Имя + аватар; по клику — карточка профиля (email, должность, отдел) */
export function UserLink({ user, avatarSize = 24, nameless = false }: { user: Named; avatarSize?: number; nameless?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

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
          <ProfileCard user={user} />
        </div>
      )}
    </span>
  );
}
