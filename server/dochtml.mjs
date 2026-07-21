import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

// Форматы, которые LibreOffice умеет разложить в HTML (Writer/Calc/Impress/Draw).
// PDF и картинки сюда не входят — их браузер показывает сам.
const LIBRE_HTML_EXTS = new Set([
  'doc', 'docx', 'dot', 'dotx', 'rtf', 'odt', 'ott', 'fodt',
  'xls', 'xlsx', 'xlsm', 'ods', 'ots', 'fods',
  'ppt', 'pptx', 'pps', 'ppsx', 'odp', 'otp', 'fodp',
  'odg', 'fodg',
]);
const MAX_SOURCE_BYTES = 100 * 1024 * 1024;
const IMAGE_MIME = { png: 'image/png', gif: 'image/gif', jpg: 'image/jpeg', jpeg: 'image/jpeg', bmp: 'image/bmp', svg: 'image/svg+xml' };
// Бампаем при любом изменении конвертации/стиля листа — старые .html в кэше перестают подходить
const CACHE_VERSION = 'v3';

function extension(filename = '') {
  return path.extname(filename).slice(1).toLowerCase();
}

export function isDocHtmlExt(ext) {
  return LIBRE_HTML_EXTS.has(ext);
}

/** LibreOffice может отдать HTML не в UTF-8 — определяем кодировку по meta и декодируем корректно. */
function decodeHtml(buf) {
  const head = buf.subarray(0, 4096).toString('latin1');
  const declared = head.match(/charset\s*=\s*["']?\s*([\w-]+)/i)?.[1]?.toLowerCase();
  if (declared && declared !== 'utf-8' && declared !== 'utf8') {
    try {
      return new TextDecoder(declared).decode(buf);
    } catch {
      /* неизвестная кодировка — падаем на utf-8 */
    }
  }
  return buf.toString('utf8');
}

/** Картинки LibreOffice кладёт отдельными файлами рядом — вшиваем их в HTML data-URI, чтобы отдать одним куском. */
async function inlineImages(html, dir) {
  const names = new Set(await fs.readdir(dir));
  const replaced = await Promise.all(
    [...html.matchAll(/(?:src|background)\s*=\s*"([^"]+)"/gi)].map(async (match) => {
      const ref = decodeURIComponent(match[1].split(/[?#]/)[0]);
      const base = path.basename(ref);
      if (!names.has(base)) return null;
      const mime = IMAGE_MIME[extension(base)];
      if (!mime) return null;
      try {
        const data = await fs.readFile(path.join(dir, base));
        return { from: match[1], to: `data:${mime};base64,${data.toString('base64')}` };
      } catch {
        return null;
      }
    }),
  );
  let out = html;
  for (const item of replaced) {
    if (item) out = out.split(`"${item.from}"`).join(`"${item.to}"`);
  }
  return out;
}

/**
 * «Бумага» для превью: серый фон + белый лист как в старом JS-вьюере. LibreOffice отдаёт
 * непрерывный поток без страниц, поэтому имитируем лист шириной A4. Портретный текст переносится
 * по ширине листа (body > * ограничены 210mm), а широкие таблицы/альбомная ориентация растягивают
 * сам лист — тогда iframe скроллится по горизонтали. `!important` перебивает стили LibreOffice.
 */
const PAGE_STYLE = `/* redira-page */
html{background:#ebecf0!important;}
body{
  box-sizing:border-box!important;
  width:210mm!important;
  max-width:100%!important;
  min-height:calc(100vh - 48px)!important;
  margin:24px auto!important;
  padding:18mm 18mm!important;
  background:#fff!important;
  color:#172b4d!important;
  box-shadow:0 2px 14px rgba(9,30,66,.25)!important;
  border-radius:2px!important;
  overflow-wrap:break-word;
}
img{max-width:100%!important;height:auto!important;}
table{border-collapse:collapse;}
/* Широкие таблицы (альбомные листы Calc, большие таблицы Writer) скроллятся внутри листа,
   сохраняя естественную ширину, а не растягивают его и не сжимаются по буквам.
   break-word (в отличие от anywhere) не занижает min-content ячеек, поэтому таблица не «складывается». */
body>table{display:block;width:max-content;max-width:100%;overflow:auto;}
`;

/** Убираем meta-кодировку LibreOffice, ставим utf-8 и добавляем стиль «листа» последним, чтобы он победил. */
export function styleAsPage(html) {
  const extras = `<meta charset="utf-8">\n<style>${PAGE_STYLE}</style>`;
  const stripped = html
    .replace(/<meta[^>]+charset[^>]*>/gi, '')
    .replace(/<meta[^>]+content=["'][^"']*charset=[^"']*["'][^>]*>/gi, '');
  if (/<\/head>/i.test(stripped)) return stripped.replace(/<\/head>/i, `${extras}\n</head>`);
  if (/<head[^>]*>/i.test(stripped)) return stripped.replace(/<head[^>]*>/i, (head) => `${head}\n${extras}`);
  if (/<html[^>]*>/i.test(stripped)) return stripped.replace(/<html[^>]*>/i, (html2) => `${html2}<head>${extras}</head>`);
  return `<head>${extras}</head>${stripped}`;
}

export function createDocHtmlResolver(redmineBase, apiKey, options = {}) {
  const cacheDir = options.cacheDir || process.env.DOCHTML_CACHE_DIR || path.join(process.cwd(), '.cache', 'dochtml');
  const libreCandidates = (options.libreCandidates || [process.env.LIBREOFFICE_BIN, 'soffice', 'libreoffice']).filter(Boolean);
  const inflight = new Map();
  const baseOrigin = new URL(redmineBase).origin;
  let libreAvailable = true; // узнав про отсутствие LibreOffice, больше не ждём его и сразу отвечаем 501
  let conversionTail = Promise.resolve();

  const queueLocalConversion = (task) => {
    const result = conversionTail.then(task, task);
    conversionTail = result.catch(() => undefined);
    return result;
  };

  const headersFor = (url) =>
    apiKey && new URL(url, redmineBase).origin === baseOrigin ? { 'X-Redmine-API-Key': apiKey } : {};

  async function fetchWithAuth(url, maxRedirects = 6) {
    let current = new URL(url, redmineBase).href;
    for (let i = 0; i < maxRedirects; i += 1) {
      const response = await fetch(current, { headers: headersFor(current), redirect: 'manual' });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) return response;
        current = new URL(location, current).href;
        continue;
      }
      return response;
    }
    throw new Error('Too many redirects while fetching an attachment');
  }

  async function getAttachment(id) {
    const response = await fetchWithAuth(`${redmineBase}/attachments/${id}.json`);
    if (!response.ok) return null;
    return (await response.json()).attachment || null;
  }

  async function download(attachment) {
    const response = await fetchWithAuth(attachment.content_url);
    if (!response.ok) throw new Error(`Attachment download failed with HTTP ${response.status}`);
    const declaredSize = Number(response.headers.get('content-length')) || attachment.filesize || 0;
    if (declaredSize > MAX_SOURCE_BYTES) throw new Error('Attachment is too large for HTML preview');
    const body = Buffer.from(await response.arrayBuffer());
    if (body.length > MAX_SOURCE_BYTES) throw new Error('Attachment is too large for HTML preview');
    return body;
  }

  function cachePath(digest) {
    // Версия в имени: при изменении пайплайна/стиля листа старый кэш инвалидируется автоматически
    return path.join(cacheDir, `${digest}.${CACHE_VERSION}.html`);
  }

  async function readCache(digest) {
    if (!digest) return null;
    try {
      return await fs.readFile(cachePath(digest), 'utf8');
    } catch (error) {
      if (error?.code !== 'ENOENT') console.error('[dochtml] cache read error:', error.message);
      return null;
    }
  }

  async function writeCache(digest, html) {
    if (!digest) return;
    await fs.mkdir(cacheDir, { recursive: true });
    const temp = `${cachePath(digest)}.${process.pid}-${Date.now()}`;
    await fs.writeFile(temp, html);
    await fs.rename(temp, cachePath(digest));
  }

  /** Запуск LibreOffice. Бросает ошибку с code='ENOENT', если бинаря нет — тогда включаем фолбэк на клиенте. */
  async function convert(bytes, ext) {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'redira-dochtml-'));
    try {
      const input = path.join(tempDir, `source.${ext}`);
      await fs.writeFile(input, bytes);
      let ran = false;
      for (const executable of libreCandidates) {
        try {
          await execFileAsync(executable, ['--headless', '--convert-to', 'html', '--outdir', tempDir, input], {
            timeout: 90_000,
            maxBuffer: 8 * 1024 * 1024,
          });
          ran = true;
          break;
        } catch (error) {
          if (error?.code === 'ENOENT') continue; // пробуем следующий бинарь
          throw error;
        }
      }
      if (!ran) {
        const error = new Error('LibreOffice is unavailable');
        error.code = 'ENOENT';
        throw error;
      }
      const htmlName = (await fs.readdir(tempDir)).find((name) => name.toLowerCase().endsWith('.html'));
      if (!htmlName) throw new Error('LibreOffice did not produce HTML');
      const raw = await fs.readFile(path.join(tempDir, htmlName));
      return styleAsPage(await inlineImages(decodeHtml(raw), tempDir));
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  }

  /** Итог: { status, html?, error? }. status 200 — есть HTML; 501 — нет LibreOffice; 415 — формат не тот; 502 — сбой. */
  async function generate(id) {
    const attachment = await getAttachment(id);
    if (!attachment) return { status: 404, error: 'not-found' };
    if (!isDocHtmlExt(extension(attachment.filename))) return { status: 415, error: 'unsupported-format' };
    if (!libreAvailable) return { status: 501, error: 'libreoffice-unavailable' };

    const cached = await readCache(attachment.digest);
    if (cached) return { status: 200, html: cached };

    const bytes = await download(attachment);
    const digest = attachment.digest || crypto.createHash('sha1').update(bytes).digest('hex');
    const cachedByBytes = attachment.digest ? null : await readCache(digest);
    if (cachedByBytes) return { status: 200, html: cachedByBytes };

    try {
      const html = await queueLocalConversion(() => convert(bytes, extension(attachment.filename)));
      await writeCache(digest, html);
      return { status: 200, html };
    } catch (error) {
      if (error?.code === 'ENOENT') {
        libreAvailable = false;
        console.warn('[dochtml] LibreOffice not found — clients will fall back to in-browser rendering');
        return { status: 501, error: 'libreoffice-unavailable' };
      }
      console.error(`[dochtml] attachment ${id}:`, error.message);
      return { status: 502, error: 'conversion-failed' };
    }
  }

  return async function handle(req, res) {
    const match = new URL(req.url, 'http://localhost').pathname.match(/\/(\d+)$/);
    if (!match) {
      res.statusCode = 400;
      return res.end();
    }
    const id = match[1];
    try {
      if (!inflight.has(id)) {
        const request = generate(id).finally(() => inflight.delete(id));
        inflight.set(id, request);
      }
      const result = await inflight.get(id);
      if (result.status === 200) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        // Контент вложения по id неизменен — кэшируем надолго
        res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
        return res.end(result.html);
      }
      res.statusCode = result.status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      // «Нет LibreOffice» может измениться (доустановят) — не кэшируем в браузере
      res.setHeader('Cache-Control', 'no-store');
      return res.end(JSON.stringify({ error: result.error }));
    } catch (error) {
      console.error(`[dochtml] attachment ${id}:`, error.message);
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      return res.end(JSON.stringify({ error: 'conversion-failed' }));
    }
  };
}
