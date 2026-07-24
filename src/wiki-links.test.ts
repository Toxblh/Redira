import { describe, expect, it } from 'vitest';
import { BlockNoteEditor } from '@blocknote/core';
import { splitInlineWikiLinks, wikiLinkToTextile, type Inline } from './wiki-links';
import { wikiSchema } from './components/WikiLink';
import { bindSegments, canonicalHtml, htmlToTextile, rebuildTextile } from './textile-blocks';

describe('splitInlineWikiLinks', () => {
  it('режет текст на текст и wikilink-узлы, сохраняя стили', () => {
    const styles = { bold: true };
    const { content, changed } = splitInlineWikiLinks([
      { type: 'text', text: 'См. [[Другая страница]] и [[Третья|подпись]]!', styles },
    ] as Inline[]);
    expect(changed).toBe(true);
    expect(content).toEqual([
      { type: 'text', text: 'См. ', styles },
      { type: 'wikilink', props: { target: 'Другая страница', label: '' } },
      { type: 'text', text: ' и ', styles },
      { type: 'wikilink', props: { target: 'Третья', label: 'подпись' } },
      { type: 'text', text: '!', styles },
    ]);
  });

  it('без ссылок отдаёт исходный массив как есть', () => {
    const input = [{ type: 'text', text: 'обычный текст', styles: {} }] as Inline[];
    const res = splitInlineWikiLinks(input);
    expect(res.changed).toBe(false);
    expect(res.content).toBe(input);
  });

  it('не трогает нетекстовые узлы', () => {
    const input = [{ type: 'link', href: 'x', content: 'y' }] as unknown as Inline[];
    expect(splitInlineWikiLinks(input).changed).toBe(false);
  });
});

describe('wikiLinkToTextile', () => {
  it('без подписи — просто цель', () => expect(wikiLinkToTextile('Foo', '')).toBe('[[Foo]]'));
  it('подпись совпала с целью — опускается', () => expect(wikiLinkToTextile('Foo', 'Foo')).toBe('[[Foo]]'));
  it('своя подпись сохраняется', () => expect(wikiLinkToTextile('Foo', 'Бар')).toBe('[[Foo|Бар]]'));
});

describe('чип wikilink сериализуется обратно в Textile', () => {
  it('blocksToHTMLLossy → htmlToTextile восстанавливает [[…]]', async () => {
    const editor = BlockNoteEditor.create({
      schema: wikiSchema,
      initialContent: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'См. ', styles: {} },
            { type: 'wikilink', props: { target: 'Другая страница', label: '' } },
            { type: 'text', text: ' и ', styles: {} },
            { type: 'wikilink', props: { target: 'Третья', label: 'подпись' } },
          ],
        },
      ],
    });
    const textile = htmlToTextile(await editor.blocksToHTMLLossy(editor.document));
    expect(textile).toContain('[[Другая страница]]');
    expect(textile).toContain('[[Третья|подпись]]');
  });

  it('сегмент с чипом, если его не трогали, уходит побайтово', async () => {
    const editor = BlockNoteEditor.create({ schema: wikiSchema });
    const source = 'См. [[Другая страница]] и [[Третья|подпись]].';
    const { bound, blocks } = await bindSegments(editor, source);
    editor.replaceBlocks(editor.document, blocks);

    // повторяем разворачивание чипов и пересчёт эталона, как в WikiEditor
    for (const block of editor.document) {
      if (Array.isArray(block.content)) {
        const { content, changed } = splitInlineWikiLinks(block.content as Inline[]);
        if (changed) editor.updateBlock(block.id, { content: content as never });
      }
    }
    const byId = new Map(editor.document.map((b) => [b.id, b]));
    for (const seg of bound) {
      const segBlocks = seg.blockIds.map((id) => byId.get(id)!).filter(Boolean);
      seg.renderedHtml = canonicalHtml(await editor.blocksToHTMLLossy(segBlocks));
    }

    expect(await rebuildTextile(editor, bound, editor.document)).toBe(source);
  });
});
