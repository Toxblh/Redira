import { BlockNoteSchema, defaultInlineContentSpecs } from '@blocknote/core';
import { createReactInlineContentSpec } from '@blocknote/react';
import { wikiSlug } from '../api';

/**
 * Inline-элемент `[[вики-ссылка]]` для блочного редактора: подсвеченная «таблетка»,
 * по которой можно перейти на страницу (⌘/Ctrl+клик — перехватывается в WikiEditor).
 *
 * `content: 'none'` — узел неделимый: пользователь не редактирует его посимвольно,
 * а вставляет/удаляет целиком. Данные ссылки лежат в props (target — заголовок с
 * пробелами, label — необязательная подпись).
 */
export const WikiLink = createReactInlineContentSpec(
  {
    type: 'wikilink',
    propSchema: {
      target: { default: '' },
      label: { default: '' },
    },
    content: 'none',
  } as const,
  {
    render: ({ inlineContent }) => {
      const target = String(inlineContent.props.target ?? '');
      const label = String(inlineContent.props.label ?? '');
      const text = label || target;
      return (
        <a
          className="wikilink"
          href={`#/wiki/${wikiSlug(target)}`}
          // По этим атрибутам wikilink узнаётся при сериализации HTML → Textile
          data-wikilink-target={target}
          data-wikilink-label={label}
          title={`${target} — ⌘/Ctrl+клик, чтобы открыть`}
          contentEditable={false}
        >
          {text}
        </a>
      );
    },
  },
);

/** Схема редактора со всем дефолтным inline-контентом плюс наша вики-ссылка. */
export const wikiSchema = BlockNoteSchema.create({
  inlineContentSpecs: {
    ...defaultInlineContentSpecs,
    wikilink: WikiLink,
  },
});
