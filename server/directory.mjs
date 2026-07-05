// Справочник сотрудников для @упоминаний и карточек профиля.
//
//   GET /api/_directory?ids=1,2,3  -> данные по конкретным людям (участники проекта)
//   GET /api/_directory?all=1      -> весь справочник сотрудников (для резолва любых @упоминаний)
//
// Каждый человек тянется из Redmine один раз и кэшируется в памяти на сутки — общий кэш для всех
// клиентов, так карточка профиля и резолв @упоминаний не дёргают Redmine повторно.

export function createDirectoryResolver(redmineBase, apiKey) {
  const cache = new Map(); // id -> { at, person | null }
  const TTL_OK = 24 * 3600 * 1000;
  const TTL_MISS = 5 * 60 * 1000; // отрицательный ответ держим недолго, чтобы можно было повторить
  const keyHeader = apiKey ? { 'X-Redmine-API-Key': apiKey } : {};
  // HTML-страницы People отдаются только по Basic-авторизации, API-ключ в заголовке они не принимают
  const basicHeader = apiKey ? { Authorization: 'Basic ' + Buffer.from(`${apiKey}:x`).toString('base64') } : {};
  let allCache = null; // { at, list }

  async function loadPerson(id) {
    // People-плагин отдаёт login/email/должность/отдел
    try {
      const r = await fetch(`${redmineBase}/people/${id}.json`, { headers: keyHeader });
      if (r.ok) {
        const { person } = await r.json();
        if (person) return person;
      }
    } catch { /* пробуем штатный /users */ }
    try {
      const r = await fetch(`${redmineBase}/users/${id}.json`, { headers: keyHeader });
      if (r.ok) {
        const { user } = await r.json();
        if (user) return { id: user.id, login: user.login, email: user.mail, firstname: user.firstname, lastname: user.lastname };
      }
    } catch { /* нет доступа — вернём null */ }
    return null;
  }

  async function get(id) {
    const hit = cache.get(id);
    const ttl = hit?.person ? TTL_OK : TTL_MISS;
    if (hit && Date.now() - hit.at < ttl) return hit.person;
    const person = await loadPerson(id);
    cache.set(id, { at: Date.now(), person });
    return person;
  }

  async function getMany(ids) {
    const out = [];
    const concurrency = 10;
    for (let i = 0; i < ids.length; i += concurrency) {
      const part = await Promise.all(ids.slice(i, i + concurrency).map((id) => get(id).catch(() => null)));
      for (const person of part) if (person) out.push(person);
    }
    return out;
  }

  // Быстрый путь: /users.json одним списком (доступно только админскому ключу)
  async function usersJson() {
    const out = [];
    try {
      for (let offset = 0; offset < 10000; offset += 100) {
        const r = await fetch(`${redmineBase}/users.json?status=1&limit=100&offset=${offset}`, { headers: keyHeader });
        if (!r.ok) return [];
        const data = await r.json();
        const users = data.users || [];
        for (const u of users) out.push({ id: u.id, login: u.login, email: u.mail, firstname: u.firstname, lastname: u.lastname });
        if (offset + users.length >= (data.total_count || 0)) break;
      }
    } catch {
      return [];
    }
    return out;
  }

  // Запасной путь: собираем id всех сотрудников со страниц People-плагина
  async function scrapePeopleIds() {
    const ids = new Set();
    for (let page = 1; page <= 100; page++) {
      let html;
      try {
        const r = await fetch(`${redmineBase}/people?page=${page}`, { headers: basicHeader, redirect: 'follow' });
        if (!r.ok) break;
        html = await r.text();
      } catch {
        break;
      }
      const before = ids.size;
      for (const m of html.matchAll(/\/people\/(\d+)(?:["/?]|$)/g)) ids.add(Number(m[1]));
      if (ids.size === before) break; // новых id нет — дальше страниц нет
    }
    return [...ids];
  }

  async function getAll() {
    if (allCache && Date.now() - allCache.at < TTL_OK) return allCache.list;
    let list = await usersJson();
    if (!list.length) list = await getMany(await scrapePeopleIds());
    allCache = { at: Date.now(), list };
    return list;
  }

  return async function handle(req, res) {
    try {
      const parsed = new URL(req.url, 'http://x');
      const people = parsed.searchParams.get('all')
        ? await getAll()
        : await getMany([...new Set((parsed.searchParams.get('ids') || '').split(',').map(Number).filter(Boolean))]);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.end(JSON.stringify(people));
    } catch (e) {
      console.error('[directory] error:', e.message);
      res.statusCode = 500;
      res.end('[]');
    }
  };
}
