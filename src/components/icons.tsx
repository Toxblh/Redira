import type { Named, Priority } from '../types';

// Иконка типа задачи (трекера) в стиле Jira: bug / story / task / support
export function TrackerIcon({ tracker, size = 16 }: { tracker: Named; size?: number }) {
  const n = tracker.name.toLowerCase();
  let color = '#4fade6'; // task blue
  let glyph: 'task' | 'bug' | 'story' | 'support' = 'task';
  if (/(bug|ошибк|дефект|defect)/.test(n)) {
    color = '#e44d42';
    glyph = 'bug';
  } else if (/(feature|story|функц|улучшен|истори)/.test(n)) {
    color = '#65ba43';
    glyph = 'story';
  } else if (/(support|поддерж|вопрос|question)/.test(n)) {
    color = '#0052cc';
    glyph = 'support';
  }

  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-label={tracker.name}>
      <title>{tracker.name}</title>
      <rect width="16" height="16" rx="3" fill={color} />
      {glyph === 'bug' && <circle cx="8" cy="8" r="3.2" fill="#fff" />}
      {glyph === 'task' && (
        <path d="M4.5 8.2l2.4 2.4 4.6-4.8" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {glyph === 'story' && <path d="M5 4h6v8l-3-2.2L5 12V4z" fill="#fff" />}
      {glyph === 'support' && (
        <path d="M8 11.6v.1M8 9.6c0-1.4 2-1.3 2-3.1C10 5.4 9.1 4.6 8 4.6s-2 .8-2 1.9" stroke="#fff" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      )}
    </svg>
  );
}

// Приоритет: позиция относительно дефолтного определяет цвет/направление стрелки,
// работает с любыми названиями (Low/Normal/High или Низкий/Нормальный/Высокий)
export function PriorityIcon({
  priority,
  priorities,
  size = 16,
}: {
  priority: Named;
  priorities: Priority[];
  size?: number;
}) {
  const idx = priorities.findIndex((p) => p.id === priority.id);
  const defIdx = priorities.findIndex((p) => p.is_default);
  const delta = idx === -1 || defIdx === -1 ? 0 : idx - defIdx;

  let color = '#e97f33'; // default: medium orange
  let up = true;
  if (delta < 0) {
    color = '#2d8738';
    up = false;
  } else if (delta === 1) {
    color = '#e9494a';
  } else if (delta >= 2) {
    color = '#cd1317';
  }

  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-label={priority.name}>
      <title>{priority.name}</title>
      {up ? (
        <path d="M8 3.5l5 5.2h-3v3.8H6V8.7H3l5-5.2z" fill={color} />
      ) : (
        <path d="M8 12.5L3 7.3h3V3.5h4v3.8h3l-5 5.2z" fill={color} />
      )}
    </svg>
  );
}

export function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function BoardGlyph() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
      <rect x="3" y="4" width="4.6" height="14" rx="1" fill="currentColor" />
      <rect x="8.7" y="4" width="4.6" height="10" rx="1" fill="currentColor" />
      <rect x="14.4" y="4" width="4.6" height="12" rx="1" fill="currentColor" />
    </svg>
  );
}

export function UserGlyph() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
      <circle cx="11" cy="7.5" r="3.5" fill="currentColor" />
      <path d="M4 18.5c0-3.6 3.1-6 7-6s7 2.4 7 6" fill="currentColor" />
    </svg>
  );
}
