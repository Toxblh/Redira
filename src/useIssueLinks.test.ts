import { describe, expect, it } from 'vitest';
import { extractIssueIds } from './useIssueLinks';

describe('extractIssueIds', () => {
  it('находит #123 и ##45', () => {
    expect(extractIssueIds('см. #123 и ##45').sort((a, b) => a - b)).toEqual([45, 123]);
  });

  it('не путает #note-5 с задачей', () => {
    expect(extractIssueIds('в #note-5 написано')).toEqual([]);
  });

  it('берёт номер задачи из #123-2', () => {
    expect(extractIssueIds('#123-2')).toEqual([123]);
  });

  it('игнорирует якоря в URL и html-сущности', () => {
    expect(extractIssueIds('http://x.dev/page#5 и &#39;')).toEqual([]);
  });

  it('дедуплицирует повторы', () => {
    expect(extractIssueIds('#7 и снова #7')).toEqual([7]);
  });
});
