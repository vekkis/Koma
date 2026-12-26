import type { PageDto } from '@/api/types';

export const WIDE_PAGE_RATIO_THRESHOLD = 1.15;

export interface ReaderSpread {
  id: string;
  /** Pages in logical reading order (e.g. [p1] or [p1, p2]). */
  pages: PageDto[];
  /** Pages in visual left-to-right order (reversed for RTL). */
  displayPages: PageDto[];
  /** Lowest 1-based page number inside this spread. */
  minPage: number;
  /** Highest 1-based page number inside this spread. */
  maxPage: number;
  /** True when the spread holds a single landscape/wide double-page image. */
  isWide: boolean;
}

export interface BuildSpreadsOptions {
  mode: 'single' | 'double';
  separateCover: boolean;
  direction: 'LTR' | 'RTL';
}

export function isWidePage(page: Pick<PageDto, 'width' | 'height'>): boolean {
  if (!page.width || !page.height || page.width <= 0 || page.height <= 0) {
    return false;
  }
  return page.width / page.height >= WIDE_PAGE_RATIO_THRESHOLD;
}

function createSpread(pages: PageDto[], direction: 'LTR' | 'RTL'): ReaderSpread {
  const first = pages[0];
  const last = pages[pages.length - 1];
  const displayPages =
    pages.length === 2 && direction === 'RTL' ? [pages[1], pages[0]] : [...pages];

  return {
    id: pages.map((p) => p.number).join('-'),
    pages,
    displayPages,
    minPage: first.number,
    maxPage: last.number,
    isWide: pages.length === 1 && isWidePage(first),
  };
}

/**
 * Groups book pages into displayable spreads respecting single/double mode,
 * cover separation, automatic wide-page detection, and LTR/RTL ordering.
 */
export function buildSpreads(
  pages: PageDto[],
  options: BuildSpreadsOptions
): ReaderSpread[] {
  if (pages.length === 0) {
    return [];
  }

  if (options.mode === 'single') {
    return pages.map((page) => createSpread([page], options.direction));
  }

  const spreads: ReaderSpread[] = [];
  let index = 0;

  while (index < pages.length) {
    const current = pages[index];

    // Keep cover page alone when requested
    if (options.separateCover && index === 0) {
      spreads.push(createSpread([current], options.direction));
      index += 1;
      continue;
    }

    // Wide double-page spread always gets its own slot
    if (isWidePage(current)) {
      spreads.push(createSpread([current], options.direction));
      index += 1;
      continue;
    }

    const next = pages[index + 1];
    if (!next || isWidePage(next)) {
      spreads.push(createSpread([current], options.direction));
      index += 1;
      continue;
    }

    spreads.push(createSpread([current, next], options.direction));
    index += 2;
  }

  return spreads;
}

/**
 * Finds the spread index containing a given 1-based page number.
 * Safely clamps out-of-range page numbers to [0, spreads.length - 1].
 */
export function findSpreadIndexForPage(
  spreads: ReaderSpread[],
  pageNumber: number
): number {
  if (spreads.length === 0) {
    return 0;
  }
  if (pageNumber <= spreads[0].minPage) {
    return 0;
  }
  const found = spreads.findIndex(
    (spread) => pageNumber >= spread.minPage && pageNumber <= spread.maxPage
  );
  if (found >= 0) {
    return found;
  }
  return spreads.length - 1;
}

/**
 * Returns the page number reported to Komga when viewing a spread.
 * Uses maxPage so switching from tablet spread to phone never re-shows already viewed pages.
 */
export function getSyncPageForSpread(spread: ReaderSpread): number {
  return spread.maxPage;
}
