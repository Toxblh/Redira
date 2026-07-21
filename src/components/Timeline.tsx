import { useMemo, useRef, useState, useEffect } from 'react';
import type { Issue, Version } from '../types';
import { statusKind } from '../api';
import { Avatar } from './Avatar';

/**
 * Диаграмма Ганта поверх уже загруженных задач. Отдельного gantt-эндпоинта в Redmine REST нет,
 * поэтому шкала строится из start_date/due_date, а вехи — из версий проекта.
 */

type Zoom = 'day' | 'week' | 'month';
const PX_PER_DAY: Record<Zoom, number> = { day: 26, week: 9, month: 3.6 };
const ZOOM_LABEL: Record<Zoom, string> = { day: 'Дни', week: 'Недели', month: 'Месяцы' };
const DAY = 86400 * 1000;
const ROW_H = 34;

function parseDate(value?: string | null): Date | null {
  if (!value) return null;
  const d = new Date(`${value}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function daysBetween(a: Date, b: Date): number {
  return Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / DAY);
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

interface Row {
  issue: Issue;
  start: Date;
  end: Date;
  depth: number;
}

/** Задачи без дат в Гант не попадают — показываем их отдельным списком, а не прячем молча. */
function buildRows(issues: Issue[]): { rows: Row[]; undated: Issue[] } {
  const dated = new Map<number, { issue: Issue; start: Date; end: Date }>();
  const undated: Issue[] = [];

  for (const issue of issues) {
    const start = parseDate(issue.start_date);
    const due = parseDate(issue.due_date);
    if (!start && !due) {
      undated.push(issue);
      continue;
    }
    // одна из дат может отсутствовать — тогда задача занимает один день
    const from = start ?? due!;
    const to = due ?? start!;
    dated.set(issue.id, { issue, start: from, end: to < from ? from : to });
  }

  // Дети идут под родителем, если родитель тоже на диаграмме
  const childrenOf = new Map<number, number[]>();
  const roots: number[] = [];
  for (const { issue } of dated.values()) {
    const parentId = issue.parent?.id;
    if (parentId && dated.has(parentId)) {
      childrenOf.set(parentId, [...(childrenOf.get(parentId) ?? []), issue.id]);
    } else {
      roots.push(issue.id);
    }
  }

  const rows: Row[] = [];
  const seen = new Set<number>();
  const walk = (id: number, depth: number) => {
    if (seen.has(id)) return;
    seen.add(id);
    const entry = dated.get(id)!;
    rows.push({ ...entry, depth });
    const kids = (childrenOf.get(id) ?? []).sort(
      (a, b) => dated.get(a)!.start.getTime() - dated.get(b)!.start.getTime(),
    );
    for (const kid of kids) walk(kid, depth + 1);
  };
  for (const id of roots.sort((a, b) => dated.get(a)!.start.getTime() - dated.get(b)!.start.getTime())) {
    walk(id, 0);
  }
  return { rows, undated };
}

interface Props {
  issues: Issue[];
  versions: Version[];
  onOpen: (issue: Issue) => void;
}

export function Timeline({ issues, versions, onOpen }: Props) {
  const [zoom, setZoom] = useState<Zoom>('week');
  const scrollRef = useRef<HTMLDivElement>(null);
  const namesRef = useRef<HTMLDivElement>(null);
  const { rows, undated } = useMemo(() => buildRows(issues), [issues]);

  const range = useMemo(() => {
    const today = startOfDay(new Date());
    if (!rows.length) return { from: addDays(today, -14), to: addDays(today, 30) };
    let min = rows[0].start;
    let max = rows[0].end;
    for (const row of rows) {
      if (row.start < min) min = row.start;
      if (row.end > max) max = row.end;
    }
    if (today < min) min = today;
    if (today > max) max = today;
    return { from: addDays(startOfDay(min), -3), to: addDays(startOfDay(max), 7) };
  }, [rows]);

  const pxPerDay = PX_PER_DAY[zoom];
  const totalDays = Math.max(1, daysBetween(range.from, range.to) + 1);
  const width = totalDays * pxPerDay;
  const todayOffset = daysBetween(range.from, new Date()) * pxPerDay;

  // При открытии подкручиваем к «сегодня», иначе на длинных проектах видно пустое начало
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollLeft = Math.max(0, todayOffset - el.clientWidth / 3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom]);

  const months = useMemo(() => {
    const out: { label: string; left: number; width: number }[] = [];
    let cursor = new Date(range.from.getFullYear(), range.from.getMonth(), 1);
    while (cursor <= range.to) {
      const next = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
      const from = cursor < range.from ? range.from : cursor;
      const to = next > range.to ? addDays(range.to, 1) : next;
      const left = daysBetween(range.from, from) * pxPerDay;
      out.push({
        label: cursor.toLocaleDateString('ru', { month: 'long', year: '2-digit' }),
        left,
        width: daysBetween(from, to) * pxPerDay,
      });
      cursor = next;
    }
    return out;
  }, [range, pxPerDay]);

  const ticks = useMemo(() => {
    const out: { left: number; label: string; weekend: boolean; major: boolean }[] = [];
    const step = zoom === 'day' ? 1 : zoom === 'week' ? 7 : 30;
    for (let i = 0; i < totalDays; i += step) {
      const date = addDays(range.from, i);
      const day = date.getDay();
      out.push({
        left: i * pxPerDay,
        label: zoom === 'day' ? String(date.getDate()) : zoom === 'week' ? `${date.getDate()}.${date.getMonth() + 1}` : '',
        weekend: zoom === 'day' && (day === 0 || day === 6),
        major: date.getDate() === 1,
      });
    }
    return out;
  }, [range, totalDays, pxPerDay, zoom]);

  const milestones = useMemo(
    () =>
      versions
        .map((version) => ({ version, date: parseDate(version.due_date) }))
        .filter((m): m is { version: Version; date: Date } => m.date !== null)
        .map((m) => ({ ...m, left: daysBetween(range.from, m.date) * pxPerDay }))
        .filter((m) => m.left >= 0 && m.left <= width),
    [versions, range, pxPerDay, width],
  );

  if (!rows.length && !undated.length) {
    return <div className="sidebar-empty">Нет задач для отображения.</div>;
  }

  return (
    <div className="timeline">
      <div className="timeline-toolbar">
        <div className="zoom-group">
          {(['day', 'week', 'month'] as Zoom[]).map((z) => (
            <button key={z} className={`btn-filter${zoom === z ? ' active' : ''}`} onClick={() => setZoom(z)}>
              {ZOOM_LABEL[z]}
            </button>
          ))}
        </div>
        <button
          className="btn-filter"
          onClick={() => {
            const el = scrollRef.current;
            if (el) el.scrollLeft = Math.max(0, todayOffset - el.clientWidth / 3);
          }}
        >
          Сегодня
        </button>
        <span className="timeline-hint">
          {rows.length} задач на шкале
          {undated.length > 0 && ` · ${undated.length} без дат`}
        </span>
      </div>

      <div className="timeline-grid">
        <div
          className="timeline-names"
          ref={namesRef}
          onWheel={(e) => {
            // колёсико над списком задач тоже крутит чарт (а он синхронит имена обратно)
            if (scrollRef.current) scrollRef.current.scrollTop += e.deltaY;
          }}
        >
          <div className="timeline-names-head">Задача</div>
          {rows.map((row) => (
            <button
              key={row.issue.id}
              className="timeline-name"
              style={{ paddingLeft: 10 + row.depth * 16, height: ROW_H }}
              onClick={() => onOpen(row.issue)}
              title={row.issue.subject}
            >
              <span className="timeline-id">#{row.issue.id}</span>
              <span className="timeline-subj">{row.issue.subject}</span>
            </button>
          ))}
        </div>

        <div
          className="timeline-scroll"
          ref={scrollRef}
          onScroll={(e) => {
            // левая колонка с задачами прокручивается вертикально вслед за чартом
            if (namesRef.current) namesRef.current.scrollTop = e.currentTarget.scrollTop;
          }}
        >
          <div className="timeline-canvas" style={{ width }}>
            <div className="timeline-head">
              <div className="timeline-months">
                {months.map((m) => (
                  <div key={m.label + m.left} className="timeline-month" style={{ left: m.left, width: m.width }}>
                    {m.label}
                  </div>
                ))}
              </div>
              <div className="timeline-ticks">
                {ticks.map((t) => (
                  <div
                    key={t.left}
                    className={`timeline-tick${t.weekend ? ' weekend' : ''}${t.major ? ' major' : ''}`}
                    style={{ left: t.left, width: pxPerDay * (zoom === 'day' ? 1 : zoom === 'week' ? 7 : 30) }}
                  >
                    {t.label}
                  </div>
                ))}
              </div>
            </div>

            <div className="timeline-body" style={{ height: rows.length * ROW_H }}>
              {ticks.map((t) => (
                <div
                  key={`g${t.left}`}
                  className={`timeline-gridline${t.weekend ? ' weekend' : ''}${t.major ? ' major' : ''}`}
                  style={{ left: t.left, width: t.weekend ? pxPerDay : undefined }}
                />
              ))}

              {todayOffset >= 0 && todayOffset <= width && (
                <div className="timeline-today" style={{ left: todayOffset }} />
              )}

              {milestones.map((m) => (
                <div key={m.version.id} className="timeline-milestone" style={{ left: m.left }} title={`${m.version.name} — ${m.date.toLocaleDateString('ru')}`}>
                  <span className="timeline-milestone-label">{m.version.name}</span>
                </div>
              ))}

              {rows.map((row, index) => {
                const left = daysBetween(range.from, row.start) * pxPerDay;
                const barWidth = Math.max(pxPerDay, (daysBetween(row.start, row.end) + 1) * pxPerDay);
                const kind = statusKind(row.issue.status.name, row.issue.status.is_closed);
                const overdue = !row.issue.status.is_closed && row.end < startOfDay(new Date());
                return (
                  <div
                    key={row.issue.id}
                    className={`timeline-bar ${kind}${overdue ? ' overdue' : ''}`}
                    style={{ left, width: barWidth, top: index * ROW_H + 6 }}
                    onClick={() => onOpen(row.issue)}
                    title={`#${row.issue.id} ${row.issue.subject}\n${row.issue.status.name} · ${row.issue.done_ratio}%\n${row.start.toLocaleDateString('ru')} — ${row.end.toLocaleDateString('ru')}`}
                  >
                    {row.issue.done_ratio > 0 && (
                      <div className="timeline-progress" style={{ width: `${row.issue.done_ratio}%` }} />
                    )}
                    <span className="timeline-bar-label">
                      {row.issue.assigned_to && (
                        <Avatar name={row.issue.assigned_to.name} userId={row.issue.assigned_to.id} size={18} />
                      )}
                      {row.issue.subject}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {undated.length > 0 && (
        <details className="timeline-undated">
          <summary>{undated.length} задач без дат начала и завершения</summary>
          <div className="timeline-undated-list">
            {undated.map((issue) => (
              <button key={issue.id} className="timeline-undated-item" onClick={() => onOpen(issue)}>
                <span className="timeline-id">#{issue.id}</span>
                {issue.subject}
              </button>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
