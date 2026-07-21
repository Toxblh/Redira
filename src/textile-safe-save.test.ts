import { describe, expect, it } from 'vitest';
import { BlockNoteEditor } from '@blocknote/core';
import { bindSegments, rebuildTextile } from './textile-blocks';

/**
 * Главная гарантия раздела Docs: страница, которую открыли в блочном редакторе
 * и не тронули, уходит обратно в Redmine побайтово такой же. Проверяем это на
 * настоящем BlockNoteEditor, а не на заглушке — иначе тест ничего не стоит.
 */

// Кусок реальной страницы с подключённого инстанса (проект www, «Редполитика»)
const REAL_PAGE = `h1. Редполитика

Цель документа: обеспечить качество текстовых и других материалов, публикуемых на сайте basealt.ru.

<pre>
Материалы публикуются только через запрос в redmine. Это необходимо, чтобы зафиксировать изменения.
</pre>

Материал должен содержать Title и Description.
* Оптимальная длина Title: от 70 до 80 знаков.
* Мета-теги должны быть уникальными для каждой страницы сайта.
* Не рекомендуется использовать более 1 раза одно ключевое слово.

h2. Ссылки

Смотри "документацию":https://basealt.ru/docs и *важное* примечание.`;

function makeEditor() {
  return BlockNoteEditor.create();
}

describe('безопасное сохранение вики', () => {
  it('нетронутая страница возвращается побайтово', async () => {
    const editor = makeEditor();
    const { bound, blocks } = await bindSegments(editor, REAL_PAGE);
    const result = await rebuildTextile(editor, bound, blocks);
    expect(result).toBe(REAL_PAGE);
  });

  it('<pre> переживает круг без изменений', async () => {
    const editor = makeEditor();
    const source = 'Текст\n\n<pre>\nне трогать   пробелы\n  отступ\n</pre>';
    const { bound, blocks } = await bindSegments(editor, source);
    expect(await rebuildTextile(editor, bound, blocks)).toBe(source);
  });

  it('макросы и вики-ссылки не портятся, пока их не редактируют', async () => {
    const editor = makeEditor();
    const source = '{{toc}}\n\nСм. [[Другая страница]] и [[Третья|подпись]].';
    const { bound, blocks } = await bindSegments(editor, source);
    expect(await rebuildTextile(editor, bound, blocks)).toBe(source);
  });

  it('правка одного абзаца не переписывает соседние', async () => {
    const editor = makeEditor();
    const { bound, blocks } = await bindSegments(editor, REAL_PAGE);

    // правим только заголовок — остальные сегменты должны остаться исходными
    const edited = blocks.map((block, index) =>
      index === 0
        ? { ...block, content: [{ type: 'text' as const, text: 'Редполитика 2.0', styles: {} }] }
        : block,
    );

    const result = await rebuildTextile(editor, bound, edited as typeof blocks);
    expect(result).toContain('h1. Редполитика 2.0');
    // всё остальное — байт в байт из оригинала
    expect(result).toContain('<pre>\nМатериалы публикуются только через запрос в redmine.');
    expect(result).toContain('* Оптимальная длина Title: от 70 до 80 знаков.');
    expect(result).toContain('Смотри "документацию":https://basealt.ru/docs и *важное* примечание.');
    expect(result).not.toContain('h1. Редполитика\n');
  });

  it('удалённый блок исчезает, остальные остаются исходными', async () => {
    const editor = makeEditor();
    const { bound, blocks } = await bindSegments(editor, REAL_PAGE);
    const withoutFirst = blocks.slice(1);
    const result = await rebuildTextile(editor, bound, withoutFirst);
    expect(result).not.toContain('h1. Редполитика');
    expect(result).toContain('h2. Ссылки');
    expect(result).toContain('<pre>\nМатериалы публикуются');
  });
});
