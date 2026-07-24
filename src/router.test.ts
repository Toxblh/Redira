import { describe, expect, it } from 'vitest';
import { buildHash, parseHash, type RouterState } from './router';

const roundtrip = (state: RouterState) => parseHash(buildHash(state));

describe('router', () => {
  it('«Для вас» по умолчанию', () => {
    expect(parseHash('')).toEqual({ route: { kind: 'mine' }, issueId: null, noteId: null });
    expect(parseHash('#/my').route).toEqual({ kind: 'mine' });
  });

  it('дашборд по #/dashboard', () => {
    expect(parseHash('#/dashboard').route).toEqual({ kind: 'dashboard' });
    expect(buildHash({ route: { kind: 'dashboard' }, issueId: null, noteId: null })).toBe('#/dashboard');
  });

  it('задача-оверлей поверх дашборда', () => {
    const s = parseHash('#/dashboard?issue=42');
    expect(s.route).toEqual({ kind: 'dashboard' });
    expect(s.issueId).toBe(42);
  });

  it('раздел проекта с под-адресом (вики-страница)', () => {
    const s = parseHash('#/projects/69/docs/Инструменты_вебмастера');
    expect(s.route).toEqual({ kind: 'project', projectId: 69, section: 'docs', sub: 'Инструменты_вебмастера' });
  });

  it('неизвестный раздел падает на доску', () => {
    expect(parseHash('#/projects/69/xxx').route).toMatchObject({ section: 'board' });
  });

  it('задача-оверлей поверх любого вида', () => {
    const s = parseHash('#/projects/69/files/366343?issue=245164&note=7');
    expect(s.route).toMatchObject({ section: 'files', sub: '366343' });
    expect(s.issueId).toBe(245164);
    expect(s.noteId).toBe(7);
  });

  it('легаси #/issues/123 открывает задачу над «Для вас»', () => {
    expect(parseHash('#/issues/123')).toEqual({ route: { kind: 'mine' }, issueId: 123, noteId: null });
    expect(parseHash('#/issues/123/note-5')).toEqual({ route: { kind: 'mine' }, issueId: 123, noteId: 5 });
  });

  it('цель (parent) по id', () => {
    expect(parseHash('#/parent/456').route).toEqual({ kind: 'parent', parentId: 456 });
  });

  it('build/parse — обратимы', () => {
    const cases: RouterState[] = [
      { route: { kind: 'dashboard' }, issueId: null, noteId: null },
      { route: { kind: 'mine' }, issueId: null, noteId: null },
      { route: { kind: 'parent', parentId: 9 }, issueId: 1, noteId: null },
      { route: { kind: 'project', projectId: 69, section: 'releases', sub: '45' }, issueId: null, noteId: null },
      { route: { kind: 'project', projectId: 69, section: 'docs', sub: 'Правила публикаций' }, issueId: 7, noteId: 3 },
    ];
    for (const c of cases) expect(roundtrip(c)).toEqual(c);
  });

  it('пробелы в под-адресе кодируются и декодируются', () => {
    const hash = buildHash({ route: { kind: 'project', projectId: 1, section: 'docs', sub: 'Некий план' }, issueId: null, noteId: null });
    expect(hash).toContain('%20');
    expect(parseHash(hash).route).toMatchObject({ sub: 'Некий план' });
  });
});
