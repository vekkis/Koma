import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  StyleSheet,
  View,
} from 'react-native';

import type { KomgaClient } from '@/api/komgaClient';
import type { DownloadedBookRecord } from '@/downloads/types';
import {
  type ReaderSpread,
  findSpreadIndexForPage,
} from '@/reader/spreadEngine';
import type { FitMode } from '@/store/settingsStore';
import { ZoomablePage } from './ZoomablePage';

export interface PagedReaderHandle {
  goToPage: (pageNumber: number, animated?: boolean) => void;
  stepSpread: (delta: -1 | 1) => void;
}

interface PagedReaderProps {
  client: KomgaClient | null;
  bookId: string;
  spreads: ReaderSpread[];
  initialPage: number;
  direction: 'LTR' | 'RTL';
  width: number;
  height: number;
  fitMode: FitMode;
  isDarkTheme: boolean;
  downloadedBook?: DownloadedBookRecord | null;
  onSpreadChange: (spread: ReaderSpread, spreadIndex: number) => void;
  onTap: (x: number, y: number) => void;
  onReachedEnd?: () => void;
}

/**
 * Horizontal paged comic/manga reader supporting both 1-page and 2-page spreads.
 * For RTL manga reading, reverses the backing array and explicitly maps logical <-> visual
 * indices instead of relying on FlatList inverted (avoids platform gesture quirks).
 */
export const PagedReader = forwardRef<PagedReaderHandle, PagedReaderProps>(
  function PagedReader(
    {
      client,
      bookId,
      spreads,
      initialPage,
      direction,
      width,
      height,
      fitMode,
      isDarkTheme,
      downloadedBook,
      onSpreadChange,
      onTap,
      onReachedEnd,
    },
    ref
  ) {
    const listRef = useRef<FlatList<ReaderSpread>>(null);
    const [scrollEnabled, setScrollEnabled] = useState(true);
    const isRtl = direction === 'RTL';
    const handleZoomChange = useCallback((zoomed: boolean) => {
      setScrollEnabled(!zoomed);
    }, []);

    const displaySpreads = useMemo(
      () => (isRtl ? [...spreads].reverse() : spreads),
      [spreads, isRtl]
    );

    const toVisualIndex = (logicalIndex: number): number => {
      if (displaySpreads.length === 0) return 0;
      const clamped = Math.max(0, Math.min(spreads.length - 1, logicalIndex));
      return isRtl ? spreads.length - 1 - clamped : clamped;
    };

    const toLogicalIndex = (visualIndex: number): number => {
      if (displaySpreads.length === 0) return 0;
      const clamped = Math.max(0, Math.min(displaySpreads.length - 1, visualIndex));
      return isRtl ? spreads.length - 1 - clamped : clamped;
    };

    const initialLogicalIndex = useMemo(
      () => findSpreadIndexForPage(spreads, initialPage),
      // Intentionally computed once per book/spreads change on mount
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [bookId, spreads.length, isRtl]
    );
    const initialVisualIndex = toVisualIndex(initialLogicalIndex);
    const currentLogicalRef = useRef(initialLogicalIndex);

    // Keep scroll position aligned when viewport rotates or spread grouping changes
    useEffect(() => {
      if (displaySpreads.length === 0 || width <= 0) return;
      const targetVisual = toVisualIndex(currentLogicalRef.current);
      const timer = setTimeout(() => {
        listRef.current?.scrollToIndex({
          index: targetVisual,
          animated: false,
        });
      }, 20);
      return () => clearTimeout(timer);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [width, height, spreads.length, isRtl]);

    useImperativeHandle(ref, () => ({
      goToPage: (pageNumber: number, animated = true) => {
        if (spreads.length === 0) return;
        const logicalIdx = findSpreadIndexForPage(spreads, pageNumber);
        const visualIdx = toVisualIndex(logicalIdx);
        currentLogicalRef.current = logicalIdx;
        listRef.current?.scrollToIndex({ index: visualIdx, animated });
        onSpreadChange(spreads[logicalIdx], logicalIdx);
      },
      stepSpread: (delta: -1 | 1) => {
        if (spreads.length === 0) return;
        const nextLogical = currentLogicalRef.current + delta;
        if (nextLogical >= spreads.length) {
          onReachedEnd?.();
          return;
        }
        if (nextLogical < 0) {
          return;
        }
        const visualIdx = toVisualIndex(nextLogical);
        currentLogicalRef.current = nextLogical;
        listRef.current?.scrollToIndex({ index: visualIdx, animated: true });
        onSpreadChange(spreads[nextLogical], nextLogical);
      },
    }));

    const handleMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (width <= 0 || displaySpreads.length === 0) return;
      const visualIdx = Math.round(e.nativeEvent.contentOffset.x / width);
      const logicalIdx = toLogicalIndex(visualIdx);
      if (logicalIdx !== currentLogicalRef.current) {
        currentLogicalRef.current = logicalIdx;
        onSpreadChange(spreads[logicalIdx], logicalIdx);
      }
    };

    if (spreads.length === 0 || width <= 0 || height <= 0) {
      return <View style={styles.empty} />;
    }

    return (
      <FlatList
        ref={listRef}
        data={displaySpreads}
        keyExtractor={(item) => `${bookId}-${direction}-${item.id}`}
        horizontal
        pagingEnabled
        scrollEnabled={scrollEnabled}
        showsHorizontalScrollIndicator={false}
        bounces={false}
        initialScrollIndex={initialVisualIndex}
        windowSize={5}
        initialNumToRender={2}
        maxToRenderPerBatch={2}
        removeClippedSubviews={false}
        getItemLayout={(_data, index) => ({
          length: width,
          offset: width * index,
          index,
        })}
        onScrollToIndexFailed={(info) => {
          listRef.current?.scrollToOffset({
            offset: info.index * width,
            animated: false,
          });
        }}
        onMomentumScrollEnd={handleMomentumEnd}
        renderItem={({ item }) => (
          <ZoomablePage
            client={client}
            bookId={bookId}
            spread={item}
            width={width}
            height={height}
            fitMode={fitMode}
            isDarkTheme={isDarkTheme}
            downloadedBook={downloadedBook}
            onTap={onTap}
            onZoomChange={handleZoomChange}
          />
        )}
      />
    );
  }
);

const styles = StyleSheet.create({
  empty: {
    flex: 1,
  },
});
