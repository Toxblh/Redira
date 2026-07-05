import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Avatar } from './Avatar';
import type { MentionUser } from './TextileContent';

interface Props {
  value: string;
  onChange: (value: string) => void;
  users: MentionUser[];
  className?: string;
  placeholder?: string;
  rows?: number;
  autoFocus?: boolean;
  onFocus?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
}

// Ищем незавершённое @упоминание прямо перед курсором
function detectQuery(value: string, caret: number): { start: number; text: string } | null {
  const before = value.slice(0, caret);
  const match = before.match(/(?:^|[\s(>])@([\p{L}\p{N}_.-]*)$/u);
  if (!match) return null;
  return { start: caret - match[1].length - 1, text: match[1] };
}

export function MentionTextarea({ value, onChange, users, className, placeholder, rows, autoFocus, onFocus, onKeyDown }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [query, setQuery] = useState<{ start: number; text: string } | null>(null);
  const [active, setActive] = useState(0);
  const [placement, setPlacement] = useState<'up' | 'down'>('down');

  const matches = useMemo(() => {
    if (!query) return [];
    const q = query.text.toLowerCase();
    return users
      .filter((user) => !q
        || user.name.toLowerCase().includes(q)
        || user.login?.toLowerCase().includes(q)
        || user.email?.toLowerCase().includes(q))
      .slice(0, 8);
  }, [query, users]);

  const refresh = (next: string, caret: number) => {
    const q = detectQuery(next, caret);
    setQuery(q);
    setActive(0);
    if (q && ref.current) {
      const rect = ref.current.getBoundingClientRect();
      setPlacement(window.innerHeight - rect.bottom < 260 ? 'up' : 'down');
    }
  };

  const select = (user: MentionUser) => {
    const textarea = ref.current;
    if (!textarea || !query) return;
    const caret = textarea.selectionStart ?? value.length;
    const insert = `@${user.login ?? user.name.replace(/\s+/g, '')} `;
    const next = value.slice(0, query.start) + insert + value.slice(caret);
    onChange(next);
    setQuery(null);
    requestAnimationFrame(() => {
      const pos = query.start + insert.length;
      textarea.focus();
      textarea.setSelectionRange(pos, pos);
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (query && matches.length) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActive((index) => (index + 1) % matches.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActive((index) => (index - 1 + matches.length) % matches.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        select(matches[active]);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setQuery(null);
        return;
      }
    }
    onKeyDown?.(event);
  };

  return (
    <div className="mention-input">
      <textarea
        ref={ref}
        className={className}
        value={value}
        rows={rows}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onFocus={onFocus}
        onBlur={() => window.setTimeout(() => setQuery(null), 120)}
        onKeyDown={handleKeyDown}
        onChange={(event) => {
          onChange(event.target.value);
          refresh(event.target.value, event.target.selectionStart ?? event.target.value.length);
        }}
      />
      {query && matches.length > 0 && (
        <ul className={`mention-menu ${placement}`}>
          {matches.map((user, index) => (
            <li
              key={user.id}
              className={index === active ? 'active' : ''}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(event) => {
                event.preventDefault();
                select(user);
              }}
            >
              <Avatar name={user.name} userId={user.id} size={24} />
              <span className="mm-name">{user.name}</span>
              {user.login && <span className="mm-login">@{user.login}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
