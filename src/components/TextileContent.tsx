import { useMemo, type MouseEvent } from 'react';
import DOMPurify from 'dompurify';
import textile from 'textile-js';
import { proxyUrl, REDMINE_URL } from '../api';
import type { Attachment } from '../types';

const ALLOWED_TAGS = [
  'p', 'br', 'strong', 'b', 'em', 'i', 'del', 'ins', 'sub', 'sup', 'code', 'pre', 'blockquote',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'a', 'img', 'span', 'acronym', 'cite',
];
const ALLOWED_ATTR = [
  'href', 'src', 'alt', 'title', 'target', 'rel', 'colspan', 'rowspan', 'start', 'id',
  'data-issue-id', 'data-note-id',
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function linkForToken(document: Document, token: string, issueId: number, attachments: Attachment[]): Node {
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
    link.href = proxyUrl(attachment.content_url);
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
  const login = token.replace(/^@|^user:/i, '');
  link.href = `${REDMINE_URL || location.origin}/users?name=${encodeURIComponent(login)}`;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function enrichTextLinks(root: DocumentFragment, issueId: number, attachments: Attachment[]): void {
  const attachmentPattern = attachments.length
    ? `|${attachments.map((item) => escapeRegExp(item.filename)).sort((a, b) => b.length - a.length).join('|')}`
    : '';
  const pattern = new RegExp(
    `(https?:\\/\\/[^\\s<>]+|[\\w.+-]+@[\\w.-]+\\.[a-z]{2,}|#note-\\d+|##?\\d+(?:-\\d+)?|@[a-z0-9_.-]+|user:[a-z0-9_.-]+${attachmentPattern})`,
    'gi',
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
      fragment.append(linkForToken(document, match[0], issueId, attachments));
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

export function renderTextile(text: string, issueId: number, attachments: Attachment[] = []): string {
  const template = document.createElement('template');
  template.innerHTML = textile(text, { breaks: true });
  enrichTextLinks(template.content, issueId, attachments);
  template.content.querySelectorAll<HTMLImageElement>('img[src]').forEach((image) => {
    const attachment = attachmentForUrl(image.getAttribute('src') ?? '', attachments);
    if (attachment) image.src = proxyUrl(attachment.content_url);
  });
  template.content.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((link) => {
    const originalHref = link.getAttribute('href') ?? '';
    const attachment = attachmentForUrl(originalHref, attachments);
    if (attachment) link.href = proxyUrl(attachment.content_url);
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

interface Props {
  text: string;
  issueId: number;
  attachments?: Attachment[];
  className?: string;
  onOpenIssue: (id: number) => void;
}

export function TextileContent({ text, issueId, attachments = [], className = '', onOpenIssue }: Props) {
  const html = useMemo(() => renderTextile(text, issueId, attachments), [attachments, issueId, text]);
  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a');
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
  return <div className={`textile-content ${className}`} onClick={handleClick} dangerouslySetInnerHTML={{ __html: html }} />;
}
