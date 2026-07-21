import { describe, expect, it } from 'vitest';
import { complexTextileReasons, htmlToTextile, splitTextile } from './textile-blocks';

describe('splitTextile', () => {
  it('режет по пустым строкам и сохраняет исходник каждого сегмента', () => {
    const source = 'h1. Заголовок\n\nПервый абзац.\n\nВторой абзац.';
    const segments = splitTextile(source);
    expect(segments.map((s) => s.textile)).toEqual([
      'h1. Заголовок',
      'Первый абзац.',
      'Второй абзац.',
    ]);
  });

  it('не разрывает <pre> по пустым строкам внутри', () => {
    const source = 'Текст\n\n<pre>\nстрока\n\nещё строка\n</pre>\n\nХвост';
    const segments = splitTextile(source);
    expect(segments).toHaveLength(3);
    expect(segments[1].textile).toBe('<pre>\nстрока\n\nещё строка\n</pre>');
  });

  it('держит многострочный список одним сегментом', () => {
    const segments = splitTextile('* раз\n* два\n* три');
    expect(segments).toHaveLength(1);
    expect(segments[0].textile).toBe('* раз\n* два\n* три');
  });

  it('сегменты вместе восстанавливают исходный текст', () => {
    const source = 'h2. Раздел\n\nАбзац с *жирным*.\n\n* пункт\n* пункт\n\n<pre>\ncode\n</pre>';
    const rejoined = splitTextile(source).map((s) => s.textile).join('\n\n');
    expect(rejoined).toBe(source);
  });
});

describe('complexTextileReasons', () => {
  it('ловит макросы Redmine', () => {
    expect(complexTextileReasons('{{toc}}\n\nтекст')).toContain('макросы Redmine ({{toc}}, {{include}}…)');
  });

  it('ловит таблицы', () => {
    expect(complexTextileReasons('|_. A |_. B |\n| 1 | 2 |')).toContain('таблицы');
  });

  it('ловит сырой HTML, но не <pre>', () => {
    expect(complexTextileReasons('<div class="x">тест</div>')).toContain('сырой HTML');
    expect(complexTextileReasons('<pre>\ncode\n</pre>')).not.toContain('сырой HTML');
  });

  it('обычный текст считает простым', () => {
    expect(complexTextileReasons('h1. Заголовок\n\n* пункт\n\nАбзац с "ссылкой":http://x.dev')).toEqual([]);
  });
});

describe('htmlToTextile', () => {
  it('заголовки', () => {
    expect(htmlToTextile('<h1>Раз</h1><h3>Три</h3>')).toBe('h1. Раз\n\nh3. Три');
  });

  it('инлайновое оформление', () => {
    expect(htmlToTextile('<p>Тут <strong>жирный</strong> и <em>курсив</em>.</p>')).toBe(
      'Тут *жирный* и _курсив_.',
    );
  });

  it('код и зачёркивание', () => {
    expect(htmlToTextile('<p><code>x = 1</code> и <del>старое</del></p>')).toBe('@x = 1@ и -старое-');
  });

  it('маркированный список', () => {
    expect(htmlToTextile('<ul><li>раз</li><li>два</li></ul>')).toBe('* раз\n* два');
  });

  it('нумерованный список', () => {
    expect(htmlToTextile('<ol><li>первый</li><li>второй</li></ol>')).toBe('# первый\n# второй');
  });

  it('вложенные списки получают повторённый маркер', () => {
    expect(htmlToTextile('<ul><li>верх<ul><li>низ</li></ul></li></ul>')).toBe('* верх\n** низ');
  });

  it('ссылки', () => {
    expect(htmlToTextile('<p><a href="https://x.dev">сайт</a></p>')).toBe('"сайт":https://x.dev');
  });

  it('голый URL не оборачивает — Redmine линкует его сам', () => {
    expect(htmlToTextile('<p><a href="https://x.dev">https://x.dev</a></p>')).toBe('https://x.dev');
  });

  it('картинки', () => {
    expect(htmlToTextile('<p><img src="pic.png"></p>')).toBe('!pic.png!');
  });

  it('преформатированный блок', () => {
    expect(htmlToTextile('<pre><code>npm run dev</code></pre>')).toBe('<pre>\nnpm run dev\n</pre>');
  });

  it('цитата', () => {
    expect(htmlToTextile('<blockquote><p>цитата</p></blockquote>')).toBe('> цитата');
  });

  it('горизонтальная линия', () => {
    expect(htmlToTextile('<hr>')).toBe('---');
  });

  it('таблица с заголовком', () => {
    expect(htmlToTextile('<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>')).toBe(
      '|_. A |_. B |\n| 1 | 2 |',
    );
  });

  it('несколько блоков разделяются пустой строкой', () => {
    expect(htmlToTextile('<h2>Тема</h2><p>Абзац</p><ul><li>пункт</li></ul>')).toBe(
      'h2. Тема\n\nАбзац\n\n* пункт',
    );
  });

  it('пустой ввод не падает', () => {
    expect(htmlToTextile('')).toBe('');
  });
});
