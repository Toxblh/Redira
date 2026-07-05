import { useEffect, useMemo, useRef, useState } from 'react';
import type { Named, Priority } from '../types';
import { PriorityIcon } from './icons';

interface Props {
  priority: Named;
  priorities: Priority[];
  disabled?: boolean;
  onSelect: (priorityId: number) => void;
}

export function PrioritySelect({ priority, priorities, disabled, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const ordered = useMemo(() => [...priorities].reverse(), [priorities]);
  const unavailable = disabled || priorities.length === 0;

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    };
    document.addEventListener('mousedown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  return (
    <div className="priority-select" ref={ref}>
      <button
        type="button"
        className={`priority-trigger${open ? ' open' : ''}`}
        disabled={unavailable}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <PriorityIcon priority={priority} priorities={priorities} size={16} />
        <span>{priority.name}</span>
        <span className="priority-chevron" aria-hidden="true">⌄</span>
      </button>

      {open && (
        <div className="priority-menu" role="listbox" aria-label="Приоритет">
          {ordered.map((option) => {
            const selected = option.id === priority.id;
            return (
              <button
                type="button"
                role="option"
                aria-selected={selected}
                key={option.id}
                className={`priority-option${selected ? ' selected' : ''}`}
                onClick={() => {
                  setOpen(false);
                  if (!selected) onSelect(option.id);
                }}
              >
                <PriorityIcon priority={option} priorities={priorities} size={18} />
                <span>{option.name}</span>
                {selected && <span className="priority-check" aria-hidden="true">✓</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
