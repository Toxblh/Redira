import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TextileContent, renderTextile, type IssueLink } from './TextileContent';

const link = (over: Partial<IssueLink>): IssueLink => ({
  id: 123,
  tracker: 'Ошибка',
  subject: 'Кнопка не нажимается',
  status: { id: 1, name: 'В работе' },
  ...over,
});

describe('TextileContent', () => {
  it('renders lists, quotes, tables and Redmine links', () => {
    const open = vi.fn();
    const { container } = render(<TextileContent
      text={'* one\n* two\n\nbq. quote\n\n|_. A|_. B|\n|1|2|\n\nSee #123 and @ivan and "local":/issues/77'}
      issueId={42}
      onOpenIssue={open}
    />);
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(container.querySelector('blockquote')).toHaveTextContent('quote');
    expect(container.querySelector('table')).toBeInTheDocument();
    fireEvent.click(screen.getByText('#123'));
    expect(open).toHaveBeenCalledWith(123);
    fireEvent.click(screen.getByText('local'));
    expect(open).toHaveBeenCalledWith(77);
    const mention = screen.getByText('@ivan');
    expect(mention.tagName).toBe('SPAN');
    expect(mention).toHaveClass('mention');
  });

  it('renders a resolved @mention as a named chip and nested email quotes as blockquotes', () => {
    const mentions = new Map([['ivan', { id: 7, name: 'Иван Иванов', login: 'ivan' }]]);
    const html = renderTextile('Прошу @ivan глянуть\n\n> > h3. Заголовок\n> > текст', 1, [], mentions);
    expect(html).toContain('mention-user-7');
    expect(html).toContain('>Иван Иванов<');
    expect(html).toContain('<blockquote><blockquote>');
    expect(html).toContain('<h3>');
  });

  it('resolves a Cyrillic @mention token to a clickable named chip', () => {
    const mentions = new Map([['пальгуновантон', { id: 9, name: 'Пальгунов Антон', login: 'palgunovao', first: 'Антон', last: 'Пальгунов' }]]);
    const html = renderTextile('Привет @ПальгуновАнтон!', 1, [], mentions);
    expect(html).toContain('mention-user-9');
    expect(html).toContain('>Пальгунов Антон<');
  });

  it('removes scripts, event handlers, styles and javascript URLs', () => {
    const html = renderTextile('<script>alert(1)</script><img src="javascript:alert(1)" onerror="alert(2)" style="position:fixed">', 1);
    expect(html).not.toMatch(/script|onerror|javascript:|style=/i);
  });

  it('proxies images from current issue attachments', () => {
    const html = renderTextile('!pic.png!', 1, [{ id: 2, filename: 'pic.png', filesize: 1, content_url: '/attachments/download/2/pic.png' }]);
    expect(html).toContain('/attachments/download/2/pic.png');
  });

  it('opens attachment links through the inline endpoint', () => {
    const html = renderTextile('Смотри spec.pdf', 1, [{ id: 8, filename: 'spec.pdf', filesize: 1, content_url: '/attachments/download/8/spec.pdf' }]);
    expect(html).toContain('href="/api/_inline/8"');
  });

  it('раскрывает #123 в smart-link с трекером, темой и статусом', () => {
    const links = new Map([[123, link({})]]);
    const html = renderTextile('Чинится в #123 прямо сейчас', 1, [], undefined, links);
    expect(html).toContain('class="issue-chip issue-chip-inprogress"');
    expect(html).toContain('>Ошибка<');
    expect(html).toContain('>#123<');
    expect(html).toContain('>Кнопка не нажимается<');
    expect(html).toContain('lz-inprogress');
    expect(html).toContain('href="#/issues/123"');
  });

  it('закрытую задачу помечает классом done (зачёркивание в CSS)', () => {
    const links = new Map([[9, link({ id: 9, status: { id: 5, name: 'Закрыта', is_closed: true } })]]);
    const html = renderTextile('Готово в #9', 1, [], undefined, links);
    expect(html).toContain('issue-chip-done');
  });

  it('ссылку с подписью не превращает в чип', () => {
    const links = new Map([[77, link({ id: 77 })]]);
    const html = renderTextile('"смотри тут":/issues/77', 1, [], undefined, links);
    expect(html).not.toContain('issue-chip');
    expect(html).toContain('>смотри тут<');
  });

  it('не резолвит #123, если задачи нет в карте', () => {
    const html = renderTextile('См. #123', 1, [], undefined, new Map());
    expect(html).not.toContain('issue-chip');
    expect(html).toContain('>#123<');
  });

  it('клик по чипу открывает задачу', () => {
    const open = vi.fn();
    render(<TextileContent text="Правим #123" issueId={1} issueLinks={new Map([[123, link({})]])} onOpenIssue={open} />);
    fireEvent.click(screen.getByText('Кнопка не нажимается'));
    expect(open).toHaveBeenCalledWith(123);
  });
});
