import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BlockNoteView } from '@blocknote/mantine';
import { useCreateBlockNote } from '@blocknote/react';
import { ru } from '@blocknote/core/locales';
import '@blocknote/core/fonts/inter.css';
import '@blocknote/mantine/style.css';
import type { WikiPage } from '../types';
import { saveWikiPage } from '../api';
import {
  bindSegments,
  complexTextileReasons,
  rebuildTextile,
  type BoundSegment,
} from '../textile-blocks';

interface Props {
  projectId: number;
  page: WikiPage;
  onSaved: (text: string) => void;
  onCancel: () => void;
}

function diffLines(before: string, after: string) {
  const a = before.split('\n');
  const b = after.split('\n');
  const same = new Set(a);
  const added = b.filter((line) => !same.has(line) && line.trim());
  const kept = new Set(b);
  const removed = a.filter((line) => !kept.has(line) && line.trim());
  return { added, removed };
}

export function WikiEditor({ projectId, page, onSaved, onCancel }: Props) {
  const reasons = useMemo(() => complexTextileReasons(page.text), [page.text]);
  const [mode, setMode] = useState<'wysiwyg' | 'source'>(reasons.length ? 'source' : 'wysiwyg');
  const [source, setSource] = useState(page.text);
  const [comments, setComments] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const bound = useRef<BoundSegment[]>([]);

  const editor = useCreateBlockNote({ dictionary: ru });

  // Разворачиваем страницу посегментно и запоминаем, какие блоки из какого сегмента выросли
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { bound: next, blocks } = await bindSegments(editor, page.text);
      if (cancelled) return;
      bound.current = next;
      if (blocks.length) editor.replaceBlocks(editor.document, blocks);
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [editor, page.text]);

  const buildTextile = useCallback(
    () => rebuildTextile(editor, bound.current, editor.document),
    [editor],
  );

  const onPreview = async () => {
    setError('');
    try {
      setPreview(mode === 'source' ? source : await buildTextile());
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const commit = async (text: string) => {
    setSaving(true);
    setError('');
    try {
      await saveWikiPage(projectId, page.title, {
        text,
        comments: comments.trim() || undefined,
        version: page.version,
      });
      onSaved(text);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };

  const changed = preview !== null ? diffLines(page.text, preview) : null;

  return (
    <div className="wiki-editor">
      <div className="wiki-editor-bar">
        <div className="wiki-mode">
          <button
            className={`btn-filter${mode === 'wysiwyg' ? ' active' : ''}`}
            onClick={() => setMode('wysiwyg')}
          >
            Редактор
          </button>
          <button
            className={`btn-filter${mode === 'source' ? ' active' : ''}`}
            onClick={async () => {
              // из WYSIWYG в исходник переносим ровно то, что уйдёт на сервер
              if (mode === 'wysiwyg' && ready) setSource(await buildTextile());
              setMode('source');
            }}
          >
            Исходник (Textile)
          </button>
        </div>
        <div className="wiki-editor-actions">
          <input
            className="wiki-comment"
            placeholder="Комментарий к правке…"
            value={comments}
            onChange={(e) => setComments(e.target.value)}
          />
          <button className="btn-secondary" onClick={onCancel} disabled={saving}>
            Отмена
          </button>
          <button className="btn-primary" onClick={onPreview} disabled={saving || !ready}>
            Проверить и сохранить
          </button>
        </div>
      </div>

      {reasons.length > 0 && (
        <div className="wiki-warn">
          ⚠ На странице есть {reasons.join(', ')} — блочный редактор не может перенести это без потерь,
          поэтому она открыта в исходнике. Переключиться в редактор можно, но проверьте диалог сохранения.
        </div>
      )}

      {error && <div className="readonly-note">⚠ {error}</div>}

      {mode === 'source' ? (
        <textarea
          className="wiki-source"
          value={source}
          onChange={(e) => setSource(e.target.value)}
          spellCheck={false}
        />
      ) : (
        <div className="wiki-wysiwyg">
          {!ready && <div className="loading">Готовлю редактор…</div>}
          <BlockNoteView editor={editor} theme="light" />
        </div>
      )}

      {preview !== null && (
        <div className="modal-backdrop" onClick={() => setPreview(null)}>
          <div className="modal wiki-diff" onClick={(e) => e.stopPropagation()}>
            <h2>Что уйдёт в Redmine</h2>
            {changed && !changed.added.length && !changed.removed.length ? (
              <p className="wiki-diff-empty">Изменений нет — сохранять нечего.</p>
            ) : (
              <div className="wiki-diff-body">
                {changed?.removed.map((line, i) => (
                  <div className="diff-line removed" key={`r${i}`}>− {line}</div>
                ))}
                {changed?.added.map((line, i) => (
                  <div className="diff-line added" key={`a${i}`}>+ {line}</div>
                ))}
              </div>
            )}
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setPreview(null)}>
                Назад
              </button>
              <button
                className="btn-primary"
                disabled={saving || (!changed?.added.length && !changed?.removed.length)}
                onClick={() => commit(preview)}
              >
                {saving ? 'Сохраняю…' : `Сохранить (v${page.version + 1})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
