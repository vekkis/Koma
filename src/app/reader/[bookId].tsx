import { NavigationBar } from 'expo-navigation-bar';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  type AppStateStatus,
  type LayoutChangeEvent,
  Platform,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';

import type { KomgaClient } from '@/api/komgaClient';
import type { BookDto, PageDto } from '@/api/types';
import { ErrorView, LoadingView } from '@/components/StateViews';
import { runAutoDownloadForSeries } from '@/downloads/autoDownload';
import { useDownloadStore } from '@/downloads/downloadManager';
import { downloadManager } from '@/downloads/downloadService';
import { isBookFullyDownloaded } from '@/downloads/localFirst';
import type { DownloadedBookRecord } from '@/downloads/types';
import {
  useBook,
  useBookPages,
  useKomgaClient,
  useSeries,
} from '@/hooks/useKomgaQueries';
import { t as translate, useTranslation } from '@/i18n';
import {
  BookPageTurnReader,
} from '@/reader/components/BookPageTurnReader';
import {
  ContinuousReader,
  type ContinuousReaderHandle,
} from '@/reader/components/ContinuousReader';
import { PagedReader, type PagedReaderHandle } from '@/reader/components/PagedReader';
import { ReaderHud } from '@/reader/components/ReaderHud';
import { ReaderSettingsSheet } from '@/reader/components/ReaderSettingsSheet';
import {
  WebtoonReader,
  type WebtoonReaderHandle,
} from '@/reader/components/WebtoonReader';
import {
  type ActiveStreamPosition,
  buildContinuousStream,
  type ContinuousBookSegment,
  shouldPreloadNextBook,
} from '@/reader/continuousStream';
import {
  clearPrefetchCacheForBook,
  prefetchLocalPages,
  prefetchSurroundingPages,
} from '@/reader/prefetchManager';
import {
  buildSpreads,
  getSyncPageForSpread,
  type ReaderSpread,
} from '@/reader/spreadEngine';
import { resolveTapAction } from '@/reader/tapZones';
import {
  resolveEffectiveAutoDownloadCount,
  resolveEffectiveReaderPrefs,
  useSettingsStore,
} from '@/store/settingsStore';
import { useSyncStore } from '@/sync/progressSyncManager';
import { progressSyncManager, queryClient } from '@/sync/syncService';
import { readerThemes } from '@/theme/colors';

export function getBookSortNumber(
  book: Pick<BookDto, 'number' | 'metadata'>
): number {
  const sortVal = book.metadata?.numberSort;
  if (typeof sortVal === 'number' && Number.isFinite(sortVal)) {
    return sortVal;
  }
  return Number.isFinite(book.number) ? book.number : 0;
}

export function resolveOfflineAdjacentBooks(
  downloadedBooks: Record<string, DownloadedBookRecord>,
  currentBook: Pick<BookDto, 'id' | 'seriesId' | 'number' | 'metadata'>
): { prevBook: BookDto | null; nextBook: BookDto | null } {
  const seriesDownloaded = Object.values(downloadedBooks)
    .filter(
      (rec) =>
        rec.seriesId === currentBook.seriesId && isBookFullyDownloaded(rec)
    )
    .sort((a, b) => {
      const diff =
        getBookSortNumber(a.bookSnapshot) - getBookSortNumber(b.bookSnapshot);
      if (diff !== 0) return diff;
      return a.bookNumber - b.bookNumber;
    });

  if (seriesDownloaded.length === 0) {
    return { prevBook: null, nextBook: null };
  }

  const currentIdx = seriesDownloaded.findIndex(
    (rec) => rec.bookId === currentBook.id
  );
  if (currentIdx !== -1) {
    return {
      prevBook:
        currentIdx > 0 ? seriesDownloaded[currentIdx - 1].bookSnapshot : null,
      nextBook:
        currentIdx < seriesDownloaded.length - 1
          ? seriesDownloaded[currentIdx + 1].bookSnapshot
          : null,
    };
  }

  const currentSort = getBookSortNumber(currentBook);
  let prevBook: BookDto | null = null;
  let nextBook: BookDto | null = null;
  for (const rec of seriesDownloaded) {
    const sort = getBookSortNumber(rec.bookSnapshot);
    if (sort < currentSort) {
      prevBook = rec.bookSnapshot;
    } else if (sort > currentSort && !nextBook) {
      nextBook = rec.bookSnapshot;
    }
  }

  return { prevBook, nextBook };
}

export async function resolveAdjacentBooks(params: {
  client: KomgaClient | null;
  book: Pick<BookDto, 'id' | 'seriesId' | 'number' | 'metadata'>;
  readlistId?: string;
  downloadedBooks: Record<string, DownloadedBookRecord>;
}): Promise<{ prevBook: BookDto | null; nextBook: BookDto | null }> {
  const { client, book, readlistId, downloadedBooks } = params;

  if (readlistId) {
    if (!client) {
      return { prevBook: null, nextBook: null };
    }
    const [prevBook, nextBook] = await Promise.all([
      client.getReadListPreviousBook(readlistId, book.id).catch(() => null),
      client.getReadListNextBook(readlistId, book.id).catch(() => null),
    ]);
    return { prevBook, nextBook };
  }

  const offline = resolveOfflineAdjacentBooks(downloadedBooks, book);
  if (!client) {
    return offline;
  }

  const [prevBook, nextBook] = await Promise.all([
    client.getPreviousBook(book.id).catch(() => offline.prevBook),
    client.getNextBook(book.id).catch(() => offline.nextBook),
  ]);
  return { prevBook, nextBook };
}

