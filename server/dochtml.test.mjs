// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDocHtmlResolver, isDocHtmlExt } from './dochtml.mjs';

// Заглушка soffice: пишет HTML со ссылкой на картинку и саму картинку — как настоящий LibreOffice
const STUB = `#!/bin/sh
outdir=""
prev=""
for a in "$@"; do
  if [ "$prev" = "--outdir" ]; then outdir="$a"; fi
  prev="$a"
done
printf '\\211PNG\\r\\n' > "$outdir/source_html_1.png"
cat > "$outdir/source.html" <<'HTML'
<html><head><meta http-equiv="content-type" content="text/html; charset=utf-8"></head>
<body><h1>Привет</h1><img src="source_html_1.png"></body></html>
HTML
`;

// Мини-Redmine: отдаёт метаданные вложения и его байты
function fakeRedmine(filename, digest) {
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/attachments/') && req.url.endsWith('.json')) {
      const id = req.url.match(/\/attachments\/(\d+)\.json/)[1];
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        attachment: { id: Number(id), filename, digest, filesize: 4, content_url: `http://127.0.0.1:${server.address().port}/download/${id}` },
      }));
    } else if (req.url.startsWith('/download/')) {
      res.end('data');
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  return server;
}

function invoke(handle, id) {
  return new Promise((resolve) => {
    const chunks = [];
    const res = {
      statusCode: 200,
      _headers: {},
      setHeader(k, v) { this._headers[k.toLowerCase()] = v; },
      end(body) { if (body) chunks.push(body); resolve({ status: this.statusCode, headers: this._headers, body: chunks.join('') }); },
    };
    handle({ url: `/api/_dochtml/${id}`, method: 'GET' }, res);
  });
}

describe('dochtml resolver', () => {
  let server;
  let base;
  let stubPath;
  let cacheDir;

  beforeAll(async () => {
    server = fakeRedmine('отчёт.docx', 'digest-123');
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dochtml-test-'));
    stubPath = path.join(dir, 'soffice-stub.sh');
    await fs.writeFile(stubPath, STUB, { mode: 0o755 });
    cacheDir = path.join(dir, 'cache');
  });

  afterAll(() => new Promise((r) => server.close(r)));

  it('форматный фильтр отбирает офисные документы, а не pdf/картинки', () => {
    expect(isDocHtmlExt('docx')).toBe(true);
    expect(isDocHtmlExt('xlsx')).toBe(true);
    expect(isDocHtmlExt('odp')).toBe(true);
    expect(isDocHtmlExt('pdf')).toBe(false);
    expect(isDocHtmlExt('png')).toBe(false);
  });

  it('конвертирует документ в HTML и вшивает картинки data-URI', async () => {
    const handle = createDocHtmlResolver(base, '', { cacheDir, libreCandidates: [stubPath] });
    const r = await invoke(handle, 1);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('text/html');
    expect(r.body).toContain('Привет');
    expect(r.body).toContain('data:image/png;base64,'); // картинка вшита
    expect(r.body).not.toContain('src="source_html_1.png"'); // ссылки на файл не осталось
    expect(r.body).toMatch(/<meta charset="utf-8">/i);
    expect(r.body).toContain('redira-page'); // стиль «листа» A4 внедрён
    expect(r.body).toContain('min-width:min(210mm,100%)');
  });

  it('второй запрос берётся из дискового кэша по digest', async () => {
    // Первый резолвер прогрел кэш; новый резолвер с «битым» бинарём всё равно отдаёт из кэша
    const warm = createDocHtmlResolver(base, '', { cacheDir, libreCandidates: [stubPath] });
    await invoke(warm, 1);
    const cold = createDocHtmlResolver(base, '', { cacheDir, libreCandidates: ['/nonexistent/soffice'] });
    const r = await invoke(cold, 1);
    expect(r.status).toBe(200);
    expect(r.body).toContain('Привет');
  });

  it('без LibreOffice отвечает 501, чтобы клиент сразу ушёл в фолбэк', async () => {
    // отдельный проект, чтобы не попасть в прогретый кэш
    const other = fakeRedmine('другой.docx', 'digest-nolibre');
    await new Promise((r) => other.listen(0, '127.0.0.1', r));
    const otherBase = `http://127.0.0.1:${other.address().port}`;
    const handle = createDocHtmlResolver(otherBase, '', { cacheDir, libreCandidates: ['/nonexistent/soffice'] });
    const r = await invoke(handle, 7);
    expect(r.status).toBe(501);
    expect(JSON.parse(r.body).error).toBe('libreoffice-unavailable');
    await new Promise((r2) => other.close(r2));
  });

  it('неподдерживаемый формат — 415 (клиент покажет свой рендер/скачивание)', async () => {
    const zip = fakeRedmine('archive.zip', 'digest-zip');
    await new Promise((r) => zip.listen(0, '127.0.0.1', r));
    const handle = createDocHtmlResolver(`http://127.0.0.1:${zip.address().port}`, '', { cacheDir, libreCandidates: [stubPath] });
    const r = await invoke(handle, 3);
    expect(r.status).toBe(415);
    await new Promise((r2) => zip.close(r2));
  });
});
