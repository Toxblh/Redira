import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TextileContent, renderTextile } from './TextileContent';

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
});