export default function ReaderScreen() {
  const { t } = useTranslation();
  const { bookId, readlistId } = useLocalSearchParams<{
    bookId: string;
    readlistId?: string;
  }>();
  const router = useRouter();
  const client = useKomgaClient();
  const windowDims = useWindowDimensions();

  const [viewport, setViewport] = useState<{ width: number; height: number }>(
    () => ({
      width: windowDims.width,
      height: windowDims.height,
    })
  );

  const handleRootLayout = useCallback((e: LayoutChangeEvent) => {
    const nextW = e.nativeEvent.layout.width;
    const nextH = e.nativeEvent.layout.height;
    if (nextW > 0 && nextH > 0) {
      setViewport((prev) =>
        prev.width === nextW && prev.height === nextH
          ? prev
          : { width: nextW, height: nextH }
      );
    }
  }, []);

  const width = viewport.width;
  const height = viewport.height;

  const settings = useSettingsStore();
  const downloadedBook = useDownloadStore((s) =>
    bookId ? s.books[bookId] ?? null : null
  );
  const isLocalBook = isBookFullyDownloaded(downloadedBook);

  const bookQuery = useBook(bookId, { alwaysFresh: true });
  // Skip fetching /pages over network when book is already downloaded locally
  const pagesQuery = useBookPages(bookId, { enabled: !isLocalBook });

  const [hudVisible, setHudVisible] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState<number | null>(null);
  const [activeBookId, setActiveBookId] = useState<string>(bookId ?? '');
  const [segments, setSegments] = useState<ContinuousBookSegment[]>([]);
  const [firstPrevBook, setFirstPrevBook] = useState<BookDto | null>(null);
  const [tailNextBook, setTailNextBook] = useState<BookDto | null>(null);
  const [isLoadingNext, setIsLoadingNext] = useState(false);
  const [nextBookError, setNextBookError] = useState<string | null>(null);

  const activeDownloadedBook = useDownloadStore((s) =>
    activeBookId ? s.books[activeBookId] ?? null : null
  );
  const isActiveLocalBook = isBookFullyDownloaded(activeDownloadedBook);

  const activeConflict = useSyncStore((s) =>
    activeBookId ? s.conflicts[activeBookId] ?? null : null
  );

  const pagedRef = useRef<PagedReaderHandle>(null);
  const webtoonRef = useRef<WebtoonReaderHandle>(null);
  const continuousRef = useRef<ContinuousReaderHandle>(null);

  const baseServerLastModifiedByBookRef = useRef<Record<string, string | null>>({});
  const currentPageRef = useRef<number>(1);
  const activeBookIdRef = useRef<string>(bookId ?? '');
  const activeTotalPagesRef = useRef<number>(0);
  const initializedBookRef = useRef<string | null>(null);
  const hasUserTurnedPageRef = useRef<boolean>(false);
  const autoDownloadTriggerRef = useRef<string | null>(null);
  const touchedBookIdsRef = useRef<Set<string>>(new Set());
  const loadedSegmentBookIdsRef = useRef<Set<string>>(new Set());
  const loadingNextBookIdRef = useRef<string | null>(null);
  const sessionKeyRef = useRef<string>(bookId ?? '');
  const streamMountTargetRef = useRef<{ bookId: string; page: number }>({
    bookId: bookId ?? '',
    page: 1,
  });
  const wasContinuousRef = useRef<boolean>(false);

  const book = bookQuery.data ?? downloadedBook?.bookSnapshot ?? undefined;
  // Prefer local pagesSnapshot first for downloaded books so array reference never churns mid-read
  const pages = useMemo(
    () =>
      isLocalBook && downloadedBook.pagesSnapshot.length > 0
        ? downloadedBook.pagesSnapshot
        : pagesQuery.data && pagesQuery.data.length > 0
          ? pagesQuery.data
          : downloadedBook?.pagesSnapshot ?? [],
    [isLocalBook, downloadedBook, pagesQuery.data]
  );

  // Reset per-route session state when switching directly to a sibling book
  useEffect(() => {
    const nextBookId = bookId ?? '';
    sessionKeyRef.current = nextBookId;
    initializedBookRef.current = null;
    hasUserTurnedPageRef.current = false;
    activeBookIdRef.current = nextBookId;
    loadingNextBookIdRef.current = null;
    baseServerLastModifiedByBookRef.current = {};
    touchedBookIdsRef.current = nextBookId ? new Set([nextBookId]) : new Set();
    loadedSegmentBookIdsRef.current = nextBookId
      ? new Set([nextBookId])
      : new Set();
    streamMountTargetRef.current = { bookId: nextBookId, page: 1 };
    setActiveBookId(nextBookId);
    setSegments([]);
    setFirstPrevBook(null);
    setTailNextBook(null);
    setIsLoadingNext(false);
    setNextBookError(null);
    setCurrentPage(null);
  }, [bookId]);

  // Seed/refresh segment[0] once the initial book and its pages are available
  useEffect(() => {
    if (!book || pages.length === 0) return;
    loadedSegmentBookIdsRef.current.add(book.id);
    setSegments((prev) => {
      if (prev.length === 0) {
        return [
          {
            book,
            pages,
            downloadedBook: isLocalBook ? downloadedBook : null,
          },
        ];
      }
      if (prev[0].book.id === book.id) {
        const nextDl = isLocalBook ? downloadedBook : null;
        if (
          prev[0].book === book &&
          prev[0].pages === pages &&
          prev[0].downloadedBook === nextDl
        ) {
          return prev;
        }
        const updated = [...prev];
        updated[0] = {
          book,
          pages,
          downloadedBook: nextDl,
        };
        return updated;
      }
      return prev;
    });
  }, [book, pages, isLocalBook, downloadedBook]);

  const effectiveSegments = useMemo<ContinuousBookSegment[]>(() => {
    if (!book || pages.length === 0) {
      return segments;
    }
    if (segments.length === 0) {
      return [
        {
          book,
          pages,
          downloadedBook: isLocalBook ? downloadedBook : null,
        },
      ];
    }
    return segments;
  }, [book, pages, segments, isLocalBook, downloadedBook]);

  const activeSegmentIndex = useMemo(
    () => effectiveSegments.findIndex((s) => s.book.id === activeBookId),
    [effectiveSegments, activeBookId]
  );

  const activeSegment =
    activeSegmentIndex >= 0 ? effectiveSegments[activeSegmentIndex] : null;
  const activeBook = activeSegment?.book ?? book;
  const activePages = activeSegment?.pages ?? pages;
  const activeTotalPages =
    activePages.length || activeBook?.media?.pagesCount || 0;
  activeTotalPagesRef.current = activeTotalPages;
  activeBookIdRef.current = activeBook?.id ?? bookId ?? '';

  const seriesQuery = useSeries(activeBook?.seriesId ?? book?.seriesId);

  const effectivePrefs = useMemo(
    () =>
      resolveEffectiveReaderPrefs(
        settings,
        activeBook?.seriesId ?? book?.seriesId,
        seriesQuery.data?.metadata?.readingDirection ??
          activeDownloadedBook?.seriesReadingDirection ??
          downloadedBook?.seriesReadingDirection
      ),
    [
      settings,
      activeBook?.seriesId,
      book?.seriesId,
      seriesQuery.data?.metadata?.readingDirection,
      activeDownloadedBook?.seriesReadingDirection,
      downloadedBook?.seriesReadingDirection,
    ]
  );

  const effectiveAutoDownloadCount = resolveEffectiveAutoDownloadCount(
    settings,
    activeBook?.seriesId ?? book?.seriesId
  );
  const seriesReadingDirection =
    seriesQuery.data?.metadata?.readingDirection ??
    activeDownloadedBook?.seriesReadingDirection ??
    downloadedBook?.seriesReadingDirection;

  const isContinuous = effectivePrefs.continuousScroll;
  const isWebtoon = effectivePrefs.direction === 'WEBTOON';
  const isRtl = effectivePrefs.direction === 'RTL';
  const theme = readerThemes[effectivePrefs.backgroundTheme];

  // Capture (activeBook.id, currentPage) when entering continuous mode so
  // mid-read toggling ON/OFF preserves exact position without jumping on appends
  if (isContinuous && !wasContinuousRef.current) {
    streamMountTargetRef.current = {
      bookId: activeBook?.id ?? bookId ?? '',
      page: currentPage ?? currentPageRef.current ?? 1,
    };
  }
  wasContinuousRef.current = isContinuous;

  // Automatically keep the next N unread books downloaded while reading activeBook
  useEffect(() => {
    const targetBookId = activeBook?.id;
    const targetSeriesId = activeBook?.seriesId;
    if (!targetSeriesId || !targetBookId || effectiveAutoDownloadCount <= 0) {
      return;
    }
    const key = `${targetBookId}:open:${effectiveAutoDownloadCount}`;
    if (autoDownloadTriggerRef.current === key) return;
    autoDownloadTriggerRef.current = key;
    void runAutoDownloadForSeries({
      seriesId: targetSeriesId,
      afterBookId: targetBookId,
      count: effectiveAutoDownloadCount,
      wifiOnly: settings.autoDownloadWifiOnly,
      seriesReadingDirection,
      client,
      downloadManager,
    });
  }, [
    activeBook?.id,
    activeBook?.seriesId,
    effectiveAutoDownloadCount,
    settings.autoDownloadWifiOnly,
    seriesReadingDirection,
    client,
  ]);

  const isTabletLandscape = width > height && width >= 768;
  const effectiveSpreadMode: 'single' | 'double' =
    effectivePrefs.spreadMode === 'auto'
      ? isTabletLandscape
        ? 'double'
        : 'single'
      : effectivePrefs.spreadMode;

  const spreads = useMemo(() => {
    if (isContinuous || isWebtoon) return [];
    return buildSpreads(activePages, {
      mode: effectiveSpreadMode,
      separateCover: effectivePrefs.separateCover,
      direction: isRtl ? 'RTL' : 'LTR',
    });
  }, [
    activePages,
    isContinuous,
    isWebtoon,
    effectiveSpreadMode,
    effectivePrefs.separateCover,
    isRtl,
  ]);

  const flushAllTouchedBooks = useCallback(async () => {
    const ids = new Set<string>(touchedBookIdsRef.current);
    if (activeBookIdRef.current) {
      ids.add(activeBookIdRef.current);
    }
    await downloadManager.flushPersist();
    await Promise.all(
      Array.from(ids).map((id) =>
        progressSyncManager.flushBookNow(id, { isBookOpen: false })
      )
    );
  }, []);

  // Register open book with sync manager and flush all touched books on exit / background
  useEffect(() => {
    if (!bookId) return;
    progressSyncManager.setOpenBookId(activeBookIdRef.current || bookId);

    const handleAppState = (state: AppStateStatus) => {
      if (state === 'background' || state === 'inactive') {
        void flushAllTouchedBooks();
      } else if (state === 'active' && client) {
        const openId = activeBookIdRef.current || bookId;
        const openTotal = activeTotalPagesRef.current;
        void client
          .getBook(openId)
          .then((fresh) => {
            if (!fresh.readProgress) return;
            const conflict = progressSyncManager.detectRemoteProgressChange({
              bookId: openId,
              currentLocalPage: currentPageRef.current,
              currentLocalCompleted:
                openTotal > 0 && currentPageRef.current >= openTotal,
              lastKnownServerLastModified:
                baseServerLastModifiedByBookRef.current[openId] ?? null,
              serverPage: fresh.readProgress.page,
              serverCompleted: fresh.readProgress.completed,
              serverLastModified: fresh.readProgress.lastModified,
            });
            if (!conflict) {
              baseServerLastModifiedByBookRef.current[openId] =
                fresh.readProgress.lastModified;
            }
          })
          .catch(() => {
            // offline resume is fine
          });
      }
    };

    const sub = AppState.addEventListener('change', handleAppState);

    return () => {
      sub.remove();
      void flushAllTouchedBooks();
      progressSyncManager.setOpenBookId(null);
      const cacheIds = new Set<string>(loadedSegmentBookIdsRef.current);
      cacheIds.add(bookId);
      for (const id of cacheIds) {
        clearPrefetchCacheForBook(id);
      }
      void queryClient.invalidateQueries({ queryKey: ['keepReading'] });
      void queryClient.invalidateQueries({ queryKey: ['onDeck'] });
    };
  }, [bookId, client, flushAllTouchedBooks]);

  // Toggle Android navigation bar visibility with HUD or settings modal state
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    try {
      NavigationBar.setHidden(!(hudVisible || settingsOpen));
    } catch {
      // ignore unsupported environments
    }
    return () => {
      try {
        NavigationBar.setHidden(false);
      } catch {
        // ignore unsupported environments
      }
    };
  }, [hudVisible, settingsOpen]);

  // Fetch previous book for initial segment (or activeBook in single mode)
  useEffect(() => {
    const firstBook = effectiveSegments[0]?.book ?? book;
    if (!firstBook) return;
    let active = true;
    void resolveAdjacentBooks({
      client,
      book: firstBook,
      readlistId,
      downloadedBooks: useDownloadStore.getState().books,
    }).then(({ prevBook }) => {
      if (!active) return;
      setFirstPrevBook(prevBook);
    });
    return () => {
      active = false;
    };
  }, [client, book, effectiveSegments, readlistId]);

  // Fetch next book for the tail segment of the stream (or activeBook in single mode)
  const tailBook =
    effectiveSegments.length > 0
      ? effectiveSegments[effectiveSegments.length - 1].book
      : book;

  useEffect(() => {
    if (!tailBook) {
      setTailNextBook(null);
      return;
    }
    let active = true;
    setNextBookError(null);
    void resolveAdjacentBooks({
      client,
      book: tailBook,
      readlistId,
      downloadedBooks: useDownloadStore.getState().books,
    }).then(({ nextBook }) => {
      if (!active) return;
      setTailNextBook(nextBook);
    });
    return () => {
      active = false;
    };
  }, [client, tailBook, readlistId]);

  const activePrevBook =
    activeSegmentIndex > 0
      ? effectiveSegments[activeSegmentIndex - 1].book
      : firstPrevBook;
  const activeNextBook =
    activeSegmentIndex >= 0 && activeSegmentIndex < effectiveSegments.length - 1
      ? effectiveSegments[activeSegmentIndex + 1].book
      : tailNextBook;

  // Initialize starting page from pending offline progress or fresh Komga server state
  useEffect(() => {
    if (!book || !bookId || initializedBookRef.current === bookId) return;
    initializedBookRef.current = bookId;
    touchedBookIdsRef.current.add(bookId);
    loadedSegmentBookIdsRef.current.add(bookId);

    const pending = progressSyncManager.getPendingForBook(bookId);
    const serverProgress = book.readProgress;
    baseServerLastModifiedByBookRef.current[bookId] =
      serverProgress?.lastModified ?? null;
    progressSyncManager.recordKnownServerState(bookId, serverProgress);

    let startPage = 1;
    if (pending) {
      startPage = pending.page;
      if (
        pending.wasOffline &&
        serverProgress &&
        serverProgress.lastModified !== pending.baseServerLastModified &&
        (serverProgress.page !== pending.page ||
          serverProgress.completed !== pending.completed)
      ) {
        progressSyncManager.detectRemoteProgressChange({
          bookId,
          currentLocalPage: pending.page,
          currentLocalCompleted: pending.completed,
          lastKnownServerLastModified: pending.baseServerLastModified,
          serverPage: serverProgress.page,
          serverCompleted: serverProgress.completed,
          serverLastModified: serverProgress.lastModified,
        });
      }
    } else if (serverProgress) {
      startPage = serverProgress.completed ? 1 : Math.max(1, serverProgress.page);
    }

    currentPageRef.current = startPage;
    streamMountTargetRef.current = { bookId, page: startPage };
    setCurrentPage(startPage);
  }, [book, bookId]);

  // If a downloaded book opened immediately from local snapshot and fresh server
  // progress arrives before the user turns a page, sync silently without warning.
  useEffect(() => {
    const freshProgress = bookQuery.data?.readProgress;
    if (
      !bookId ||
      !freshProgress ||
      hasUserTurnedPageRef.current ||
      initializedBookRef.current !== bookId ||
      activeBookIdRef.current !== bookId
    ) {
      return;
    }
    if (progressSyncManager.getPendingForBook(bookId)) {
      return;
    }
    baseServerLastModifiedByBookRef.current[bookId] = freshProgress.lastModified;
    progressSyncManager.recordKnownServerState(bookId, freshProgress);
    const targetPage = freshProgress.completed ? 1 : Math.max(1, freshProgress.page);
    if (targetPage !== currentPageRef.current) {
      currentPageRef.current = targetPage;
      streamMountTargetRef.current = { bookId, page: targetPage };
      setCurrentPage(targetPage);
      if (isContinuous) {
        continuousRef.current?.goToBookPage(bookId, targetPage, false);
      } else if (isWebtoon) {
        webtoonRef.current?.goToPage(targetPage, false);
      } else {
        pagedRef.current?.goToPage(targetPage, false);
      }
    }
  }, [bookQuery.data, bookId, isContinuous, isWebtoon]);

  // Pre-decode local file:// pages into RAM when downloaded, or prefetch remote pages
  useEffect(() => {
    if (!activeBook?.id || !currentPage || activeTotalPages <= 0) return;
    if (isActiveLocalBook && activeDownloadedBook) {
      void prefetchLocalPages({
        bookId: activeBook.id,
        pageUris: activeDownloadedBook.pageUris,
        currentPage,
        totalPages: activeTotalPages,
        ahead: 4,
        behind: 2,
      });
      return;
    }
    if (!client) return;
    void prefetchSurroundingPages({
      client,
      bookId: activeBook.id,
      currentPage,
      totalPages: activeTotalPages,
      wifiAhead: settings.prefetchWifiCount,
      cellularAhead: settings.prefetchCellularCount,
    });
  }, [
    client,
    activeBook?.id,
    currentPage,
    activeTotalPages,
    isActiveLocalBook,
    activeDownloadedBook,
    settings.prefetchWifiCount,
    settings.prefetchCellularCount,
  ]);

  // Pre-warm Book B's initial pages (1..ahead) when Book A is <= 4 pages from end
  useEffect(() => {
    if (!isContinuous || !currentPage || activeTotalPages <= 0) return;
    if (activeSegmentIndex < 0 || activeSegmentIndex >= effectiveSegments.length - 1) {
      return;
    }
    if (activeTotalPages - currentPage > 4) {
      return;
    }

    const nextSeg = effectiveSegments[activeSegmentIndex + 1];
    const nextTotal = nextSeg.pages.length;
    if (nextTotal <= 0) return;

    const nextDl =
      useDownloadStore.getState().books[nextSeg.book.id] ?? nextSeg.downloadedBook;
    if (isBookFullyDownloaded(nextDl)) {
      void prefetchLocalPages({
        bookId: nextSeg.book.id,
        pageUris: nextDl.pageUris,
        currentPage: 0,
        totalPages: nextTotal,
        ahead: 4,
        behind: 0,
      });
      return;
    }

    if (!client) return;
    void prefetchSurroundingPages({
      client,
      bookId: nextSeg.book.id,
      currentPage: 0,
      totalPages: nextTotal,
      wifiAhead: settings.prefetchWifiCount,
      cellularAhead: settings.prefetchCellularCount,
    });
  }, [
    isContinuous,
    currentPage,
    activeTotalPages,
    activeSegmentIndex,
    effectiveSegments,
    client,
    settings.prefetchWifiCount,
    settings.prefetchCellularCount,
  ]);

  const loadNextBookSegment = useCallback(
    async (targetBook: BookDto | null) => {
      if (!targetBook) return;
      if (loadingNextBookIdRef.current === targetBook.id) return;
      if (effectiveSegments.some((s) => s.book.id === targetBook.id)) return;

      const sessionAtStart = sessionKeyRef.current;
      loadingNextBookIdRef.current = targetBook.id;
      setIsLoadingNext(true);
      setNextBookError(null);

      try {
        const dl = useDownloadStore.getState().books[targetBook.id] ?? null;
        const localReady = isBookFullyDownloaded(dl);
        let nextPages: PageDto[];

        if (localReady && dl.pagesSnapshot.length > 0) {
          nextPages = dl.pagesSnapshot;
        } else {
          if (!client) {
            throw new Error(translate('reader.offlineNextBookError'));
          }
          nextPages = await queryClient.fetchQuery({
            queryKey: ['bookPages', targetBook.id],
            queryFn: () => client.getBookPages(targetBook.id),
            staleTime: 10 * 60_000,
          });
        }

        if (sessionKeyRef.current !== sessionAtStart) {
          return;
        }

        baseServerLastModifiedByBookRef.current[targetBook.id] =
          targetBook.readProgress?.lastModified ?? null;
        progressSyncManager.recordKnownServerState(
          targetBook.id,
          targetBook.readProgress
        );
        loadedSegmentBookIdsRef.current.add(targetBook.id);

        setSegments((prev) => {
          if (prev.some((s) => s.book.id === targetBook.id)) {
            return prev;
          }
          const base =
            prev.length === 0 && book && pages.length > 0
              ? [
                  {
                    book,
                    pages,
                    downloadedBook: isLocalBook ? downloadedBook : null,
                  },
                ]
              : prev;
          return [
            ...base,
            {
              book: targetBook,
              pages: nextPages,
              downloadedBook: localReady ? dl : null,
            },
          ];
        });
      } catch (err) {
        if (sessionKeyRef.current === sessionAtStart) {
          setNextBookError(
            err instanceof Error
              ? err.message
              : translate('reader.nextBookError')
          );
        }
      } finally {
        if (loadingNextBookIdRef.current === targetBook.id) {
          loadingNextBookIdRef.current = null;
        }
        if (sessionKeyRef.current === sessionAtStart) {
          setIsLoadingNext(false);
        }
      }
    },
    [book, client, downloadedBook, effectiveSegments, isLocalBook, pages]
  );

  // Compute stream items snapshot for shouldPreloadNextBook check
  const preloadCheckStream = useMemo(() => {
    if (!isContinuous || effectiveSegments.length === 0) return null;
    return buildContinuousStream(effectiveSegments, {
      width: width > 0 ? width : 400,
      isReadlist: Boolean(readlistId),
      hasNextBook: Boolean(tailNextBook),
      isLoadingNext,
      errorMessage: nextBookError,
    });
  }, [
    isContinuous,
    effectiveSegments,
    width,
    readlistId,
    tailNextBook,
    isLoadingNext,
    nextBookError,
  ]);

  // Preload & append nextBook when approaching the end of the tail segment
  useEffect(() => {
    if (
      !isContinuous ||
      !preloadCheckStream ||
      !tailNextBook ||
      !activeBook?.id ||
      currentPage === null
    ) {
      return;
    }

    const isEmptyActiveTail =
      activeTotalPages <= 0 &&
      tailBook?.id === activeBook.id &&
      !isLoadingNext &&
      nextBookError === null;

    if (
      isEmptyActiveTail ||
      (activeTotalPages > 0 &&
        shouldPreloadNextBook({
          items: preloadCheckStream.items,
          activeBookId: activeBook.id,
          currentPage,
          totalPages: activeTotalPages,
          thresholdPages: 5,
        }))
    ) {
      void loadNextBookSegment(tailNextBook);
    }
  }, [
    isContinuous,
    preloadCheckStream,
    tailNextBook,
    tailBook?.id,
    activeBook?.id,
    currentPage,
    activeTotalPages,
    isLoadingNext,
    nextBookError,
    loadNextBookSegment,
  ]);

  const reportProgressForBook = useCallback(
    (targetBook: BookDto, targetTotalPages: number, pageNumber: number) => {
      if (!targetBook.id || targetTotalPages <= 0) return;
      hasUserTurnedPageRef.current = true;
      touchedBookIdsRef.current.add(targetBook.id);

      const clamped = Math.max(1, Math.min(targetTotalPages, pageNumber));
      currentPageRef.current = clamped;
      setCurrentPage(clamped);

      const completed = clamped >= targetTotalPages;
      void downloadManager.updateBookReadProgress(
        targetBook.id,
        clamped,
        completed
      );
      void progressSyncManager.enqueueProgress({
        bookId: targetBook.id,
        page: clamped,
        completed,
        baseServerLastModified:
          baseServerLastModifiedByBookRef.current[targetBook.id] ?? null,
      });

      if (completed) {
        void progressSyncManager.flushBookNow(targetBook.id, {
          isBookOpen: activeBookIdRef.current === targetBook.id,
        });
        if (targetBook.seriesId && effectiveAutoDownloadCount > 0) {
          const doneKey = `${targetBook.id}:done:${effectiveAutoDownloadCount}`;
          if (autoDownloadTriggerRef.current !== doneKey) {
            autoDownloadTriggerRef.current = doneKey;
            void runAutoDownloadForSeries({
              seriesId: targetBook.seriesId,
              afterBookId: targetBook.id,
              count: effectiveAutoDownloadCount,
              wifiOnly: settings.autoDownloadWifiOnly,
              seriesReadingDirection,
              client,
              downloadManager,
            });
          }
        }
      }
    },
    [
      effectiveAutoDownloadCount,
      settings.autoDownloadWifiOnly,
      seriesReadingDirection,
      client,
    ]
  );

  const reportPageProgress = useCallback(
    (pageNumber: number) => {
      if (!activeBook) return;
      reportProgressForBook(activeBook, activeTotalPages, pageNumber);
    },
    [activeBook, activeTotalPages, reportProgressForBook]
  );

  const handleContinuousPositionChange = useCallback(
    (pos: ActiveStreamPosition) => {
      const targetSeg = effectiveSegments.find((s) => s.book.id === pos.bookId);
      if (!targetSeg) return;

      touchedBookIdsRef.current.add(pos.bookId);
      const prevBookId = activeBookIdRef.current;

      if (pos.bookId !== prevBookId) {
        const prevIdx = effectiveSegments.findIndex(
          (s) => s.book.id === prevBookId
        );
        const nextIdx = effectiveSegments.findIndex(
          (s) => s.book.id === pos.bookId
        );

        if (prevIdx !== -1 && nextIdx > prevIdx) {
          for (let i = prevIdx; i < nextIdx; i += 1) {
            const passedSeg = effectiveSegments[i];
            const passedTotal =
              passedSeg.pages.length || passedSeg.book.media?.pagesCount || 0;
            if (passedTotal > 0) {
              touchedBookIdsRef.current.add(passedSeg.book.id);
              void downloadManager.updateBookReadProgress(
                passedSeg.book.id,
                passedTotal,
                true
              );
              void progressSyncManager.enqueueProgress({
                bookId: passedSeg.book.id,
                page: passedTotal,
                completed: true,
                baseServerLastModified:
                  baseServerLastModifiedByBookRef.current[passedSeg.book.id] ??
                  null,
              });
              void progressSyncManager.flushBookNow(passedSeg.book.id, {
                isBookOpen: false,
              });
            }
          }
        } else if (prevBookId) {
          void progressSyncManager.flushBookNow(prevBookId, {
            isBookOpen: false,
          });
        }

        activeBookIdRef.current = pos.bookId;
        setActiveBookId(pos.bookId);
        progressSyncManager.setOpenBookId(pos.bookId);
      }

      const targetTotal =
        targetSeg.pages.length || targetSeg.book.media?.pagesCount || 0;
      if (targetTotal > 0) {
        reportProgressForBook(targetSeg.book, targetTotal, pos.pageNumber);
      } else {
        hasUserTurnedPageRef.current = true;
        currentPageRef.current = 0;
        setCurrentPage(0);
      }
    },
    [effectiveSegments, reportProgressForBook]
  );

  const handleSpreadChange = useCallback(
    (spread: ReaderSpread) => {
      reportPageProgress(getSyncPageForSpread(spread));
    },
    [reportPageProgress]
  );

  const handleSeekPage = useCallback(
    (pageNumber: number) => {
      if (isContinuous && activeBook) {
        continuousRef.current?.goToBookPage(activeBook.id, pageNumber, false);
        reportPageProgress(pageNumber);
        return;
      }
      if (isWebtoon) {
        webtoonRef.current?.goToPage(pageNumber, false);
      } else {
        pagedRef.current?.goToPage(pageNumber, false);
      }
      reportPageProgress(pageNumber);
    },
    [isContinuous, activeBook, isWebtoon, reportPageProgress]
  );

  const handleTap = useCallback(
    (x: number, y: number) => {
      const action = resolveTapAction({
        x,
        y,
        width,
        height,
        direction: effectivePrefs.direction,
        layout: effectivePrefs.tapZoneLayout,
      });

      if (action === 'toggleHud') {
        setHudVisible((v) => !v);
        return;
      }

      if (isContinuous) {
        continuousRef.current?.scrollBy(
          action === 'next'
            ? Math.round(height * 0.75)
            : -Math.round(height * 0.75)
        );
      } else if (isWebtoon) {
        webtoonRef.current?.scrollBy(
          action === 'next'
            ? Math.round(height * 0.72)
            : -Math.round(height * 0.72)
        );
      } else {
        pagedRef.current?.stepSpread(action === 'next' ? 1 : -1);
      }
    },
    [
      width,
      height,
      effectivePrefs.direction,
      effectivePrefs.tapZoneLayout,
      isContinuous,
      isWebtoon,
    ]
  );

  const handleContinuousTap = useCallback(
    (coords: { x: number; y: number }) => {
      handleTap(coords.x, coords.y);
    },
    [handleTap]
  );

  const openSiblingBook = async (target: BookDto | null) => {
    if (!target) return;
    if (isContinuous) {
      const existing = effectiveSegments.find((s) => s.book.id === target.id);
      if (existing) {
        continuousRef.current?.goToBookPage(target.id, 1, true);
        return;
      }
    }
    await flushAllTouchedBooks();
    const suffix = readlistId ? `?readlistId=${readlistId}` : '';
    router.replace(`/reader/${target.id}${suffix}`);
  };

  const handleBack = async () => {
    await flushAllTouchedBooks();
    router.back();
  };

  const handleResolveConflict = async (choice: 'use_server' | 'use_local') => {
    const conflictBookId = activeBook?.id ?? bookId;
    if (!conflictBookId || !activeConflict) return;
    baseServerLastModifiedByBookRef.current[conflictBookId] =
      activeConflict.serverLastModified;
    await progressSyncManager.resolveConflictChoice(conflictBookId, choice);
    if (choice === 'use_server') {
      const targetPage = activeConflict.serverCompleted
        ? activeTotalPages
        : Math.max(1, activeConflict.serverPage);
      currentPageRef.current = targetPage;
      setCurrentPage(targetPage);
      if (isContinuous) {
        continuousRef.current?.goToBookPage(conflictBookId, targetPage, false);
      } else if (isWebtoon) {
        webtoonRef.current?.goToPage(targetPage, false);
      } else {
        pagedRef.current?.goToPage(targetPage, false);
      }
    }
  };

  const hasLocalData = Boolean(book && pages.length > 0);
  if (
    !hasLocalData &&
    (bookQuery.isLoading || pagesQuery.isLoading || currentPage === null)
  ) {
    return (
      <View
        style={[styles.container, { backgroundColor: theme.background }]}
        onLayout={handleRootLayout}
      >
        <StatusBar hidden={!hudVisible} style={theme.isDark ? 'light' : 'dark'} />
        <LoadingView label={t('reader.openingBook')} />
      </View>
    );
  }

  if (currentPage === null) {
    return (
      <View
        style={[styles.container, { backgroundColor: theme.background }]}
        onLayout={handleRootLayout}
      >
        <StatusBar hidden={!hudVisible} style={theme.isDark ? 'light' : 'dark'} />
        <LoadingView label={t('reader.openingBook')} />
      </View>
    );
  }

  if (!hasLocalData || !activeBook) {
    return (
      <View
        style={[styles.container, { backgroundColor: theme.background }]}
        onLayout={handleRootLayout}
      >
        <StatusBar style="light" />
        <ErrorView
          message={
            bookQuery.error instanceof Error
              ? bookQuery.error.message
              : t('reader.loadPagesError')
          }
          onRetry={() => {
            void bookQuery.refetch();
            void pagesQuery.refetch();
          }}
        />
      </View>
    );
  }

  return (
    <View
      style={[styles.container, { backgroundColor: theme.background }]}
      onLayout={handleRootLayout}
    >
      <StatusBar hidden={!hudVisible} style={theme.isDark ? 'light' : 'dark'} />

      {isContinuous ? (
        <ContinuousReader
          ref={continuousRef}
          client={client}
          segments={effectiveSegments}
          initialBookId={streamMountTargetRef.current.bookId || activeBook.id}
          initialPage={streamMountTargetRef.current.page}
          width={width}
          height={height}
          direction={effectivePrefs.direction}
          isDarkTheme={theme.isDark}
          isReadlist={Boolean(readlistId)}
          hasNextBook={Boolean(tailNextBook)}
          isLoadingNext={isLoadingNext}
          nextBookError={nextBookError}
          onRetryNextBook={() => {
            if (tailNextBook) {
              void loadNextBookSegment(tailNextBook);
            } else if (tailBook) {
              void resolveAdjacentBooks({
                client,
                book: tailBook,
                readlistId,
                downloadedBooks: useDownloadStore.getState().books,
              }).then(({ nextBook }) => {
                setTailNextBook(nextBook);
                if (nextBook) {
                  void loadNextBookSegment(nextBook);
                }
              });
            }
          }}
          onPositionChange={handleContinuousPositionChange}
          onTap={handleContinuousTap}
        />
      ) : isWebtoon ? (
        <WebtoonReader
          ref={webtoonRef}
          client={client}
          bookId={activeBook.id}
          pages={activePages}
          initialPage={currentPage}
          width={width}
          height={height}
          isDarkTheme={theme.isDark}
          downloadedBook={activeDownloadedBook}
          onPageChange={reportPageProgress}
          onTap={handleTap}
        />
      ) : effectivePrefs.pageTurnAnimation === 'book' ||
        effectivePrefs.pageTurnAnimation === 'cover' ? (
        <BookPageTurnReader
          ref={pagedRef}
          client={client}
          bookId={activeBook.id}
          spreads={spreads}
          initialPage={currentPage}
          direction={isRtl ? 'RTL' : 'LTR'}
          width={width}
          height={height}
          fitMode={effectivePrefs.fitMode}
          isDarkTheme={theme.isDark}
          backgroundColor={theme.background}
          isDoubleLayout={effectiveSpreadMode === 'double'}
          animationMode={effectivePrefs.pageTurnAnimation}
          downloadedBook={activeDownloadedBook}
          onSpreadChange={handleSpreadChange}
          onTap={handleTap}
          onReachedEnd={() => {
            if (activeNextBook) {
              void openSiblingBook(activeNextBook);
            } else {
              setHudVisible(true);
            }
          }}
        />
      ) : (
        <PagedReader
          ref={pagedRef}
          client={client}
          bookId={activeBook.id}
          spreads={spreads}
          initialPage={currentPage}
          direction={isRtl ? 'RTL' : 'LTR'}
          width={width}
          height={height}
          fitMode={effectivePrefs.fitMode}
          isDarkTheme={theme.isDark}
          pageTurnAnimation={effectivePrefs.pageTurnAnimation}
          downloadedBook={activeDownloadedBook}
          onSpreadChange={handleSpreadChange}
          onTap={handleTap}
          onReachedEnd={() => {
            if (activeNextBook) {
              void openSiblingBook(activeNextBook);
            } else {
              setHudVisible(true);
            }
          }}
        />
      )}

      {/* Software night dimming overlay */}
      {effectivePrefs.brightnessDim > 0 ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: `rgba(0,0,0,${effectivePrefs.brightnessDim})` },
          ]}
        />
      ) : null}

      <ReaderHud
        visible={hudVisible}
        client={client}
        bookId={activeBook.id}
        title={activeBook.metadata?.title || activeBook.name}
        seriesTitle={activeBook.seriesTitle}
        currentPage={currentPage}
        totalPages={activeTotalPages}
        isRtl={isRtl}
        hasPreviousBook={Boolean(activePrevBook)}
        hasNextBook={Boolean(activeNextBook)}
        conflict={activeConflict}
        downloadedBook={activeDownloadedBook}
        onBack={() => void handleBack()}
        onOpenSettings={() => setSettingsOpen(true)}
        onSeekPage={handleSeekPage}
        onPreviousBook={() => void openSiblingBook(activePrevBook)}
        onNextBook={() => void openSiblingBook(activeNextBook)}
        onResolveConflict={(c) => void handleResolveConflict(c)}
      />

      <ReaderSettingsSheet
        visible={settingsOpen}
        seriesId={activeBook.seriesId}
        prefs={effectivePrefs}
        onClose={() => setSettingsOpen(false)}
        onUpdateSeries={(partial) =>
          settings.setSeriesOverride(activeBook.seriesId, partial)
        }
        onResetSeries={() => settings.clearSeriesOverride(activeBook.seriesId)}
        onUpdateGlobal={(partial) => settings.setDefaults(partial)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
