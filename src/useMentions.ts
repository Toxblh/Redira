import { useMemo } from 'react';
import { fetchAllEmployees, fetchProjectUsers, fetchUserDirectory } from './api';
import { useSWR } from './swr';
import type { Issue, Named, User } from './types';
import type { MentionUser } from './components/TextileContent';

const DAY = 24 * 3600 * 1000;

function asLookupUser(user: Named): User {
  const parts = user.name.trim().split(/\s+/);
  return { id: user.id, login: user.login, lastname: parts[0] ?? '', firstname: parts.slice(1).join(' ') };
}

export interface Mentions {
  // Карта для резолва @упоминаний в тексте (ключи: login, склеенное имя в обоих порядках)
  mentionMap: Map<string, MentionUser>;
  // Кандидаты для автодополнения (@) — только те, у кого есть логин
  mentionCandidates: MentionUser[];
}

// Единая точка сбора данных для @упоминаний: логины/почта участников проекта,
// весь справочник сотрудников и известные по задаче люди. Кэш общий (useSWR по ключам),
// поэтому хук можно звать и для описания задачи, и для ленты активности без дублей запросов.
export function useMentions(issue: Issue | null, me: User | null): Mentions {
  const projectId = issue?.project.id ?? null;
  const usersSWR = useSWR(projectId ? `activity:users:${projectId}` : null, () => fetchProjectUsers(projectId as number), { maxAgeMs: DAY });

  const knownUsers = useMemo(() => {
    const map = new Map<number, User>();
    for (const user of usersSWR.data ?? []) map.set(user.id, user);
    const journalUsers = (issue?.journals ?? []).map((journal) => journal.user).filter((user): user is Named => !!user);
    for (const user of [issue?.author, issue?.assigned_to, me, ...journalUsers]) {
      if (user && !map.has(user.id)) map.set(user.id, 'firstname' in user ? (user as User) : asLookupUser(user));
    }
    return [...map.values()];
  }, [issue?.journals, issue?.author, issue?.assigned_to, me, usersSWR.data]);

  const memberIds = useMemo(() => (usersSWR.data ?? []).map((user) => user.id), [usersSWR.data]);
  const directorySWR = useSWR(
    projectId && memberIds.length ? `user-directory:${projectId}` : null,
    () => fetchUserDirectory(memberIds),
    { maxAgeMs: DAY },
  );

  const mentionUsers = useMemo<MentionUser[]>(() => {
    const byId = new Map<number, MentionUser>();
    for (const user of directorySWR.data ?? []) byId.set(user.id, { id: user.id, name: user.name, login: user.login, email: user.email, first: user.first, last: user.last });
    for (const user of knownUsers) {
      if (byId.has(user.id)) continue;
      byId.set(user.id, { id: user.id, name: `${user.lastname} ${user.firstname}`.trim() || user.login || `#${user.id}`, login: user.login, first: user.firstname, last: user.lastname });
    }
    return [...byId.values()];
  }, [directorySWR.data, knownUsers]);

  const allEmployeesSWR = useSWR(issue ? 'employees:all' : null, fetchAllEmployees, { maxAgeMs: DAY });

  const mentionMap = useMemo(() => {
    const map = new Map<string, MentionUser>();
    const add = (key: string | undefined, user: MentionUser) => { if (key) map.set(key.toLowerCase(), user); };
    const addUser = (user: MentionUser) => {
      add(user.login, user);
      add(user.name.replace(/\s+/g, ''), user);
      if (user.first && user.last) {
        add(`${user.last}${user.first}`.replace(/\s+/g, ''), user);
        add(`${user.first}${user.last}`.replace(/\s+/g, ''), user);
      }
    };
    for (const user of allEmployeesSWR.data ?? []) addUser(user);
    for (const user of mentionUsers) addUser(user);
    return map;
  }, [allEmployeesSWR.data, mentionUsers]);

  const mentionCandidates = useMemo(() => {
    const withLogin = mentionUsers.filter((user) => user.login);
    return withLogin.length ? withLogin : mentionUsers;
  }, [mentionUsers]);

  return { mentionMap, mentionCandidates };
}
