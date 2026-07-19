const MAX_REDIRECTS = 4;

function authHeaders(apiKey, range) {
  const headers = {};
  if (apiKey) headers['X-Redmine-API-Key'] = apiKey;
  if (range) headers.Range = range;
  return headers;
}

async function fetchWithAuth(url, apiKey, range, redirects = 0) {
  const response = await fetch(url, {
    headers: authHeaders(apiKey, range),
    redirect: 'manual',
  });
  if (response.status >= 300 && response.status < 400) {
    if (redirects >= MAX_REDIRECTS) throw new Error('Too many attachment redirects');
    const location = response.headers.get('location');
    if (!location) return response;
    return fetchWithAuth(new URL(location, url).href, apiKey, range, redirects + 1);
  }
  return response;
}

function inlineDisposition(filename) {
  const safeAscii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `inline; filename="${safeAscii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/**
 * Отдаёт вложение с Content-Disposition: inline. Обычный download URL Redmine
 * принудительно скачивает PDF даже внутри iframe (особенно через Vite proxy).
 */
export function createInlineAttachmentResolver(redmineBase, apiKey) {
  return async function handle(req, res) {
    const parsed = new URL(req.url, 'http://localhost');
    const id = Number(parsed.pathname.match(/\/(\d+)$/)?.[1]);
    if (!Number.isInteger(id) || id <= 0) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ error: 'Invalid attachment id' }));
    }

    try {
      const metaResponse = await fetchWithAuth(`${redmineBase}/attachments/${id}.json`, apiKey);
      if (!metaResponse.ok) {
        res.statusCode = metaResponse.status;
        return res.end();
      }
      const attachment = (await metaResponse.json()).attachment;
      if (!attachment?.content_url) {
        res.statusCode = 404;
        return res.end();
      }

      const upstream = await fetchWithAuth(attachment.content_url, apiKey, req.headers.range);
      res.statusCode = upstream.status;
      for (const header of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control', 'etag', 'last-modified']) {
        const value = upstream.headers.get(header);
        if (value) res.setHeader(header, value);
      }
      res.setHeader('Content-Disposition', inlineDisposition(attachment.filename || `attachment-${id}`));
      res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch (error) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: `Attachment unavailable: ${error.message}` }));
    }
  };
}
