import type { Named } from '../types';
import { formatAbsoluteDate, formatRelativeTime } from '../activity-formatters';
import { Avatar } from './Avatar';
import { UserLink } from './UserLink';

export function ActivityAuthor({ user, size = 40 }: { user?: Named; size?: number }) {
  if (!user) {
    return <Avatar name="Неизвестный пользователь" size={size} />;
  }
  return <UserLink user={user} nameless avatarSize={size} />;
}

export function ActivityTime({ date }: { date: string }) {
  return <time dateTime={date} title={formatAbsoluteDate(date)}>{formatRelativeTime(date)}</time>;
}

export function authorName(user?: Named): string {
  return user?.name?.trim() || 'Неизвестный пользователь';
}
