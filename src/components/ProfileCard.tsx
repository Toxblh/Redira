import { fetchPerson, REDMINE_URL } from '../api';
import { useSWR } from '../swr';
import { Avatar } from './Avatar';

/** Содержимое карточки профиля (без позиционирования) — используется и в UserLink, и в @упоминаниях */
export function ProfileCard({ user }: { user: { id: number; name: string } }) {
  // Сутки — как у серверного справочника; кэш обычно уже прогрет из /api/_directory
  const { data: p, error } = useSWR(`person:${user.id}`, () => fetchPerson(user.id), { maxAgeMs: 24 * 60 * 60 * 1000 });
  return (
    <>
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
    </>
  );
}
