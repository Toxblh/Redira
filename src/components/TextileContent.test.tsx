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
    expect(screen.getByText('@ivan')).toHaveAttribute('target', '_blank');
  });

  it('removes scripts, event handlers, styles and javascript URLs', () => {
    const html = renderTextile('<script>alert(1)</script><img src="javascript:alert(1)" onerror="alert(2)" style="position:fixed">', 1);
    expect(html).not.toMatch(/script|onerror|javascript:|style=/i);
  });

  it('proxies images from current issue attachments', () => {
    const html = renderTextile('!pic.png!', 1, [{ id: 2, filename: 'pic.png', filesize: 1, content_url: '/attachments/download/2/pic.png' }]);
    expect(html).toContain('/attachments/download/2/pic.png');
  });
});
