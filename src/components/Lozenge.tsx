import { useEffect, useRef, useState } from 'react';
import { statusKind } from '../api';
import type { IssueStatus } from '../types';

export function Lozenge({ status, arrow = false }: { status: IssueStatus; arrow?: boolean }) {
  const kind = statusKind(status.name, status.is_closed);
  return (
    <span className={`lozenge lz-${kind}`}>
      {status.name}
      {arrow && <span className="lz-arrow">▾</span>}
    </span>
  );
}

/** Выпадашка смены статуса в стиле Jira: кнопка-леденец, меню из леденцов */
export function LozengeSelect({
  status,
  options,
  disabled,
  onSelect,
}: {
  status: IssueStatus;
  options: IssueStatus[];
  disabled?: boolean;
  onSelect: (statusId: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const others = options.filter((s) => s.id !== status.id);
  const clickable = !disabled && others.length > 0;

  return (
    <div className="lz-select" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button
        className={`lz-btn${clickable ? '' : ' static'}`}
        onClick={() => clickable && setOpen(!open)}
        title={clickable ? 'Сменить статус' : 'Нет доступных переходов'}
      >
        <Lozenge status={status} arrow={clickable} />
      </button>
      {open && (
        <div className="lz-menu">
          {others.map((s) => (
            <button
              key={s.id}
              className="lz-item"
              onClick={() => {
                setOpen(false);
                onSelect(s.id);
              }}
            >
              <Lozenge status={s} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
