import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAvatarResolver } from './avatar.mjs';
import { createThumbnailResolver } from './thumbnail.mjs';
import { createDirectoryResolver } from './directory.mjs';
import { createApiCache } from './apicache.mjs';
import { createInlineAttachmentResolver } from './inline-attachment.mjs';
import { createDocHtmlResolver } from './dochtml.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, '..', 'dist');

const REDMINE = (process.env.REDMINE_BASE_URL || '').replace(/\/+$/, '');
const API_KEY = process.env.REDMINE_API_KEY || '';
const PORT = Number(process.env.PORT || 8787);
const PASSWORD = process.env.REDIRA_PASSWORD || '';

if (!REDMINE) {
  console.error('REDMINE_BASE_URL is not set. Copy .env.example to .env and fill it in.');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');

// Опциональная защита паролем (Basic Auth), включается наличием REDIRA_PASSWORD
if (PASSWORD) {
  app.use((req, res, next) => {
    const header = req.headers.authorization || '';
    const [scheme, encoded] = header.split(' ');
    if (scheme === 'Basic' && encoded) {
      const [, pass] = Buffer.from(encoded, 'base64').toString().split(':');
      if (pass === PASSWORD) return next();
    }
    res.set('WWW-Authenticate', 'Basic realm="redira"');
    res.status(401).send('Auth required');
  });
}

// Аватарки: /api/_avatar/<userId> -> редирект на реальную картинку плагина people
app.use('/api/_avatar', createAvatarResolver(REDMINE, API_KEY));

// Миниатюры: сначала штатный endpoint Redmine, затем локальная конвертация.
app.use('/api/_thumbnail', createThumbnailResolver(REDMINE, API_KEY));

// Просмотр вложений в браузере (Redmine download URL отвечает attachment, а не inline)
app.use('/api/_inline', createInlineAttachmentResolver(REDMINE, API_KEY));

// HTML-превью документов через LibreOffice (кэш по digest файла); при отсутствии LibreOffice — 501, клиент падает на JS-рендер
app.use('/api/_dochtml', createDocHtmlResolver(REDMINE, API_KEY));

// Справочник сотрудников (People) с кэшем на сутки — для @упоминаний и карточек профиля
app.use('/api/_directory', createDirectoryResolver(REDMINE, API_KEY));

// Кэш редких справочников (projects, trackers, statuses…): неделя + фоновое обновление за сутки
const apiCache = createApiCache(REDMINE, API_KEY);

// Прокси в Redmine: ключ добавляется здесь и не попадает в браузер
app.use('/api', express.raw({ type: '*/*', limit: '10mb' }), async (req, res) => {
  try {
    if (apiCache.cacheable(req.method, req.url)) {
      const hit = await apiCache.get(req.url);
      res.status(hit.status);
      res.set('Content-Type', hit.contentType);
      return res.send(hit.buf);
    }

    const url = REDMINE + req.url;
    const headers = { 'Content-Type': req.headers['content-type'] || 'application/json' };
    if (API_KEY) headers['X-Redmine-API-Key'] = API_KEY;

    const init = { method: req.method, headers };
    if (!['GET', 'HEAD'].includes(req.method) && req.body?.length) init.body = req.body;

    const upstream = await fetch(url, init);
    res.status(upstream.status);
    res.set('Content-Type', upstream.headers.get('content-type') || 'application/json');
    res.send(Buffer.from(await upstream.arrayBuffer()));
  } catch (err) {
    res.status(502).json({ error: `Redmine unreachable: ${err.message}` });
  }
});

app.use(express.static(DIST));
app.get('*', (_req, res) => res.sendFile(path.join(DIST, 'index.html')));

// Только localhost — наружу ничего не торчит
app.listen(PORT, '127.0.0.1', () => {
  console.log(`redira: http://127.0.0.1:${PORT} -> ${REDMINE}${PASSWORD ? ' (password protected)' : ''}`);
});
