import { useCallback, useEffect, useRef, useState } from 'react';

// Stale-while-revalidate: мгновенно отдаём кэш (память -> localStorage),
// параллельно тянем свежие данные и обновляем UI и кэш.

const mem = new Map<string, unknown>();
const PREFIX = 'redira:';

export function readCache<T>(key: string): T | undefined {
  if (mem.has(key)) return mem.get(key) as T;
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return undefined;
    const entry = JSON.parse(raw) as { t: number; v: T };
    mem.set(key, entry.v);
    return entry.v;
  } catch {
    return undefined;
  }
}

export function writeCache<T>(key: string, value: T): void {
  mem.set(key, value);
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ t: Date.now(), v: value }));
  } catch {
    // квота localStorage — живём на памяти
  }
}

export function cacheAge(key: string): number | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    return Date.now() - (JSON.parse(raw) as { t: number }).t;
  } catch {
    return null;
  }
}

interface SWR<T> {
  data: T | undefined;
  /** false пока показываем кэш, true когда данные с сервера */
  fresh: boolean;
  error: string;
  revalidate: () => Promise<void>;
  mutate: (fn: (cur: T | undefined) => T | undefined) => void;
}

export function useSWR<T>(key: string | null, fetcher: () => Promise<T>, opts?: { maxAgeMs?: number }): SWR<T> {
  const [data, setData] = useState<T | undefined>(() => (key ? readCache<T>(key) : undefined));
  const [fresh, setFresh] = useState(false);
  const [error, setError] = useState('');
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const keyRef = useRef(key);

  const revalidate = useCallback(async () => {
    const k = keyRef.current;
    if (k === null) return;
    try {
      const value = await fetcherRef.current();
      if (keyRef.current !== k) return; // ключ сменился, пока грузили
      if (value !== null && value !== undefined) writeCache(k, value); // null не кэшируем — иначе застрянем
      setData(value);
      setFresh(true);
      setError('');
    } catch (e) {
      if (keyRef.current === k) setError(String((e as Error).message ?? e));
    }
  }, []);

  useEffect(() => {
    keyRef.current = key;
    if (key === null) {
      setData(undefined);
      setFresh(false);
      return;
    }
    setData(readCache<T>(key));
    setFresh(false);
    setError('');
    const age = cacheAge(key);
    if (opts?.maxAgeMs && age !== null && age < opts.maxAgeMs) {
      setFresh(true); // кэш достаточно свежий, сеть не дёргаем
      return;
    }
    revalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, revalidate]);

  const mutate = useCallback((fn: (cur: T | undefined) => T | undefined) => {
    setData((cur) => {
      const next = fn(cur);
      if (keyRef.current !== null && next !== undefined) writeCache(keyRef.current, next);
      return next;
    });
  }, []);

  return { data, fresh, error, revalidate, mutate };
}

// Простые списки в localStorage (недавние задачи, избранные проекты)
export function readList<T>(key: string): T[] {
  return readCache<T[]>(key) ?? [];
}

export function pushRecent<T extends { id: number }>(key: string, item: T, max = 10): T[] {
  const list = [item, ...readList<T>(key).filter((x) => x.id !== item.id)].slice(0, max);
  writeCache(key, list);
  return list;
}
