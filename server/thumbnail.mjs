import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const OFFICE_EXTS = new Set(['doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'odt', 'ods', 'odp', 'odg']);
const MAX_SOURCE_BYTES = 100 * 1024 * 1024;

function extension(filename = '') {
  return path.extname(filename).slice(1).toLowerCase();
}

function normalizeSize(value) {
  const requested = Number(value) || 300;
  return Math.min(800, Math.max(100, Math.ceil(requested / 50) * 50));
}

function safeContentType(value) {
  return value?.startsWith('image/') ? value.split(';')[0] : 'image/png';
}

async function runFirstAvailable(candidates, args) {
  for (const executable of candidates.filter(Boolean)) {
    try {
      return await execFileAsync(executable, args, { timeout: 60_000, maxBuffer: 1024 * 1024 });
    } catch (error) {
      if (error?.code === 'ENOENT') continue;
      throw error;
    }
  }
  const error = new Error(`Required executable is unavailable: ${candidates.filter(Boolean).join(' or ')}`);
  error.code = 'ENOENT';
  throw error;
}

async function renderPdf(pdfPath, outputPrefix, size) {
  await runFirstAvailable(
    [process.env.PDFTOPPM_BIN, 'pdftoppm'],
    ['-f', '1', '-l', '1', '-singlefile', '-scale-to', String(size), '-png', pdfPath, outputPrefix],
  );
  return fs.readFile(`${outputPrefix}.png`);
}

async function generateLocally(attachment, bytes, size) {
  const ext = extension(attachment.filename);
  if (ext !== 'pdf' && !OFFICE_EXTS.has(ext)) return null;

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'redira-thumbnail-'));
  try {
    const input = path.join(tempDir, `source.${ext}`);
    await fs.writeFile(input, bytes);
    let pdf = input;

    if (ext !== 'pdf') {
      await runFirstAvailable(
        [process.env.LIBREOFFICE_BIN, 'soffice', 'libreoffice'],
        ['--headless', '--convert-to', 'pdf', '--outdir', tempDir, input],
      );
      const converted = (await fs.readdir(tempDir)).find((name) => name.toLowerCase().endsWith('.pdf'));
      if (!converted) throw new Error('LibreOffice did not produce a PDF');
      pdf = path.join(tempDir, converted);
    }

    return { body: await renderPdf(pdf, path.join(tempDir, 'thumbnail'), size), contentType: 'image/png' };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

export function createThumbnailResolver(redmineBase, apiKey, options = {}) {
  const cacheDir = options.cacheDir || process.env.THUMBNAIL_CACHE_DIR || path.join(process.cwd(), '.cache', 'thumbnails');
  const inflight = new Map();
  const baseOrigin = new URL(redmineBase).origin;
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

  function pathsFor(id, size) {
    const key = `${id}-${size}`;
    return {
      image: path.join(cacheDir, `${key}.thumbnail`),
      metadata: path.join(cacheDir, `${key}.json`),
    };
  }

  async function readCache(id, size) {
    const files = pathsFor(id, size);
    try {
      const [body, metadata] = await Promise.all([
        fs.readFile(files.image),
        fs.readFile(files.metadata, 'utf8').then(JSON.parse),
      ]);
      return { body, contentType: safeContentType(metadata.contentType) };
    } catch (error) {
      if (error?.code !== 'ENOENT') console.error('[thumbnail] cache read error:', error.message);
      return null;
    }
  }

  async function writeCache(id, size, thumbnail) {
    await fs.mkdir(cacheDir, { recursive: true });
    const files = pathsFor(id, size);
    const suffix = `${process.pid}-${Date.now()}`;
    const imageTemp = `${files.image}.${suffix}`;
    const metadataTemp = `${files.metadata}.${suffix}`;
    await fs.writeFile(imageTemp, thumbnail.body);
    await fs.writeFile(metadataTemp, JSON.stringify({ contentType: thumbnail.contentType }));
    await fs.rename(imageTemp, files.image);
    await fs.rename(metadataTemp, files.metadata);
  }

  async function getAttachment(id) {
    const response = await fetchWithAuth(`${redmineBase}/attachments/${id}.json`);
    if (!response.ok) return null;
    return (await response.json()).attachment || null;
  }

  async function tryRedmineThumbnail(id, size, attachment) {
    const ext = extension(attachment.filename);
    const isImage = attachment.content_type?.startsWith('image/');
    const isPdf = attachment.content_type === 'application/pdf' || ext === 'pdf';
    if (!isImage && !isPdf) return null;

    const response = await fetchWithAuth(`${redmineBase}/attachments/thumbnail/${id}/${size}`);
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) return null;
    return {
      body: Buffer.from(await response.arrayBuffer()),
      contentType: safeContentType(response.headers.get('content-type')),
    };
  }

  async function download(attachment) {
    const response = await fetchWithAuth(attachment.content_url);
    if (!response.ok) throw new Error(`Attachment download failed with HTTP ${response.status}`);
    const declaredSize = Number(response.headers.get('content-length')) || attachment.filesize || 0;
    if (declaredSize > MAX_SOURCE_BYTES) throw new Error('Attachment is too large for thumbnail generation');
    const body = Buffer.from(await response.arrayBuffer());
    if (body.length > MAX_SOURCE_BYTES) throw new Error('Attachment is too large for thumbnail generation');
    return body;
  }

  async function generate(id, size) {
    const cached = await readCache(id, size);
    if (cached) return cached;

    const attachment = await getAttachment(id);
    if (!attachment) return null;

    let thumbnail = await tryRedmineThumbnail(id, size, attachment);
    const ext = extension(attachment.filename);
    if (!thumbnail && (ext === 'pdf' || OFFICE_EXTS.has(ext))) {
      thumbnail = await queueLocalConversion(async () =>
        generateLocally(attachment, await download(attachment), size));
    }
    if (!thumbnail) return null;

    await writeCache(id, size, thumbnail);
    return thumbnail;
  }

  return async function handle(req, res) {
    const parsed = new URL(req.url, 'http://localhost');
    const match = parsed.pathname.match(/\/(\d+)$/);
    if (!match) {
      res.statusCode = 400;
      return res.end();
    }

    const id = match[1];
    const size = normalizeSize(parsed.searchParams.get('size'));
    const key = `${id}-${size}`;
    try {
      if (!inflight.has(key)) {
        const request = generate(id, size).finally(() => inflight.delete(key));
        inflight.set(key, request);
      }
      const thumbnail = await inflight.get(key);
      if (!thumbnail) {
        res.statusCode = 404;
        res.setHeader('Cache-Control', 'private, max-age=300');
        return res.end();
      }

      res.statusCode = 200;
      res.setHeader('Content-Type', thumbnail.contentType);
      res.setHeader('Content-Length', thumbnail.body.length);
      res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
      return res.end(thumbnail.body);
    } catch (error) {
      console.error(`[thumbnail] attachment ${id}:`, error.message);
      res.statusCode = 404;
      res.setHeader('Cache-Control', 'private, max-age=300');
      return res.end();
    }
  };
}
