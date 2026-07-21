import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import DOMPurify from 'dompurify';
import textile from 'textile-js';
import { inlineAttachmentUrl, proxyUrl, REDMINE_URL, statusKind } from '../api';
import type { Attachment, IssueStatus } from '../types';
import { ProfileCard } from './ProfileCard';

export type MentionUser = { id: number; name: string; login?: string; email?: string; first?: string; last?: string };
export type IssueLink = { id: number; tracker: string; subject: string; status: IssueStatus };

// В тексте показываем «Фамилия Имя», а не тег/логин
function mentionLabel(user: MentionUser): string {
  return user.first && user.last ? `${user.last} ${user.first}` : user.name;
}

const ALLOWED_TAGS = [
  'p', 'br', 'strong', 'b', 'em', 'i', 'del', 'ins', 'sub', 'sup', 'code', 'pre', 'blockquote',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'a', 'img', 'span', 'acronym', 'cite',
];
const ALLOWED_ATTR = [
  'href', 'src', 'alt', 'title', 'target', 'rel', 'colspan', 'rowspan', 'start', 'id', 'class',
  'data-issue-id', 'data-note-id',
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Email-стиль цитирования Redmine («> текст», с вложенностью «> > …») textile-js не понимает,
// поэтому сворачиваем такие блоки в настоящие <blockquote>, а содержимое рендерим рекурсивно.
function textileWithQuotes(text: string): string {
  const lines = text.split(/\r?\n/);
  const segments: { quote: boolean; lines: string[] }[] = [];
  for (const line of lines) {
    const match = line.match(/^>\s?(.*)$/);
    const quote = match !== null;
    const content = quote ? match[1] : line;
    const last = segments[segments.length - 1];
    if (last && last.quote === quote) last.lines.push(content);
    else segments.push({ quote, lines: [content] });
  }
  if (segments.length === 1 && !segments[0].quote) return textile(text, { breaks: true }) as string;
  return segments
    .map((seg) => (seg.quote
      ? `<blockquote>${textileWithQuotes(seg.lines.join('\n'))}</blockquote>`
      : textile(seg.lines.join('\n'), { breaks: true })))
    .join('');
}

function mentionSpan(document: Document, token: string, mentions?: Map<string, MentionUser>): Node {
  const login = token.replace(/^@|^user:/i, '');
  const user = mentions?.get(login.toLowerCase());
  const span = document.createElement('span');
  // id кодируем в class — DOMPurify (ALLOW_DATA_ATTR:false) вырезает data-*, class сохраняется
  if (user) {
    span.className = `mention mention-user-${user.id}`;
    span.textContent = mentionLabel(user);
  } else {
    span.className = 'mention mention-plain';
    span.textContent = `@${login}`;
  }
  return span;
}

function linkForToken(document: Document, token: string, issueId: number, attachments: Attachment[], mentions?: Map<string, MentionUser>): Node {
  if (/^@|^user:/i.test(token)) return mentionSpan(document, token, mentions);
  const link = document.createElement('a');
  link.textContent = token;
  const note = token.match(/^#note-(\d+)$/i);
  if (note) {
    link.href = `#/issues/${issueId}/note-${note[1]}`;
    link.dataset.noteId = note[1];
    return link;
  }
  const issue = token.match(/^##?(\d+)(?:-\d+)?$/);
  if (issue) {
    link.href = `#/issues/${issue[1]}`;
    link.dataset.issueId = issue[1];
    return link;
  }
  const attachment = attachments.find((item) => item.filename === token);
  if (attachment) {
    link.href = inlineAttachmentUrl(attachment.id);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }
  if (/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(token)) {
    link.href = `mailto:${token}`;
    return link;
  }
  if (/^https?:\/\//i.test(token)) {
    link.href = token;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }
  link.href = `${REDMINE_URL || location.origin}/users?name=${encodeURIComponent(token)}`;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function enrichTextLinks(root: DocumentFragment, issueId: number, attachments: Attachment[], mentions?: Map<string, MentionUser>): void {
  const attachmentPattern = attachments.length
    ? `|${attachments.map((item) => escapeRegExp(item.filename)).sort((a, b) => b.length - a.length).join('|')}`
    : '';
  const pattern = new RegExp(
    `(https?:\\/\\/[^\\s<>]+|[\\w.+-]+@[\\w.-]+\\.[a-z]{2,}|#note-\\d+|##?\\d+(?:-\\d+)?|@[\\p{L}\\p{N}_.-]+|user:[\\p{L}\\p{N}_.-]+${attachmentPattern})`,
    'giu',
  );
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const parent = node.parentElement;
    if (parent && !parent.closest('a, code, pre')) nodes.push(node);
  }
  for (const node of nodes) {
    pattern.lastIndex = 0;
    if (!pattern.test(node.data)) continue;
    pattern.lastIndex = 0;
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    for (const match of node.data.matchAll(pattern)) {
      const index = match.index ?? 0;
      fragment.append(node.data.slice(cursor, index));
      fragment.append(linkForToken(document, match[0], issueId, attachments, mentions));
      cursor = index + match[0].length;
    }
    fragment.append(node.data.slice(cursor));
    node.replaceWith(fragment);
  }
}

function attachmentForUrl(url: string, attachments: Attachment[]): Attachment | undefined {
  const clean = decodeURIComponent(url.split(/[?#]/)[0]);
  return attachments.find((item) => clean === item.filename || clean.endsWith(`/${item.filename}`) || url === item.content_url);
}

/** Голую ссылку на задачу («#123») превращаем в smart-link Jira: [трекер] #id тема [статус]. */
function fillIssueChip(anchor: HTMLAnchorElement, link: IssueLink): void {
  const kind = statusKind(link.status.name, link.status.is_closed);
  anchor.textContent = '';
  anchor.className = `issue-chip issue-chip-${kind}`;
  const part = (cls: string, text: string) => {
    const span = anchor.ownerDocument.createElement('span');
    span.className = cls;
    span.textContent = text;
    anchor.append(span);
  };
  part('issue-chip-tracker', link.tracker);
  part('issue-chip-id', `#${link.id}`);
  part('issue-chip-subj', link.subject);
  part(`issue-chip-status lozenge lz-${kind}`, link.status.name);
}

/** Только «голые» ссылки (#123 / 123) превращаем в чип; ссылку с подписью оставляем как есть. */
function enrichIssueChips(root: DocumentFragment, issueLinks: Map<number, IssueLink>): void {
  root.querySelectorAll<HTMLAnchorElement>('a[href^="#/issues/"]').forEach((anchor) => {
    const id = Number(anchor.getAttribute('href')?.match(/^#\/issues\/(\d+)$/)?.[1]);
    const link = issueLinks.get(id);
    if (link && /^#?\d+$/.test((anchor.textContent ?? '').trim())) fillIssueChip(anchor, link);
  });
}

export function renderTextile(
  text: string,
  issueId: number,
  attachments: Attachment[] = [],
  mentions?: Map<string, MentionUser>,
  issueLinks?: Map<number, IssueLink>,
): string {
  const template = document.createElement('template');
  template.innerHTML = textileWithQuotes(text);
  enrichTextLinks(template.content, issueId, attachments, mentions);
  template.content.querySelectorAll<HTMLImageElement>('img[src]').forEach((image) => {
    const attachment = attachmentForUrl(image.getAttribute('src') ?? '', attachments);
    if (attachment) image.src = proxyUrl(attachment.content_url);
  });
  template.content.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((link) => {
    const originalHref = link.getAttribute('href') ?? '';
    const attachment = attachmentForUrl(originalHref, attachments);
    if (attachment) link.href = inlineAttachmentUrl(attachment.id);
    const redmineBase = REDMINE_URL?.replace(/\/+$/, '') ?? '';
    const localPath = redmineBase && originalHref.startsWith(redmineBase)
      ? originalHref.slice(redmineBase.length)
      : originalHref;
    const issueLink = localPath.match(/^\/issues\/(\d+)(?:[?#].*)?$/);
    if (issueLink) link.href = `#/issues/${issueLink[1]}`;
    if (/^https?:\/\//i.test(link.href) && !link.dataset.issueId) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
  });
  if (issueLinks?.size) enrichIssueChips(template.content, issueLinks);
  const safe = DOMPurify.sanitize(template.innerHTML, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|\/|#)/i,
  });
  template.innerHTML = safe;
  template.content.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((link) => {
    const href = link.getAttribute('href') ?? '';
    if (!href.startsWith('#/issues/') && !href.startsWith('mailto:')) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
  });
  return template.innerHTML;
}

function MentionPopover({ user, anchor, onClose }: { user: { id: number; name: string }; anchor: DOMRect; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', close);
    window.addEventListener('scroll', onClose, true);
    return () => {
      document.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [onClose]);

  const width = 300;
  const left = Math.min(anchor.left, window.innerWidth - width - 12);
  const below = anchor.bottom + 300 < window.innerHeight;
  const style: CSSProperties = below
    ? { top: anchor.bottom + 6, left: Math.max(12, left) }
    : { bottom: window.innerHeight - anchor.top + 6, left: Math.max(12, left) };

  return createPortal(
    <div className="profile-pop mention-pop" ref={ref} style={style}>
      <ProfileCard user={user} />
    </div>,
    document.body,
  );
}

interface Props {
  text: string;
  issueId: number;
  attachments?: Attachment[];
  mentions?: Map<string, MentionUser>;
  issueLinks?: Map<number, IssueLink>;
  className?: string;
  onOpenIssue: (id: number) => void;
}

export function TextileContent({ text, issueId, attachments = [], mentions, issueLinks, className = '', onOpenIssue }: Props) {
  const html = useMemo(
    () => renderTextile(text, issueId, attachments, mentions, issueLinks),
    [attachments, issueId, text, mentions, issueLinks],
  );
  const [mention, setMention] = useState<{ user: { id: number; name: string }; anchor: DOMRect } | null>(null);

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const chip = target.closest<HTMLElement>('.mention');
    const userMatch = chip?.className.match(/mention-user-(\d+)/);
    if (chip && userMatch) {
      event.preventDefault();
      event.stopPropagation();
      setMention({
        user: { id: Number(userMatch[1]), name: chip.textContent?.replace(/^@/, '') ?? '' },
        anchor: chip.getBoundingClientRect(),
      });
      return;
    }
    const link = target.closest<HTMLAnchorElement>('a');
    if (!link) return;
    const issueLink = link.getAttribute('href')?.match(/^#\/issues\/(\d+)$/);
    const noteLink = link.getAttribute('href')?.match(/^#\/issues\/\d+\/note-(\d+)$/);
    if (link.dataset.issueId || issueLink) {
      event.preventDefault();
      onOpenIssue(Number(link.dataset.issueId || issueLink?.[1]));
    } else if (link.dataset.noteId || noteLink) {
      event.preventDefault();
      document.getElementById(`note-${link.dataset.noteId || noteLink?.[1]}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  return (
    <>
      <div className={`textile-content ${className}`} onClick={handleClick} dangerouslySetInnerHTML={{ __html: html }} />
      {mention && <MentionPopover user={mention.user} anchor={mention.anchor} onClose={() => setMention(null)} />}
    </>
  );
}
