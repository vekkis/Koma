import type { BookDto, PageDto } from '@/api/types';
import type { DownloadedBookRecord } from '@/downloads/types';

export const CONTINUOUS_DIVIDER_HEIGHT = 76;
export const CONTINUOUS_END_FOOTER_HEIGHT = 96;
export const DEFAULT_PRELOAD_THRESHOLD_PAGES = 5;

export interface ContinuousBookSegment {
  book: BookDto;
  pages: PageDto[];
  downloadedBook: DownloadedBookRecord | null;
}

export type ContinuousStreamItem =
  | {
      kind: 'page';
      key: string;
      bookId: string;
      bookTitle: string;
      seriesTitle: string;
      page: PageDto;
      totalPages: number;
      downloadedBook: DownloadedBookRecord | null;
    }
  | {
      kind: 'divider';
      key: string;
      prevBookId: string;
      nextBook: BookDto;
    }
  | {
      kind: 'end';
      key: string;
      lastBookId: string;
      isReadlist: boolean;
      hasNextBook: boolean;
      isLoadingNext: boolean;
      errorMessage: string | null;
    };

export interface BuildContinuousStreamOptions {
  width: number;
  maxPageHeight?: number;
  isReadlist?: boolean;
  hasNextBook?: boolean;
  isLoadingNext?: boolean;
  errorMessage?: string | null;
}

export interface BuiltContinuousStream {
  items: ContinuousStreamItem[];
  heights: number[];
  offsets: number[];
  totalHeight: number;
}

export interface StreamViewToken {
  item: ContinuousStreamItem | null | undefined;
  index?: number | null;
  isViewable?: boolean;
}

export interface ActiveStreamPosition {
  bookId: string;
  pageNumber: number;
}

export interface ShouldPreloadNextBookParams {
  items: ContinuousStreamItem[];
  activeBookId: string;
  currentPage: number;
  totalPages: number;
  thresholdPages?: number;
}

export function computeStreamPageHeight(
  page: Pick<PageDto, 'width' | 'height'>,
  width: number,
  maxPageHeight?: number
): number {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 0;
  const hasDims =
    safeWidth > 0 &&
    typeof page.width === 'number' &&
    typeof page.height === 'number' &&
    Number.isFinite(page.width) &&
    Number.isFinite(page.height) &&
    page.width > 0 &&
    page.height > 0;

  const rawHeight =
    hasDims && page.width && page.height
      ? Math.max(120, Math.round(safeWidth * (page.height / page.width)))
      : Math.max(120, Math.round(safeWidth * 1.45));

  if (
    typeof maxPageHeight === 'number' &&
    Number.isFinite(maxPageHeight) &&
    maxPageHeight >= 120
  ) {
    return Math.min(rawHeight, Math.round(maxPageHeight));
  }
  return rawHeight;
}

export function buildContinuousStream(
  segments: ContinuousBookSegment[],
  options: BuildContinuousStreamOptions
): BuiltContinuousStream {
  if (segments.length === 0) {
    return { items: [], heights: [], offsets: [], totalHeight: 0 };
  }

  const items: ContinuousStreamItem[] = [];
  const heights: number[] = [];
  const offsets: number[] = [];
  let cursor = 0;

  const pushItem = (item: ContinuousStreamItem, height: number) => {
    items.push(item);
    heights.push(height);
    offsets.push(cursor);
    cursor += height;
  };

  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i];
    if (i > 0) {
      const prevSegment = segments[i - 1];
      pushItem(
        {
          kind: 'divider',
          key: `divider:${prevSegment.book.id}->${segment.book.id}`,
          prevBookId: prevSegment.book.id,
          nextBook: segment.book,
        },
        CONTINUOUS_DIVIDER_HEIGHT
      );
    }

    const totalPages = segment.pages.length;
    if (totalPages === 0) {
      continue;
    }

    const bookTitle = segment.book.metadata?.title || segment.book.name;
    const seriesTitle = segment.book.seriesTitle || '';

    for (const page of segment.pages) {
      const pageHeight = computeStreamPageHeight(
        page,
        options.width,
        options.maxPageHeight
      );
      pushItem(
        {
          kind: 'page',
          key: `page:${segment.book.id}:${page.number}`,
          bookId: segment.book.id,
          bookTitle,
          seriesTitle,
          page,
          totalPages,
          downloadedBook: segment.downloadedBook,
        },
        pageHeight
      );
    }
  }

  const lastSegment = segments[segments.length - 1];
  pushItem(
    {
      kind: 'end',
      key: `end:${lastSegment.book.id}`,
      lastBookId: lastSegment.book.id,
      isReadlist: Boolean(options.isReadlist),
      hasNextBook: Boolean(options.hasNextBook),
      isLoadingNext: Boolean(options.isLoadingNext),
      errorMessage: options.errorMessage ?? null,
    },
    CONTINUOUS_END_FOOTER_HEIGHT
  );

  return {
    items,
    heights,
    offsets,
    totalHeight: cursor,
  };
}

