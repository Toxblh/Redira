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

// Действия над комментарием — в стиле Jira: тонкие штриховые иконки на currentColor
export function ReplyIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M6.5 4L3 7.3l3.5 3.3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3.4 7.3H9c2.2 0 3.6 1.4 3.6 3.5V12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function EditIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M10.6 3.1l2.3 2.3-7 7-3 .7.7-3 7-7z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M9.4 4.3l2.3 2.3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function TrashIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3.5 4.5h9M6.5 4.5V3.2h3v1.3M5 4.5l.6 8h4.8l.6-8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ShareIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="4" cy="8" r="1.7" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="11.5" cy="4" r="1.7" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="11.5" cy="12" r="1.7" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5.5 7.1l4.5-2.3M5.5 8.9l4.5 2.3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function LinkIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M6.5 9.5l3-3M7 4.6l.9-.9a2.6 2.6 0 013.7 3.7l-.9.9M9 11.4l-.9.9a2.6 2.6 0 01-3.7-3.7l.9-.9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function CheckCircleIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="7" fill="#4f9d33" />
      <path d="M4.7 8.2l2.1 2.1 4.3-4.4" stroke="#fff" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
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

export function ClipIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none">
      <path d="M14.5 6.5l-6 6a2.4 2.4 0 0 1-3.4-3.4l6.4-6.4a3.6 3.6 0 0 1 5.1 5.1l-6.6 6.6a4.8 4.8 0 0 1-6.8-6.8L9 2"
        stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

export function DashboardGlyph() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
      <rect x="3" y="3" width="7" height="9" rx="1.4" fill="currentColor" />
      <rect x="3" y="14" width="7" height="5" rx="1.4" fill="currentColor" />
      <rect x="12" y="3" width="7" height="5" rx="1.4" fill="currentColor" />
      <rect x="12" y="10" width="7" height="9" rx="1.4" fill="currentColor" />
    </svg>
  );
}

export function EyeGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none">
      <path d="M1.5 10S4.5 4.5 10 4.5 18.5 10 18.5 10 15.5 15.5 10 15.5 1.5 10 1.5 10Z" stroke="currentColor" strokeWidth="1.6" fill="none" />
      <circle cx="10" cy="10" r="2.4" fill="currentColor" />
    </svg>
  );
}

export function StarGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none">
      <path d="M10 1.8l2.5 5 5.6.8-4 4 .9 5.6-5-2.6-5 2.6.9-5.6-4-4 5.6-.8 2.5-5Z" fill="currentColor" />
    </svg>
  );
}
