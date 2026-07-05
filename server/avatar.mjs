// Резолвер аватарок redmine_people.
//
// Схема:
//  1. Scrape /people/:userId — ищем <a href="/attachments/:id"> в блоке class="avatar"
//     Это attachment_id аватарки конкретного пользователя, а не залогиненного.
//  2. GET /attachments/:id.json  (X-Redmine-API-Key) → content_url
//  3. GET content_url            (X-Redmine-API-Key) → байты картинки → клиент
//
// /people/avatar?id=… требует session-cookie и не принимает API-ключ — не используем.

export function createAvatarResolver(redmineBase, apiKey) {
  const cache = new Map(); // userId -> { attachmentId, contentUrl } | null

  const keyHeader = apiKey ? { 'X-Redmine-API-Key': apiKey } : {};
  const basicHeader = apiKey
    ? { Authorization: 'Basic ' + Buffer.from(`${apiKey}:x`).toString('base64') }
    : {};

  async function resolve(userId) {
    if (cache.has(userId)) return cache.get(userId);

    let result = null;
    try {
      // 1. Страница профиля (people plugin)
      const pageRes = await fetch(`${redmineBase}/people/${userId}`, {
        headers: basicHeader,
        redirect: 'follow',
      });
      if (pageRes.ok) {
        const html = await pageRes.text();
        // Ищем блок class="avatar" и внутри него href="/attachments/:id"
        const avatarBlock = html.match(/class="avatar"[\s\S]{0,500}?href="\/attachments\/(\d+)"/);
        if (avatarBlock) {
          const attachmentId = avatarBlock[1];
          // 2. Получаем прямую ссылку через Attachment API
          const attRes = await fetch(`${redmineBase}/attachments/${attachmentId}.json`, {
            headers: keyHeader,
          });
          if (attRes.ok) {
            const { attachment } = await attRes.json();
            if (attachment?.content_url) {
              result = { attachmentId, contentUrl: attachment.content_url };
            }
          }
        }
      }
    } catch (e) {
      console.error('[avatar] resolve error:', e.message);
    }

    cache.set(userId, result);
    return result;
  }

  // Скачиваем файл с API-ключом, следуем редиректам вручную
  async function fetchImage(url) {
    let current = url;
    for (let i = 0; i < 6; i++) {
      const res = await fetch(current, { headers: keyHeader, redirect: 'manual' });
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

  return async function handle(req, res) {
    try {
      const parsed = new URL(req.url, 'http://x');
      const userId = parsed.pathname.match(/\/(\d+)$/)?.[1];
      if (!userId) { res.statusCode = 400; return res.end(); }

      const info = await resolve(userId);
      if (!info) {
        res.statusCode = 404;
        res.setHeader('Cache-Control', 'public, max-age=3600');
        return res.end();
      }

      const upstream = await fetchImage(info.contentUrl);
      if (!upstream.ok) {
        res.statusCode = upstream.status;
        return res.end();
      }

      const buf = await upstream.arrayBuffer();
      res.statusCode = 200;
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
      // Стабильный URL (без ?size=) + длинный кэш — грузим аватар один раз
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.end(Buffer.from(buf));
    } catch (e) {
      console.error('[avatar] handle error:', e.message);
      res.statusCode = 500;
      res.end();
    }
  };
}
