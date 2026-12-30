import type { BookDto, PageDto } from '@/api/types';
import {
  buildContinuousStream,
  computeStreamPageHeight,
  CONTINUOUS_DIVIDER_HEIGHT,
  CONTINUOUS_END_FOOTER_HEIGHT,
  type ContinuousBookSegment,
  findStreamIndexForBookPage,
  resolveActiveStreamPosition,
  shouldPreloadNextBook,
} from '@/reader/continuousStream';

function makeBook(id: string, number: number, pagesCount = 3): BookDto {
  return {
    id,
    seriesId: 'series-1',
    seriesTitle: 'Test Series',
    libraryId: 'lib-1',
    name: `Vol. ${number}`,
    url: `/books/${id}`,
    number,
    created: '2026-01-01T00:00:00Z',
    lastModified: '2026-01-01T00:00:00Z',
    fileLastModified: '2026-01-01T00:00:00Z',
    sizeBytes: 1000,
    size: '1 KB',
    media: {
      status: 'READY',
      mediaType: 'application/zip',
      pagesCount,
      comment: '',
    },
    metadata: {
      title: `Book ${number}`,
      summary: '',
      number: String(number),
      numberSort: number,
      releaseDate: null,
      authors: [],
      tags: [],
    },
    readProgress: null,
  };
}

function makePages(
  count: number,
  width: number | null = 1000,
  height: number | null = 1500
): PageDto[] {
  return Array.from({ length: count }, (_, idx) => ({
    number: idx + 1,
    fileName: `${String(idx + 1).padStart(3, '0')}.jpg`,
    mediaType: 'image/jpeg',
    width,
    height,
  }));
}

function makeSegment(
  id: string,
  num: number,
  pages: PageDto[]
): ContinuousBookSegment {
  return {
    book: makeBook(id, num, pages.length),
    pages,
    downloadedBook: null,
  };
}