export function findStreamIndexForBookPage(
  items: ContinuousStreamItem[],
  bookId: string,
  pageNumber: number
): number {
  if (!bookId || items.length === 0) {
    return -1;
  }

  let firstBookIndex = -1;
  let lastBookIndex = -1;
  let closestLowerOrEqualIndex = -1;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (item.kind !== 'page' || item.bookId !== bookId) {
      continue;
    }
    if (firstBookIndex === -1) {
      firstBookIndex = i;
    }
    lastBookIndex = i;

    if (item.page.number === pageNumber) {
      return i;
    }
    if (item.page.number <= pageNumber) {
      closestLowerOrEqualIndex = i;
    }
  }

  if (firstBookIndex === -1) {
    return -1;
  }
  if (closestLowerOrEqualIndex !== -1) {
    return closestLowerOrEqualIndex;
  }
  if (pageNumber <= 1) {
    return firstBookIndex;
  }
  return firstBookIndex < lastBookIndex ? firstBookIndex : lastBookIndex;
}

export function resolveActiveStreamPosition(
  viewableItems: StreamViewToken[]
): ActiveStreamPosition | null {
  if (!viewableItems || viewableItems.length === 0) {
    return null;
  }

  const visible = viewableItems
    .filter((token): token is StreamViewToken & { item: ContinuousStreamItem } =>
      Boolean(token?.item) && token.isViewable !== false
    )
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

  for (const token of visible) {
    if (token.item.kind === 'page') {
      return {
        bookId: token.item.bookId,
        pageNumber: token.item.page.number,
      };
    }
  }

  for (const token of visible) {
    if (token.item.kind === 'divider') {
      return {
        bookId: token.item.nextBook.id,
        pageNumber: 1,
      };
    }
  }

  return null;
}

export function shouldPreloadNextBook({
  items,
  activeBookId,
  currentPage,
  totalPages,
  thresholdPages = DEFAULT_PRELOAD_THRESHOLD_PAGES,
}: ShouldPreloadNextBookParams): boolean {
  if (
    items.length === 0 ||
    !activeBookId ||
    !Number.isFinite(totalPages) ||
    !Number.isFinite(currentPage) ||
    totalPages <= 0 ||
    currentPage <= 0
  ) {
    return false;
  }

  let lastBookId: string | null = null;
  let endItem: Extract<ContinuousStreamItem, { kind: 'end' }> | null = null;

  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i];
    if (item.kind === 'end' && !endItem) {
      endItem = item;
    }
    if (!lastBookId) {
      if (item.kind === 'page') {
        lastBookId = item.bookId;
      } else if (item.kind === 'divider') {
        lastBookId = item.nextBook.id;
      } else if (item.kind === 'end') {
        lastBookId = item.lastBookId;
      }
    }
    if (lastBookId && endItem) {
      break;
    }
  }

  if (!lastBookId || activeBookId !== lastBookId) {
    return false;
  }

  if (endItem) {
    if (!endItem.hasNextBook || endItem.isLoadingNext || endItem.errorMessage !== null) {
      return false;
    }
  }

  const safeThreshold = Number.isFinite(thresholdPages)
    ? Math.max(0, thresholdPages)
    : DEFAULT_PRELOAD_THRESHOLD_PAGES;

  return totalPages - currentPage <= safeThreshold;
}
