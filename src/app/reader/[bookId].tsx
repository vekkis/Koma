import * as NavigationBar from 'expo-navigation-bar';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  type AppStateStatus,
  Platform,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';

import type { BookDto } from '@/api/types';
import { ErrorView, LoadingView } from '@/components/StateViews';
import { runAutoDownloadForSeries } from '@/downloads/autoDownload';
import { useDownloadStore } from '@/downloads/downloadManager';
import { downloadManager } from '@/downloads/downloadService';
import { isBookFullyDownloaded } from '@/downloads/localFirst';
import {
  useBook,
  useBookPages,
  useKomgaClient,
  useSeries,
} from '@/hooks/useKomgaQueries';
import { PagedReader, type PagedReaderHandle } from '@/reader/components/PagedReader';
import { ReaderHud } from '@/reader/components/ReaderHud';
import { ReaderSettingsSheet } from '@/reader/components/ReaderSettingsSheet';
import {
  WebtoonReader,
  type WebtoonReaderHandle,
} from '@/reader/components/WebtoonReader';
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

export default function ReaderScreen() {
  const { bookId, readlistId } = useLocalSearchParams<{
    bookId: string;
    readlistId?: string;
  }>();
  const router = useRouter();
  const client = useKomgaClient();
  const { width, height } = useWindowDimensions();

  const settings = useSettingsStore();
  const downloadedBook = useDownloadStore((s) =>
    bookId ? s.books[bookId] ?? null : null
  );
  const isLocalBook = isBookFullyDownloaded(downloadedBook);

  const bookQuery = useBook(bookId, { alwaysFresh: true });
  // Skip fetching /pages over network when book is already downloaded locally
  const pagesQuery = useBookPages(bookId, { enabled: !isLocalBook });
  const seriesQuery = useSeries(bookQuery.data?.seriesId);

  const activeConflict = useSyncStore((s) =>
    bookId ? s.conflicts[bookId] ?? null : null
  );

  const [hudVisible, setHudVisible] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState<number | null>(null);
  const [prevBook, setPrevBook] = useState<BookDto | null>(null);
  const [nextBook, setNextBook] = useState<BookDto | null>(null);

  const pagedRef = useRef<PagedReaderHandle>(null);
  const webtoonRef = useRef<WebtoonReaderHandle>(null);
  const baseServerLastModifiedRef = useRef<string | null>(null);
  const currentPageRef = useRef<number>(1);
  const initializedBookRef = useRef<string | null>(null);
  const hasUserTurnedPageRef = useRef<boolean>(false);
  const autoDownloadTriggerRef = useRef<string | null>(null);

  const book = bookQuery.data ?? downloadedBook?.bookSnapshot ?? undefined;
  // Prefer local pagesSnapshot first for downloaded books so array reference never churns mid-read
  const pages =
    isLocalBook && downloadedBook.pagesSnapshot.length > 0
      ? downloadedBook.pagesSnapshot
      : pagesQuery.data && pagesQuery.data.length > 0
        ? pagesQuery.data
        : downloadedBook?.pagesSnapshot ?? [];
  const totalPages = pages.length || book?.media?.pagesCount || 0;

  // Reset page state when switching directly to a sibling book
  useEffect(() => {
    initializedBookRef.current = null;
    hasUserTurnedPageRef.current = false;
    setCurrentPage(null);
  }, [bookId]);

  const effectivePrefs = useMemo(
    () =>
      resolveEffectiveReaderPrefs(
        settings,
        book?.seriesId,
        seriesQuery.data?.metadata?.readingDirection ??
          downloadedBook?.seriesReadingDirection
      ),
    [
      settings,
      book?.seriesId,
      seriesQuery.data?.metadata?.readingDirection,
      downloadedBook?.seriesReadingDirection,
    ]
  );

  const effectiveAutoDownloadCount = resolveEffectiveAutoDownloadCount(
    settings,
    book?.seriesId
  );
  const seriesReadingDirection =
    seriesQuery.data?.metadata?.readingDirection ??
    downloadedBook?.seriesReadingDirection;

  // Automatically keep the next N unread books downloaded while reading
  useEffect(() => {
    if (!book?.seriesId || !bookId || effectiveAutoDownloadCount <= 0) return;
    const key = `${bookId}:open:${effectiveAutoDownloadCount}`;
    if (autoDownloadTriggerRef.current === key) return;
    autoDownloadTriggerRef.current = key;
    void runAutoDownloadForSeries({
      seriesId: book.seriesId,
      afterBookId: bookId,
      count: effectiveAutoDownloadCount,
      wifiOnly: settings.autoDownloadWifiOnly,
      seriesReadingDirection,
      client,
      downloadManager,
    });
  }, [
    book?.seriesId,
    bookId,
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

  const isWebtoon = effectivePrefs.direction === 'WEBTOON';
  const isRtl = effectivePrefs.direction === 'RTL';
  const theme = readerThemes[effectivePrefs.backgroundTheme];

  const spreads = useMemo(() => {
    if (isWebtoon) return [];
    return buildSpreads(pages, {
      mode: effectiveSpreadMode,
      separateCover: effectivePrefs.separateCover,
      direction: isRtl ? 'RTL' : 'LTR',
    });
  }, [pages, isWebtoon, effectiveSpreadMode, effectivePrefs.separateCover, isRtl]);

  // Register open book with sync manager and flush on exit / background
  useEffect(() => {
    if (!bookId) return;
    progressSyncManager.setOpenBookId(bookId);

    const handleAppState = (state: AppStateStatus) => {
      if (state === 'background' || state === 'inactive') {
        void downloadManager.flushPersist();
        void progressSyncManager.flushBookNow(bookId, { isBookOpen: false });
      } else if (state === 'active' && client) {
        // Check if another device updated this book while app was backgrounded
        void client
          .getBook(bookId)
          .then((fresh) => {
            if (!fresh.readProgress) return;
            const conflict = progressSyncManager.detectRemoteProgressChange({
              bookId,
              currentLocalPage: currentPageRef.current,
              currentLocalCompleted:
                totalPages > 0 && currentPageRef.current >= totalPages,
              lastKnownServerLastModified: baseServerLastModifiedRef.current,
              serverPage: fresh.readProgress.page,
              serverCompleted: fresh.readProgress.completed,
              serverLastModified: fresh.readProgress.lastModified,
            });
            if (!conflict) {
              baseServerLastModifiedRef.current = fresh.readProgress.lastModified;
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
      void downloadManager.flushPersist();
      void progressSyncManager.flushBookNow(bookId, { isBookOpen: false });
      progressSyncManager.setOpenBookId(null);
      clearPrefetchCacheForBook(bookId);
      void queryClient.invalidateQueries({ queryKey: ['keepReading'] });
      void queryClient.invalidateQueries({ queryKey: ['onDeck'] });
    };
  }, [bookId, client, totalPages]);

  // Toggle Android navigation bar with HUD visibility
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    void NavigationBar.setVisibilityAsync(hudVisible ? 'visible' : 'hidden').catch(
      () => undefined
    );
    return () => {
      void NavigationBar.setVisibilityAsync('visible').catch(() => undefined);
    };
  }, [hudVisible]);

  // Fetch adjacent books (readlist-aware or series-aware)
  useEffect(() => {
    if (!client || !bookId) return;
    let active = true;
    const prevPromise = readlistId
      ? client.getReadListPreviousBook(readlistId, bookId)
      : client.getPreviousBook(bookId);
    const nextPromise = readlistId
      ? client.getReadListNextBook(readlistId, bookId)
      : client.getNextBook(bookId);

    void Promise.all([prevPromise.catch(() => null), nextPromise.catch(() => null)]).then(
      ([prev, next]) => {
        if (!active) return;
        setPrevBook(prev);
        setNextBook(next);
      }
    );

    return () => {
      active = false;
    };
  }, [client, bookId, readlistId]);

  // Initialize starting page from pending offline progress or fresh Komga server state
  useEffect(() => {
    if (!book || !bookId || initializedBookRef.current === bookId) return;
    initializedBookRef.current = bookId;

    const pending = progressSyncManager.getPendingForBook(bookId);
    const serverProgress = book.readProgress;
    baseServerLastModifiedRef.current = serverProgress?.lastModified ?? null;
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
      initializedBookRef.current !== bookId
    ) {
      return;
    }
    if (progressSyncManager.getPendingForBook(bookId)) {
      return;
    }
    baseServerLastModifiedRef.current = freshProgress.lastModified;
    progressSyncManager.recordKnownServerState(bookId, freshProgress);
    const targetPage = freshProgress.completed ? 1 : Math.max(1, freshProgress.page);
    if (targetPage !== currentPageRef.current) {
      currentPageRef.current = targetPage;
      setCurrentPage(targetPage);
      if (isWebtoon) {
        webtoonRef.current?.goToPage(targetPage, false);
      } else {
        pagedRef.current?.goToPage(targetPage, false);
      }
    }
  }, [bookQuery.data, bookId, isWebtoon]);

  // Pre-decode local file:// pages into RAM when downloaded, or prefetch remote pages
  useEffect(() => {
    if (!bookId || !currentPage || totalPages <= 0) return;
    if (isLocalBook && downloadedBook) {
      void prefetchLocalPages({
        bookId,
        pageUris: downloadedBook.pageUris,
        currentPage,
        totalPages,
        ahead: 4,
        behind: 2,
      });
      return;
    }
    if (!client) return;
    void prefetchSurroundingPages({
      client,
      bookId,
      currentPage,
      totalPages,
      wifiAhead: settings.prefetchWifiCount,
      cellularAhead: settings.prefetchCellularCount,
    });
  }, [
    client,
    bookId,
    currentPage,
    totalPages,
    isLocalBook,
    downloadedBook,
    settings.prefetchWifiCount,
    settings.prefetchCellularCount,
  ]);

  const reportPageProgress = useCallback(
    (pageNumber: number) => {
      if (!bookId || totalPages <= 0) return;
      hasUserTurnedPageRef.current = true;
      const clamped = Math.max(1, Math.min(totalPages, pageNumber));
      currentPageRef.current = clamped;
      setCurrentPage(clamped);

      const completed = clamped >= totalPages;
      void downloadManager.updateBookReadProgress(bookId, clamped, completed);
      void progressSyncManager.enqueueProgress({
        bookId,
        page: clamped,
        completed,
        baseServerLastModified: baseServerLastModifiedRef.current,
      });

      if (completed) {
        void progressSyncManager.flushBookNow(bookId, { isBookOpen: true });
        if (book?.seriesId && effectiveAutoDownloadCount > 0) {
          const doneKey = `${bookId}:done:${effectiveAutoDownloadCount}`;
          if (autoDownloadTriggerRef.current !== doneKey) {
            autoDownloadTriggerRef.current = doneKey;
            void runAutoDownloadForSeries({
              seriesId: book.seriesId,
              afterBookId: bookId,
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
      bookId,
      totalPages,
      book?.seriesId,
      effectiveAutoDownloadCount,
      settings.autoDownloadWifiOnly,
      seriesReadingDirection,
      client,
    ]
  );

  const handleSpreadChange = useCallback(
    (spread: ReaderSpread) => {
      reportPageProgress(getSyncPageForSpread(spread));
    },
    [reportPageProgress]
  );

  const handleSeekPage = useCallback(
    (pageNumber: number) => {
      if (isWebtoon) {
        webtoonRef.current?.goToPage(pageNumber, false);
      } else {
        pagedRef.current?.goToPage(pageNumber, false);
      }
      reportPageProgress(pageNumber);
    },
    [isWebtoon, reportPageProgress]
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

      if (isWebtoon) {
        webtoonRef.current?.scrollBy(
          action === 'next' ? Math.round(height * 0.72) : -Math.round(height * 0.72)
        );
      } else {
        pagedRef.current?.stepSpread(action === 'next' ? 1 : -1);
      }
    },
    [width, height, effectivePrefs.direction, effectivePrefs.tapZoneLayout, isWebtoon]
  );

  const openSiblingBook = async (target: BookDto | null) => {
    if (!target || !bookId) return;
    await progressSyncManager.flushBookNow(bookId, { isBookOpen: false });
    const suffix = readlistId ? `?readlistId=${readlistId}` : '';
    router.replace(`/reader/${target.id}${suffix}`);
  };

  const handleBack = async () => {
    if (bookId) {
      await progressSyncManager.flushBookNow(bookId, { isBookOpen: false });
    }
    router.back();
  };

  const handleResolveConflict = async (choice: 'use_server' | 'use_local') => {
    if (!bookId || !activeConflict) return;
    baseServerLastModifiedRef.current = activeConflict.serverLastModified;
    await progressSyncManager.resolveConflictChoice(bookId, choice);
    if (choice === 'use_server') {
      const targetPage = activeConflict.serverCompleted
        ? totalPages
        : Math.max(1, activeConflict.serverPage);
      currentPageRef.current = targetPage;
      setCurrentPage(targetPage);
      if (isWebtoon) {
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
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <StatusBar hidden={!hudVisible} style={theme.isDark ? 'light' : 'dark'} />
        <LoadingView label="Avataan kirjaa…" />
      </View>
    );
  }

  if (currentPage === null) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <StatusBar hidden={!hudVisible} style={theme.isDark ? 'light' : 'dark'} />
        <LoadingView label="Avataan kirjaa…" />
      </View>
    );
  }

  if (!hasLocalData || !book) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <StatusBar style="light" />
        <ErrorView
          message={
            bookQuery.error instanceof Error
              ? bookQuery.error.message
              : 'Kirjan sivuja ei voitu ladata.'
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
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <StatusBar hidden={!hudVisible} style={theme.isDark ? 'light' : 'dark'} />

      {isWebtoon ? (
        <WebtoonReader
          ref={webtoonRef}
          client={client}
          bookId={book.id}
          pages={pages}
          initialPage={currentPage}
          width={width}
          height={height}
          isDarkTheme={theme.isDark}
          downloadedBook={downloadedBook}
          onPageChange={reportPageProgress}
          onTap={handleTap}
        />
      ) : (
        <PagedReader
          ref={pagedRef}
          client={client}
          bookId={book.id}
          spreads={spreads}
          initialPage={currentPage}
          direction={isRtl ? 'RTL' : 'LTR'}
          width={width}
          height={height}
          fitMode={effectivePrefs.fitMode}
          isDarkTheme={theme.isDark}
          downloadedBook={downloadedBook}
          onSpreadChange={handleSpreadChange}
          onTap={handleTap}
          onReachedEnd={() => {
            if (nextBook) {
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
        bookId={book.id}
        title={book.metadata?.title || book.name}
        seriesTitle={book.seriesTitle}
        currentPage={currentPage}
        totalPages={totalPages}
        isRtl={isRtl}
        hasPreviousBook={Boolean(prevBook)}
        hasNextBook={Boolean(nextBook)}
        conflict={activeConflict}
        downloadedBook={downloadedBook}
        onBack={() => void handleBack()}
        onOpenSettings={() => setSettingsOpen(true)}
        onSeekPage={handleSeekPage}
        onPreviousBook={() => void openSiblingBook(prevBook)}
        onNextBook={() => void openSiblingBook(nextBook)}
        onResolveConflict={(c) => void handleResolveConflict(c)}
      />

      <ReaderSettingsSheet
        visible={settingsOpen}
        seriesId={book.seriesId}
        prefs={effectivePrefs}
        onClose={() => setSettingsOpen(false)}
        onUpdateSeries={(partial) => settings.setSeriesOverride(book.seriesId, partial)}
        onResetSeries={() => settings.clearSeriesOverride(book.seriesId)}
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
