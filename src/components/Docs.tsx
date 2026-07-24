import { lazy, Suspense, useMemo, useState, type MouseEvent } from 'react';
import type { WikiPageSummary } from '../types';
import { fetchWikiIndex, fetchWikiPage, saveWikiPage } from '../api';
import { useSWR } from '../swr';
import { useIssueLinks } from '../useIssueLinks';
import { TextileContent } from './TextileContent';
import { Avatar } from './Avatar';

// Блочный редактор тянет за собой ProseMirror и Mantine — грузим только когда реально правят
const WikiEditor = lazy(() => import('./WikiEditor').then((m) => ({ default: m.WikiEditor })));

const HOUR = 3600 * 1000;

interface TreeNode {
  page: WikiPageSummary;
  children: TreeNode[];
}

function buildTree(pages: WikiPageSummary[]): TreeNode[] {
  const nodes = new Map<string, TreeNode>();
  for (const page of pages) nodes.set(page.title, { page, children: [] });
  const roots: TreeNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.page.parent ? nodes.get(node.page.parent.title) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const sort = (list: TreeNode[]) => {
    list.sort((a, b) => a.page.title.localeCompare(b.page.title, 'ru'));
    for (const item of list) sort(item.children);
  };
  sort(roots);
  return roots;
}

/** `[[Страница]]` и `[[Страница|Подпись]]` textile не знает — разворачиваем во внутренние ссылки. */
function linkifyWikiLinks(text: string): string {
  return text.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, label?: string) => {
    const title = target.trim();
    return `"${(label ?? title).trim()}":#/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
  });
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString('ru', { day: 'numeric', month: 'short', year: 'numeric' });
}

interface Props {
  projectId: number;
  /** Текущая вики-страница из URL (пусто — берём стартовую). */
  page: string | null;
  onSelectPage: (title: string) => void;
  canWrite: boolean;
  onOpenIssue: (id: number) => void;
}

export function Docs({ projectId, page: pageParam, onSelectPage, canWrite, onOpenIssue }: Props) {
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState('');
  const [createError, setCreateError] = useState('');
  const [filter, setFilter] = useState('');

  const indexSWR = useSWR(`wiki:${projectId}:index`, () => fetchWikiIndex(projectId), { maxAgeMs: HOUR });
  const pages = indexSWR.data ?? [];

  // Стартовая страница: из URL, иначе Wiki, иначе корневая, иначе первая по алфавиту
  const current = pageParam ?? pages.find((p) => p.title === 'Wiki')?.title ?? pages.find((p) => !p.parent)?.title ?? pages[0]?.title ?? null;

  const pageSWR = useSWR(
    current ? `wiki:${projectId}:page:${current}` : null,
    () => fetchWikiPage(projectId, current!),
  );
  const page = pageSWR.data;
  const issueLinks = useIssueLinks(page?.text ?? null);

  const tree = useMemo(() => buildTree(pages), [pages]);
  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return null;
    return pages.filter((p) => p.title.toLowerCase().includes(q)).slice(0, 40);
  }, [pages, filter]);

  const open = (next: string) => {
    setEditing(false);
    onSelectPage(next);
  };

  // Клик по [[вики-ссылке]] перехватываем до внутреннего обработчика TextileContent
  const onContentClick = (event: MouseEvent<HTMLDivElement>) => {
    const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="#/wiki/"]');
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    open(decodeURIComponent(link.getAttribute('href')!.slice('#/wiki/'.length)).replace(/_/g, ' '));
  };

  const createPage = async () => {
    const name = creating.trim();
    if (!name) return;
    setCreateError('');
    try {
      // без version — это создание; Redmine вернёт 403, если прав на вики нет
      await saveWikiPage(projectId, name, { text: `h1. ${name}\n\n` });
    } catch (e) {
      setCreateError((e as Error).message);
      return;
    }
    setCreating('');
    await indexSWR.revalidate();
    onSelectPage(name);
    setEditing(true);
  };

  const renderNode = (node: TreeNode, depth: number) => (
    <div key={node.page.title}>
      <button
        className={`wiki-tree-item${node.page.title === current ? ' active' : ''}`}
        style={{ paddingLeft: 8 + depth * 14 }}
        onClick={() => open(node.page.title)}
        title={node.page.title}
      >
        {node.page.title.replace(/_/g, ' ')}
      </button>
      {node.children.map((child) => renderNode(child, depth + 1))}
    </div>
  );

  return (
    <div className="docs">
      <aside className="wiki-tree">
        <input
          className="proj-filter"
          placeholder={`Поиск по страницам (${pages.length})…`}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        {filtered
          ? filtered.map((p) => (
              <button
                key={p.title}
                className={`wiki-tree-item${p.title === current ? ' active' : ''}`}
                onClick={() => open(p.title)}
              >
                {p.title.replace(/_/g, ' ')}
              </button>
            ))
          : tree.map((node) => renderNode(node, 0))}

        {!indexSWR.data && !indexSWR.error && <div className="loading">Загружаю…</div>}
        {indexSWR.error && <div className="sidebar-empty">Вики недоступна</div>}
        {filtered?.length === 0 && <div className="sidebar-empty">Не найдено</div>}

        {canWrite && (
          <div className="wiki-new">
            <input
              placeholder="Новая страница…"
              value={creating}
              onChange={(e) => setCreating(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && createPage()}
            />
            {createError && <div className="wiki-create-error">{createError}</div>}
          </div>
        )}
      </aside>

      <section className="wiki-page">
        {!current && indexSWR.fresh && <div className="sidebar-empty">В проекте пока нет вики-страниц.</div>}
        {current && !page && !pageSWR.error && <div className="loading">Загружаю страницу…</div>}
        {pageSWR.error && <div className="readonly-note">⚠ {pageSWR.error}</div>}

        {page && editing && (
          <Suspense fallback={<div className="loading">Загружаю редактор…</div>}>
            <WikiEditor
              projectId={projectId}
              page={page}
              wikiTitles={pages.map((p) => p.title)}
              onOpenWiki={open}
              onCancel={() => setEditing(false)}
              onSaved={(text) => {
                setEditing(false);
                pageSWR.mutate((cur) => (cur ? { ...cur, text, version: cur.version + 1 } : cur));
                pageSWR.revalidate();
                indexSWR.revalidate();
              }}
            />
          </Suspense>
        )}

        {page && !editing && (
          <>
            <div className="wiki-head">
              <div>
                <h2>{page.title.replace(/_/g, ' ')}</h2>
                <div className="wiki-meta">
                  {page.author && (
                    <>
                      <Avatar name={page.author.name} userId={page.author.id} size={20} />
                      {page.author.name}
                      <span className="sep">·</span>
                    </>
                  )}
                  v{page.version} · изменена {formatDate(page.updated_on)}
                </div>
              </div>
              {canWrite && (
                <button className="btn-primary" onClick={() => setEditing(true)}>
                  Редактировать
                </button>
              )}
            </div>
            <div onClickCapture={onContentClick}>
              <TextileContent
                text={linkifyWikiLinks(page.text)}
                issueId={0}
                attachments={page.attachments ?? []}
                issueLinks={issueLinks}
                className="wiki-body"
                onOpenIssue={onOpenIssue}
              />
            </div>
          </>
        )}
      </section>
    </div>
  );
}
