/**
 * Вики-ссылки Redmine вида `[[Страница]]` и `[[Страница|Подпись]]`. Textile их не знает,
 * поэтому в блочном редакторе мы разворачиваем их в отдельный inline-элемент `wikilink`
 * (подсветка + клик), а при сохранении сворачиваем обратно в `[[...]]`.
 *
 * Здесь — только чистая логика без зависимости от BlockNote/React, чтобы её можно было
 * тестировать и переиспользовать в разборе текста на входе.
 */

/** `[[Цель]]` или `[[Цель|Подпись]]`. Цель без `]` и `|`, подпись без `]`. */
export const WIKILINK_SOURCE = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/;

/** Свежий глобальный экземпляр — matchAll требует флаг `g` и не тащит общий lastIndex. */
function wikiLinkRe(): RegExp {
  return new RegExp(WIKILINK_SOURCE.source, 'g');
}

/** `[[Цель]]` / `[[Цель|Подпись]]` — так вики-ссылка выглядит в Textile. */
export function wikiLinkToTextile(target: string, label: string): string {
  const t = target.trim();
  const l = label.trim();
  return l && l !== t ? `[[${t}|${l}]]` : `[[${t}]]`;
}

export interface TextInline {
  type: 'text';
  text: string;
  styles?: Record<string, unknown>;
}
export interface WikiLinkInline {
  type: 'wikilink';
  props: { target: string; label: string };
}
/** Достаточно свободный тип, чтобы не тянуть генерики схемы BlockNote. */
export type Inline = TextInline | WikiLinkInline | { type: string; [key: string]: unknown };

/**
 * Разбивает inline-контент блока: каждый текстовый узел с `[[...]]` режется на текст и
 * `wikilink`-узлы. Стили исходного текста сохраняются на текстовых кусках. Узлы других
 * типов (ссылки, уже готовые wikilink) проходят насквозь.
 */
export function splitInlineWikiLinks(content: Inline[]): { content: Inline[]; changed: boolean } {
  const out: Inline[] = [];
  let changed = false;

  for (const item of content) {
    if (item.type !== 'text' || typeof (item as TextInline).text !== 'string') {
      out.push(item);
      continue;
    }
    const { text, styles } = item as TextInline;
    let last = 0;
    for (const m of text.matchAll(wikiLinkRe())) {
      const at = m.index ?? 0;
      const before = text.slice(last, at);
      if (before) out.push({ type: 'text', text: before, ...(styles ? { styles } : {}) });
      out.push({
        type: 'wikilink',
        props: { target: m[1].trim(), label: (m[2] ?? '').trim() },
      });
      changed = true;
      last = at + m[0].length;
    }
    const rest = text.slice(last);
    if (rest) out.push({ type: 'text', text: rest, ...(styles ? { styles } : {}) });
  }

  return changed ? { content: out, changed } : { content, changed: false };
}
