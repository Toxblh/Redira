import textile from 'textile-js';
import { wikiLinkToTextile } from './wiki-links';

/**
 * Мост между Textile (в котором Redmine реально хранит вики) и блочным редактором.
 *
 * Ключевая идея «безопасного сохранения»: текст режется на сегменты, каждый сегмент
 * помнит СВОЙ исходный Textile побайтово. При сохранении сегмент, который пользователь
 * не трогал, отдаётся обратно как есть — без цикла Textile→HTML→Textile. Сериализуем
 * только то, что реально отредактировали. Так существующие страницы не «плывут».
 */

export interface TextileSegment {
  id: string;
  /** Исходный Textile ровно как в Redmine — то, что вернётся при сохранении без правок. */
  textile: string;
  /** HTML для инициализации редактора. */
  html: string;
}

/** Разметка, которую мы не беремся гонять через блочный редактор без потерь. */
const COMPLEX_PATTERNS: { re: RegExp; label: string }[] = [
  { re: /\{\{[^}]+\}\}/, label: 'макросы Redmine ({{toc}}, {{include}}…)' },
  { re: /^\s*<(?!\/?(?:pre|code)\b)[a-z][a-z0-9]*[\s>/]/im, label: 'сырой HTML' },
  { re: /^\s*(?:table|p|h[1-6])\([^)]*\)\./im, label: 'Textile-атрибуты (классы/стили)' },
  { re: /\[\d+\]\s*$/m, label: 'сноски' },
  { re: /^\s*\|.*\|.*$/m, label: 'таблицы' },
];

/** Такие страницы открываем сразу в режиме исходника, а не в WYSIWYG. */
export function complexTextileReasons(text: string): string[] {
  return COMPLEX_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.label);
}

/** `<pre>`/`bc.` — единый неделимый кусок, внутри пустые строки ничего не разделяют. */
function splitIntoRawBlocks(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const blocks: string[] = [];
  let current: string[] = [];
  let inPre = false;

  const flush = () => {
    if (current.some((l) => l.trim() !== '')) blocks.push(current.join('\n').replace(/\s+$/, ''));
    current = [];
  };

  for (const line of lines) {
    if (!inPre && /<pre\b/i.test(line)) {
      inPre = true;
      current.push(line);
      if (/<\/pre>/i.test(line)) inPre = false;
      continue;
    }
    if (inPre) {
      current.push(line);
      if (/<\/pre>/i.test(line)) inPre = false;
      continue;
    }
    if (line.trim() === '') flush();
    else current.push(line);
  }
  flush();
  return blocks;
}

export function splitTextile(text: string): TextileSegment[] {
  return splitIntoRawBlocks(text).map((raw, index) => ({
    id: `seg-${index}`,
    textile: raw,
    html: textileToHtml(raw),
  }));
}

export function textileToHtml(source: string): string {
  try {
    return textile(source, { breaks: true }) as string;
  } catch {
    // Не распарсилось — показываем как абзац, чтобы содержимое не потерялось
    return `<p>${escapeHtml(source)}</p>`;
  }
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ─── HTML → Textile ────────────────────────────────────────────────────────────

/** Textile экранирует «литерально» через notextile; нам достаточно снять переводы строк. */
function inlineText(node: Node): string {
  return serializeInline(node).replace(/\s*\n\s*/g, ' ').trim();
}

function serializeInline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const el = node as HTMLElement;
  const inner = [...el.childNodes].map(serializeInline).join('');

  switch (el.tagName.toLowerCase()) {
    case 'strong':
    case 'b':
      return inner.trim() ? `*${inner}*` : '';
    case 'em':
    case 'i':
      return inner.trim() ? `_${inner}_` : '';
    case 'del':
    case 's':
    case 'strike':
      return inner.trim() ? `-${inner}-` : '';
    case 'ins':
    case 'u':
      return inner.trim() ? `+${inner}+` : '';
    case 'sub':
      return `~${inner}~`;
    case 'sup':
      return `^${inner}^`;
    case 'code':
      return `@${inner}@`;
    case 'br':
      return '\n';
    case 'a': {
      // Вики-ссылка `[[...]]` — сворачиваем обратно в исходный синтаксис Redmine
      const wikiTarget = el.getAttribute('data-wikilink-target');
      if (wikiTarget !== null) return wikiLinkToTextile(wikiTarget, el.getAttribute('data-wikilink-label') ?? '');
      const href = el.getAttribute('href') ?? '';
      if (!href) return inner;
      // Redmine сам линкует #123, @упоминания и голые URL — не портим их разметкой
      if (inner === href || /^#\d+$/.test(inner) || inner.startsWith('@')) return inner;
      return `"${inner}":${href}`;
    }
    case 'img': {
      const src = el.getAttribute('src') ?? '';
      const alt = el.getAttribute('alt');
      return src ? `!${src}!${alt ? `(${alt})` : ''}` : '';
    }
    default:
      return inner;
  }
}

function serializeList(list: HTMLElement, depth: number): string[] {
  const marker = list.tagName.toLowerCase() === 'ol' ? '#' : '*';
  const lines: string[] = [];
  for (const item of [...list.children]) {
    if (item.tagName.toLowerCase() !== 'li') continue;
    const nested = [...item.children].filter((c) => /^(ul|ol)$/i.test(c.tagName)) as HTMLElement[];
    const own = [...item.childNodes]
      .filter((c) => !(c.nodeType === Node.ELEMENT_NODE && /^(ul|ol)$/i.test((c as HTMLElement).tagName)))
      .map(serializeInline)
      .join('');
    lines.push(`${marker.repeat(depth)} ${own.replace(/\s*\n\s*/g, ' ').trim()}`);
    for (const child of nested) lines.push(...serializeList(child, depth + 1));
  }
  return lines;
}

function serializeBlock(el: HTMLElement): string {
  const tag = el.tagName.toLowerCase();

  if (/^h[1-6]$/.test(tag)) return `${tag}. ${inlineText(el)}`;
  if (tag === 'ul' || tag === 'ol') return serializeList(el, 1).join('\n');
  if (tag === 'hr') return '---';
  if (tag === 'pre') {
    const code = el.querySelector('code');
    return `<pre>\n${(code ?? el).textContent ?? ''}\n</pre>`;
  }
  if (tag === 'blockquote') {
    return (serializeChildren(el) || inlineText(el))
      .split('\n')
      .map((line) => `> ${line}`.trimEnd())
      .join('\n');
  }
  if (tag === 'table') {
    const rows: string[] = [];
    for (const tr of el.querySelectorAll('tr')) {
      const cells = [...tr.children].map((cell) => {
        const isHead = cell.tagName.toLowerCase() === 'th';
        return `${isHead ? '_. ' : ' '}${inlineText(cell)} `;
      });
      rows.push(`|${cells.join('|')}|`);
    }
    return rows.join('\n');
  }
  if (tag === 'p' || tag === 'div') {
    const text = serializeInline(el).replace(/[ \t]+\n/g, '\n').trim();
    return text;
  }
  return inlineText(el);
}

function serializeChildren(root: HTMLElement): string {
  const parts: string[] = [];
  for (const child of [...root.childNodes]) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = (child.textContent ?? '').trim();
      if (text) parts.push(text);
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const block = serializeBlock(child as HTMLElement);
    if (block.trim()) parts.push(block);
  }
  return parts.join('\n\n');
}

