import { useState } from 'react';

const PALETTE = ['#da7657', '#6f7ac3', '#c96198', '#57a55a', '#4fade6', '#f16b3c', '#8f49de', '#0b875b', '#f89c1c', '#e13c3c'];

// пользователи, у которых точно нет фото — чтобы не долбить 404 при каждом рендере
const noPhoto = new Set<number>();

export function Avatar({ name, userId, size = 24 }: { name: string; userId?: number; size?: number }) {
  const [broken, setBroken] = useState(false);

  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  const bg = PALETTE[Math.abs(hash) % PALETTE.length];

  const showPhoto = userId !== undefined && !broken && !noPhoto.has(userId);

  return (
    <span
      className="avatar"
      title={name}
      style={{ width: size, height: size, background: bg, fontSize: size * 0.42 }}
    >
      {showPhoto ? (
        <img
          src={`/api/_avatar/${userId}?size=${Math.min(size * 2, 100)}`}
          alt={name}
          onError={() => {
            noPhoto.add(userId!);
            setBroken(true);
          }}
        />
      ) : (
        initials
      )}
    </span>
  );
}
