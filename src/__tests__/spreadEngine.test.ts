import type { PageDto } from '@/api/types';
import {
  buildSpreads,
  findSpreadIndexForPage,
  getSyncPageForSpread,
  isWidePage,
} from '@/reader/spreadEngine';

function page(number: number, width = 1000, height = 1500): PageDto {
  return {
    number,
    fileName: `${String(number).padStart(3, '0')}.jpg`,
    mediaType: 'image/jpeg',
    width,
    height,
  };
}

describe('spreadEngine', () => {
  test('isWidePage detects landscape spreads and guards missing dimensions', () => {
    expect(isWidePage(page(1, 1000, 1500))).toBe(false);
    expect(isWidePage(page(2, 2400, 1500))).toBe(true);
    expect(isWidePage(page(3, 1150, 1000))).toBe(true);
    expect(isWidePage({ width: null, height: null })).toBe(false);
    expect(isWidePage({ width: 0, height: 1000 })).toBe(false);
  });

  test('single mode produces one page per spread', () => {
    const pages = [page(1), page(2), page(3)];
    const spreads = buildSpreads(pages, {
      mode: 'single',
      separateCover: true,
      direction: 'LTR',
    });

    expect(spreads).toHaveLength(3);
    expect(spreads.map((s) => s.pages.map((p) => p.number))).toEqual([[1], [2], [3]]);
  });

  test('double mode with separateCover keeps page 1 alone and pairs subsequent pages', () => {
    const pages = [page(1), page(2), page(3), page(4), page(5), page(6)];
    const spreads = buildSpreads(pages, {
      mode: 'double',
      separateCover: true,
      direction: 'LTR',
    });

    expect(spreads.map((s) => s.pages.map((p) => p.number))).toEqual([
      [1],
      [2, 3],
      [4, 5],
      [6],
    ]);
    expect(spreads[1].displayPages.map((p) => p.number)).toEqual([2, 3]);
  });

  test('double mode without separateCover pairs starting at page 1', () => {
    const pages = [page(1), page(2), page(3), page(4)];
    const spreads = buildSpreads(pages, {
      mode: 'double',
      separateCover: false,
      direction: 'LTR',
    });

    expect(spreads.map((s) => s.pages.map((p) => p.number))).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });

  test('double mode in RTL reverses displayPages while preserving logical order', () => {
    const pages = [page(1), page(2), page(3), page(4), page(5)];
    const spreads = buildSpreads(pages, {
      mode: 'double',
      separateCover: true,
      direction: 'RTL',
    });

    expect(spreads[0].displayPages.map((p) => p.number)).toEqual([1]);
    expect(spreads[1].pages.map((p) => p.number)).toEqual([2, 3]);
    expect(spreads[1].displayPages.map((p) => p.number)).toEqual([3, 2]);
    expect(spreads[2].displayPages.map((p) => p.number)).toEqual([5, 4]);
  });

  test('wide pages are never paired and preceding page stands alone', () => {
    const pages = [
      page(1), // cover
      page(2), // left alone because page 3 is wide
      page(3, 2200, 1400), // wide double-page spread
      page(4),
      page(5),
    ];
    const spreads = buildSpreads(pages, {
      mode: 'double',
      separateCover: true,
      direction: 'LTR',
    });

    expect(spreads.map((s) => s.pages.map((p) => p.number))).toEqual([
      [1],
      [2],
      [3],
      [4, 5],
    ]);
    expect(spreads[2].isWide).toBe(true);
    expect(spreads[1].isWide).toBe(false);
  });

  test('findSpreadIndexForPage and getSyncPageForSpread map accurately', () => {
    const pages = [page(1), page(2), page(3), page(4), page(5)];
    const spreads = buildSpreads(pages, {
      mode: 'double',
      separateCover: true,
      direction: 'RTL',
    });

    expect(findSpreadIndexForPage(spreads, 0)).toBe(0);
    expect(findSpreadIndexForPage(spreads, 1)).toBe(0);
    expect(findSpreadIndexForPage(spreads, 2)).toBe(1);
    expect(findSpreadIndexForPage(spreads, 3)).toBe(1);
    expect(findSpreadIndexForPage(spreads, 99)).toBe(2);

    // Sync reports highest page inside spread so resuming on phone doesn't repeat
    expect(getSyncPageForSpread(spreads[1])).toBe(3);
  });
});