/** HTML из блочного редактора → Textile. Применяется только к реально изменённым блокам. */
export function htmlToTextile(html: string): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  const root = document.createElement('div');
  root.append(template.content);
  return serializeChildren(root).replace(/\n{3,}/g, '\n\n').trim();
}

// ─── Сверка сегментов при сохранении ───────────────────────────────────────────

/** Нормализация для сравнения: различия в пробелах между тегами нас не волнуют. */
export function canonicalHtml(html: string): string {
  return html.replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim();
}

export interface BlockLike {
  id: string;
}

/**
 * Минимум от BlockNoteEditor, который нужен мосту — чтобы логику можно было тестировать.
 * В 0.52 оба метода синхронные, но допускаем и промис: тогда смена версии не сломает сборку.
 */
export interface EditorLike<B extends BlockLike = BlockLike> {
  tryParseHTMLToBlocks(html: string): B[] | Promise<B[]>;
  blocksToHTMLLossy(blocks: B[]): string | Promise<string>;
}

/** Сегмент + блоки, в которые он развернулся. По ним потом понимаем, трогали его или нет. */
export interface BoundSegment extends TextileSegment {
  blockIds: string[];
  renderedHtml: string;
}

/** Разворачивает Textile в блоки, запоминая происхождение каждого блока. */
export async function bindSegments<B extends BlockLike>(
  editor: EditorLike<B>,
  text: string,
): Promise<{ bound: BoundSegment[]; blocks: B[] }> {
  const bound: BoundSegment[] = [];
  const blocks: B[] = [];
  for (const segment of splitTextile(text)) {
    const parsed = await editor.tryParseHTMLToBlocks(segment.html);
    bound.push({
      ...segment,
      blockIds: parsed.map((b) => b.id),
      renderedHtml: canonicalHtml(await editor.blocksToHTMLLossy(parsed)),
    });
    blocks.push(...parsed);
  }
  return { bound, blocks };
}

/**
 * Собирает Textile обратно. Группа блоков, не изменившаяся ни по составу, ни по
 * содержимому, отдаётся исходным текстом побайтово — нетронутый контент не проходит
 * через HTML-раундтрип и потому не может «поплыть».
 */
export async function rebuildTextile<B extends BlockLike>(
  editor: EditorLike<B>,
  bound: BoundSegment[],
  document: B[],
): Promise<string> {
  const ownerOf = new Map<string, string>();
  for (const segment of bound) {
    for (const id of segment.blockIds) ownerOf.set(id, segment.id);
  }
  const byId = new Map(bound.map((s) => [s.id, s]));

  const groups: { segmentId: string | null; blocks: B[] }[] = [];
  for (const block of document) {
    const owner = ownerOf.get(block.id) ?? null;
    const last = groups[groups.length - 1];
    // новый блок (owner === null) прилипает к предыдущей группе — он появился внутри неё
    if (last && (owner === last.segmentId || (owner === null && last.segmentId !== null))) {
      last.blocks.push(block);
    } else {
      groups.push({ segmentId: owner, blocks: [block] });
    }
  }

  const parts: string[] = [];
  for (const group of groups) {
    const segment = group.segmentId ? byId.get(group.segmentId) : undefined;
    const html = await editor.blocksToHTMLLossy(group.blocks);
    const untouched =
      segment !== undefined &&
      group.blocks.length === segment.blockIds.length &&
      group.blocks.every((b, i) => b.id === segment.blockIds[i]) &&
      canonicalHtml(html) === segment.renderedHtml;

    const textile = untouched ? segment.textile : htmlToTextile(html);
    if (textile.trim()) parts.push(textile);
  }
  return parts.join('\n\n');
}
