// Плагин redmine_people отдаёт аватарки по /people/avatar?id=<attachment_id>,
// а attachment_id по API не узнать. Резолвим его один раз из HTML профиля
// пользователя (Basic-auth с API-ключом) и кэшируем.
// Сам /people/avatar тоже делает 302 -> /attachments/download/...,
// поэтому стримим контент сами (не делаем 302 в браузер — он туда идёт без авторизации).
export function createAvatarResolver(redmineBase, apiKey) {
  const cache = new Map(); // userId -> avatarId | null
  const authHeader = apiKey
    ? { Authorization: 'Basic ' + Buffer.from(`${apiKey}:x`).toString('base64') }
    : {};

  async function resolve(userId) {
    if (cache.has(userId)) return cache.get(userId);
    let avatarId = null;
    try {
      const res = await fetch(`${redmineBase}/users/${userId}`, {
        headers: authHeader,
        redirect: 'follow',
      });
      if (res.ok) {
        const html = await res.text();
        const m = html.match(/people\/avatar\?id=(\d+)/);
        if (m) avatarId = m[1];
      }
    } catch {
      // сеть/авторизация — считаем, что аватарки нет
    }
    cache.set(userId, avatarId);
    return avatarId;
  }

  // Следуем редиректам вручную, сохраняя заголовок авторизации (нативный fetch
  // при redirect:'follow' не передаёт Authorization на cross-origin редиректах).
  async function fetchWithAuth(url, maxRedirects = 6) {
    let current = url;
    for (let i = 0; i < maxRedirects; i++) {
      const res = await fetch(current, { headers: authHeader, redirect: 'manual' });
      if (res.status === 301 || res.status === 302 || res.status === 307 || res.status === 308) {
        const loc = res.headers.get('location');
        if (!loc) return res;
        current = loc.startsWith('http') ? loc : new URL(loc, redmineBase).href;
      } else {
        return res;
      }
    }
    throw new Error('Too many redirects');
  }

  /** Node http handler: /api/_avatar/<userId>?size=N — стримит реальную аватарку или 404 */
  return async function handle(req, res) {
    try {
      const parsed = new URL(req.url, 'http://x');
      const userId = parsed.pathname.match(/\/(\d+)$/)?.[1];
      if (!userId) {
        res.statusCode = 400;
        return res.end();
      }

      const size = parsed.searchParams.get('size') || '100';
      const avatarId = await resolve(userId);

      if (!avatarId) {
        res.statusCode = 404;
        res.setHeader('Cache-Control', 'public, max-age=3600');
        return res.end();
      }

      const upstream = await fetchWithAuth(`${redmineBase}/people/avatar?id=${avatarId}&size=${size}`);

      if (!upstream.ok) {
        res.statusCode = upstream.status;
        return res.end();
      }

      const buf = await upstream.arrayBuffer();
      res.statusCode = 200;
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.end(Buffer.from(buf));
    } catch (e) {
      console.error('[avatar]', e.message);
      res.statusCode = 500;
      res.end();
    }
  };
}
