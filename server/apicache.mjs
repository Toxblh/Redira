// Серверный кэш для «тяжёлых, но редко меняющихся» GET-запросов к Redmine.
//
// Stale-while-revalidate:
//   • отдаём из кэша до недели (MAX);
//   • если записи больше суток (FRESH) — параллельно обновляем в фоне, ответ не ждёт;
//   • кэш общий для всех клиентов, ключ — полный URL с query (пагинация кэшируется постранично).

export function createApiCache(redmineBase, apiKey) {
  const cache = new Map(); // url -> { at, status, contentType, buf }
  const inflight = new Map(); // url -> Promise (дедуп фоновых обновлений)
  const FRESH = 24 * 3600 * 1000;
  const MAX = 7 * 24 * 3600 * 1000;
  const keyHeader = apiKey ? { 'X-Redmine-API-Key': apiKey } : {};

  // Справочники, которые меняются редко — их и держим долго
  const ALLOW = [
    /^\/projects\.json(?:\?|$)/,
    /^\/trackers\.json(?:\?|$)/,
    /^\/issue_statuses\.json(?:\?|$)/,
    /^\/enumerations\/issue_priorities\.json(?:\?|$)/,
    /^\/enumerations\/time_entry_activities\.json(?:\?|$)/,
    /^\/custom_fields\.json(?:\?|$)/,
  ];

  const cacheable = (method, url) => method === 'GET' && ALLOW.some((re) => re.test(url));

  async function fetchUpstream(url) {
    const res = await fetch(redmineBase + url, { headers: keyHeader });
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, contentType: res.headers.get('content-type') || 'application/json', buf };
  }

  function refresh(url) {
    if (inflight.has(url)) return inflight.get(url);
    const task = fetchUpstream(url)
      .then((r) => {
        if (r.status === 200) cache.set(url, { at: Date.now(), ...r });
        return r;
      })
      .finally(() => inflight.delete(url));
    inflight.set(url, task);
    return task;
  }

  async function get(url) {
    const hit = cache.get(url);
    const age = hit ? Date.now() - hit.at : Infinity;
    if (hit && age < MAX) {
      if (age > FRESH) refresh(url).catch(() => {}); // освежаем в фоне, ответ не ждёт
      return hit;
    }
    return refresh(url); // нет кэша или протух — тянем и ждём
  }

  return { cacheable, get };
}