describe('continuousStream', () => {
  test('computeStreamPageHeight calculates ratio heights and guards invalid dimensions', () => {
    expect(computeStreamPageHeight({ width: 1000, height: 1500 }, 400)).toBe(600);
    // Clamps very short wide pages to minimum 120px
    expect(computeStreamPageHeight({ width: 2400, height: 400 }, 400)).toBe(120);
    // Missing or zero dimensions fall back to width * 1.45 without dividing by zero
    expect(computeStreamPageHeight({ width: null, height: null }, 400)).toBe(580);
    expect(computeStreamPageHeight({ width: 0, height: 0 }, 400)).toBe(580);
    expect(computeStreamPageHeight({ width: -100, height: 500 }, 400)).toBe(580);
    // Invalid viewport width stays finite and positive
    expect(computeStreamPageHeight({ width: 1000, height: 1500 }, 0)).toBe(120);
    expect(computeStreamPageHeight({ width: 1000, height: 1500 }, Number.NaN)).toBe(120);
  });

  test('buildContinuousStream handles empty segments', () => {
    const stream = buildContinuousStream([], { width: 400 });
    expect(stream).toEqual({
      items: [],
      heights: [],
      offsets: [],
      totalHeight: 0,
    });
  });

  test('buildContinuousStream builds multi-book stream with dividers, end footer, and precomputed offsets', () => {
    const segA = makeSegment('b1', 1, makePages(2, 1000, 1500));
    const segB = makeSegment('b2', 2, [
      ...makePages(1, null, null),
      { number: 2, fileName: '002.jpg', mediaType: 'image/jpeg', width: 800, height: 1600 },
    ]);

    const stream = buildContinuousStream([segA, segB], {
      width: 400,
      isReadlist: true,
      hasNextBook: false,
      isLoadingNext: false,
      errorMessage: null,
    });

    expect(stream.items.map((item) => item.kind)).toEqual([
      'page',
      'page',
      'divider',
      'page',
      'page',
      'end',
    ]);

    expect(stream.heights).toEqual([
      600,
      600,
      CONTINUOUS_DIVIDER_HEIGHT,
      580,
      800,
      CONTINUOUS_END_FOOTER_HEIGHT,
    ]);

    expect(stream.offsets).toEqual([
      0,
      600,
      1200,
      1200 + 76,
      1200 + 76 + 580,
      1200 + 76 + 580 + 800,
    ]);

    expect(stream.totalHeight).toBe(600 + 600 + 76 + 580 + 800 + 96);

    const divider = stream.items[2];
    expect(divider.kind).toBe('divider');
    if (divider.kind === 'divider') {
      expect(divider.prevBookId).toBe('b1');
      expect(divider.nextBook.id).toBe('b2');
    }

    const end = stream.items[5];
    expect(end.kind).toBe('end');
    if (end.kind === 'end') {
      expect(end.lastBookId).toBe('b2');
      expect(end.isReadlist).toBe(true);
      expect(end.hasNextBook).toBe(false);
    }
  });

  test('buildContinuousStream handles 0-page books safely without invalid heights', () => {
    const segZero = makeSegment('b-empty', 1, []);
    const segNext = makeSegment('b2', 2, makePages(1, 1000, 1000));

    const onlyZero = buildContinuousStream([segZero], { width: 400 });
    expect(onlyZero.items).toHaveLength(1);
    expect(onlyZero.items[0].kind).toBe('end');
    expect(onlyZero.heights).toEqual([CONTINUOUS_END_FOOTER_HEIGHT]);

    const mixed = buildContinuousStream([segZero, segNext], { width: 400 });
    expect(mixed.items.map((i) => i.kind)).toEqual(['divider', 'page', 'end']);
    expect(mixed.heights.every((h) => Number.isFinite(h) && h > 0)).toBe(true);
  });

  test('findStreamIndexForBookPage locates exact pages and clamps out-of-range values', () => {
    const segA = makeSegment('b1', 1, makePages(3));
    const segB = makeSegment('b2', 2, makePages(2));
    const { items } = buildContinuousStream([segA, segB], { width: 400 });

    expect(findStreamIndexForBookPage(items, 'b1', 1)).toBe(0);
    expect(findStreamIndexForBookPage(items, 'b1', 3)).toBe(2);
    // Index 3 is divider
    expect(findStreamIndexForBookPage(items, 'b2', 1)).toBe(4);
    expect(findStreamIndexForBookPage(items, 'b2', 2)).toBe(5);

    // Out-of-range clamping per book
    expect(findStreamIndexForBookPage(items, 'b2', 0)).toBe(4);
    expect(findStreamIndexForBookPage(items, 'b1', 99)).toBe(2);

    // Missing book
    expect(findStreamIndexForBookPage(items, 'unknown', 1)).toBe(-1);
  });

  test('resolveActiveStreamPosition tracks topmost visible page and divider transitions', () => {
    const segA = makeSegment('b1', 1, makePages(2));
    const segB = makeSegment('b2', 2, makePages(2));
    const { items } = buildContinuousStream([segA, segB], { width: 400 });

    // Empty / non-viewable returns null
    expect(resolveActiveStreamPosition([])).toBeNull();
    expect(
      resolveActiveStreamPosition([{ item: items[0], index: 0, isViewable: false }])
    ).toBeNull();

    // Unsorted viewable tokens pick lowest index page
    expect(
      resolveActiveStreamPosition([
        { item: items[4], index: 4, isViewable: true },
        { item: items[1], index: 1, isViewable: true },
      ])
    ).toEqual({ bookId: 'b1', pageNumber: 2 });

    // Once Book A scrolls out, Book B page 1 becomes topmost
    expect(
      resolveActiveStreamPosition([
        { item: items[2], index: 2, isViewable: true }, // divider
        { item: items[3], index: 3, isViewable: true }, // b2 page 1
      ])
    ).toEqual({ bookId: 'b2', pageNumber: 1 });

    // Only divider visible falls back to nextBook page 1
    expect(
      resolveActiveStreamPosition([{ item: items[2], index: 2, isViewable: true }])
    ).toEqual({ bookId: 'b2', pageNumber: 1 });

    // Only end item visible returns null
    expect(
      resolveActiveStreamPosition([{ item: items[5], index: 5, isViewable: true }])
    ).toBeNull();
  });

  test('shouldPreloadNextBook triggers near end of last loaded book and guards edge cases', () => {
    const segA = makeSegment('b1', 1, makePages(20));
    const single = buildContinuousStream([segA], {
      width: 400,
      hasNextBook: true,
    });

    expect(
      shouldPreloadNextBook({
        items: single.items,
        activeBookId: 'b1',
        currentPage: 14,
        totalPages: 20,
      })
    ).toBe(false);

    expect(
      shouldPreloadNextBook({
        items: single.items,
        activeBookId: 'b1',
        currentPage: 15,
        totalPages: 20,
      })
    ).toBe(true);

    // Custom threshold
    expect(
      shouldPreloadNextBook({
        items: single.items,
        activeBookId: 'b1',
        currentPage: 18,
        totalPages: 20,
        thresholdPages: 2,
      })
    ).toBe(true);

    // Does not preload when already loading, errored, or no next book exists
    const loadingStream = buildContinuousStream([segA], {
      width: 400,
      hasNextBook: true,
      isLoadingNext: true,
    });
    expect(
      shouldPreloadNextBook({
        items: loadingStream.items,
        activeBookId: 'b1',
        currentPage: 19,
        totalPages: 20,
      })
    ).toBe(false);

    const noNextStream = buildContinuousStream([segA], {
      width: 400,
      hasNextBook: false,
    });
    expect(
      shouldPreloadNextBook({
        items: noNextStream.items,
        activeBookId: 'b1',
        currentPage: 20,
        totalPages: 20,
      })
    ).toBe(false);

    // Does not preload for earlier segment once next book is already appended
    const segB = makeSegment('b2', 2, makePages(20));
    const multi = buildContinuousStream([segA, segB], {
      width: 400,
      hasNextBook: true,
    });
    expect(
      shouldPreloadNextBook({
        items: multi.items,
        activeBookId: 'b1',
        currentPage: 20,
        totalPages: 20,
      })
    ).toBe(false);
    expect(
      shouldPreloadNextBook({
        items: multi.items,
        activeBookId: 'b2',
        currentPage: 16,
        totalPages: 20,
      })
    ).toBe(true);

    // 0-page book guard
    expect(
      shouldPreloadNextBook({
        items: single.items,
        activeBookId: 'b1',
        currentPage: 0,
        totalPages: 0,
      })
    ).toBe(false);
  });
});
