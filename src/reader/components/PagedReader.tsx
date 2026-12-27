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
  getSyncPageForSpread,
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
  pageTurnAnimation?: 'slide' | 'none';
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
      pageTurnAnimation = 'slide',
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

    const toVisualIndex = useCallback(
      (logicalIndex: number): number => {
        if (displaySpreads.length === 0) return 0;
        const clamped = Math.max(0, Math.min(spreads.length - 1, logicalIndex));
        return isRtl ? spreads.length - 1 - clamped : clamped;
      },
      [displaySpreads.length, spreads.length, isRtl]
    );

    const toLogicalIndex = useCallback(
      (visualIndex: number): number => {
        if (displaySpreads.length === 0) return 0;
        const clamped = Math.max(0, Math.min(displaySpreads.length - 1, visualIndex));
        return isRtl ? spreads.length - 1 - clamped : clamped;
      },
      [displaySpreads.length, spreads.length, isRtl]
    );

    const currentPageRef = useRef<number>(initialPage);
    const currentLogicalRef = useRef<number>(
      findSpreadIndexForPage(spreads, initialPage)
    );
    const [activeLogicalIndex, setActiveLogicalIndex] = useState<number>(() =>
      findSpreadIndexForPage(spreads, initialPage)
    );
    const zoomResetTokenRef = useRef<number>(0);
    const prevBookIdRef = useRef<string>(bookId);
    const realigningRef = useRef<boolean>(false);
    const realignRafRef = useRef<number | null>(null);

    if (prevBookIdRef.current !== bookId) {
      prevBookIdRef.current = bookId;
      currentPageRef.current = initialPage;
      currentLogicalRef.current = findSpreadIndexForPage(spreads, initialPage);
      zoomResetTokenRef.current += 1;
    }

    const spreadsSignature = `${spreads.length}:${spreads[0]?.id ?? ''}:${spreads[spreads.length - 1]?.id ?? ''}`;
    const alignmentKey = `${bookId}:${spreadsSignature}:${width}x${height}:${isRtl}`;
    const prevAlignmentKeyRef = useRef<string>(alignmentKey);

    if (prevAlignmentKeyRef.current !== alignmentKey) {
      prevAlignmentKeyRef.current = alignmentKey;
      currentLogicalRef.current = findSpreadIndexForPage(
        spreads,
        currentPageRef.current
      );
    }

    const initialVisualIndex = toVisualIndex(currentLogicalRef.current);

    const cancelPendingRealign = useCallback(() => {
      if (
        realignRafRef.current !== null &&
        typeof cancelAnimationFrame === 'function'
      ) {
        cancelAnimationFrame(realignRafRef.current);
        realignRafRef.current = null;
      }
      realigningRef.current = false;
    }, []);

    const alignListToLogicalIndex = useCallback(
      (logicalIndex: number) => {
        if (displaySpreads.length === 0 || width <= 0) return;
        const targetVisual = toVisualIndex(logicalIndex);
        realigningRef.current = true;
        if (
          realignRafRef.current !== null &&
          typeof cancelAnimationFrame === 'function'
        ) {
          cancelAnimationFrame(realignRafRef.current);
          realignRafRef.current = null;
        }

        const performScroll = () => {
          listRef.current?.scrollToOffset({
            offset: targetVisual * width,
            animated: false,
          });
          if (typeof requestAnimationFrame === 'function') {
            realignRafRef.current = requestAnimationFrame(() => {
              realigningRef.current = false;
              realignRafRef.current = null;
            });
          } else {
            realigningRef.current = false;
          }
        };

        if (typeof requestAnimationFrame === 'function') {
          realignRafRef.current = requestAnimationFrame(performScroll);
        } else {
          performScroll();
        }
      },
      [displaySpreads.length, toVisualIndex, width]
    );

    // Keep scroll position & scrollEnabled aligned when viewport rotates or spread grouping changes
    useEffect(() => {
      setScrollEnabled(true);
      const targetLogical = findSpreadIndexForPage(
        spreads,
        currentPageRef.current
      );
      currentLogicalRef.current = targetLogical;
      setActiveLogicalIndex(targetLogical);
      if (displaySpreads.length === 0 || width <= 0) return;
      alignListToLogicalIndex(targetLogical);
      return () => {
        if (
          realignRafRef.current !== null &&
          typeof cancelAnimationFrame === 'function'
        ) {
          cancelAnimationFrame(realignRafRef.current);
          realignRafRef.current = null;
        }
        realigningRef.current = false;
      };
    }, [spreads, width, height, isRtl, bookId, displaySpreads.length, alignListToLogicalIndex]);

    useImperativeHandle(ref, () => ({
      goToPage: (pageNumber: number, animated = true) => {
        if (spreads.length === 0) return;
        cancelPendingRealign();
        setScrollEnabled(true);
        const logicalIdx = findSpreadIndexForPage(spreads, pageNumber);
        const visualIdx = toVisualIndex(logicalIdx);
        if (logicalIdx !== currentLogicalRef.current) {
          zoomResetTokenRef.current += 1;
        }
        currentLogicalRef.current = logicalIdx;
        currentPageRef.current = getSyncPageForSpread(spreads[logicalIdx]);
        setActiveLogicalIndex(logicalIdx);
        listRef.current?.scrollToIndex({ index: visualIdx, animated });
        onSpreadChange(spreads[logicalIdx], logicalIdx);
      },
      stepSpread: (delta: -1 | 1) => {
        if (spreads.length === 0) return;
        setScrollEnabled(true);
        const nextLogical = currentLogicalRef.current + delta;
        if (nextLogical >= spreads.length) {
          onReachedEnd?.();
          return;
        }
        if (nextLogical < 0) {
          currentLogicalRef.current = 0;
          setActiveLogicalIndex(0);
          return;
        }
        cancelPendingRealign();
        const visualIdx = toVisualIndex(nextLogical);
        zoomResetTokenRef.current += 1;
        currentLogicalRef.current = nextLogical;
        currentPageRef.current = getSyncPageForSpread(spreads[nextLogical]);
        setActiveLogicalIndex(nextLogical);
        listRef.current?.scrollToIndex({
          index: visualIdx,
          animated: pageTurnAnimation !== 'none',
        });
        onSpreadChange(spreads[nextLogical], nextLogical);
      },
    }));

    const handleMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (realigningRef.current) return;
      if (width <= 0 || displaySpreads.length === 0) return;
      const visualIdx = Math.round(e.nativeEvent.contentOffset.x / width);
      const logicalIdx = toLogicalIndex(visualIdx);
      if (logicalIdx !== currentLogicalRef.current) {
        zoomResetTokenRef.current += 1;
        currentLogicalRef.current = logicalIdx;
        currentPageRef.current = getSyncPageForSpread(spreads[logicalIdx]);
        setActiveLogicalIndex(logicalIdx);
        onSpreadChange(spreads[logicalIdx], logicalIdx);
      }
    };

    const handleScrollEndDrag = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (realigningRef.current || width <= 0 || displaySpreads.length === 0) return;
      if (currentLogicalRef.current !== spreads.length - 1) return;
      const vx = e.nativeEvent.velocity?.x ?? 0;
      const offsetX = e.nativeEvent.contentOffset.x;
      const lastVisualOffset = toVisualIndex(spreads.length - 1) * width;
      const overscrolledForward = isRtl
        ? offsetX <= lastVisualOffset + 2 && vx < -0.2
        : offsetX >= lastVisualOffset - 2 && vx > 0.2;
      if (overscrolledForward) {
        onReachedEnd?.();
      }
    };

    const handleLayout = useCallback(() => {
      if (displaySpreads.length === 0 || width <= 0) return;
      alignListToLogicalIndex(currentLogicalRef.current);
    }, [alignListToLogicalIndex, displaySpreads.length, width]);

    if (spreads.length === 0 || width <= 0 || height <= 0) {
      return <View style={styles.empty} />;
    }

    const activeSpreadId =
      spreads[activeLogicalIndex]?.id ?? spreads[currentLogicalRef.current]?.id;

    return (
      <FlatList
        ref={listRef}
        style={{ width, height }}
        data={displaySpreads}
        extraData={`${width}x${height}-${fitMode}-${isDarkTheme}-${activeLogicalIndex}`}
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
        onLayout={handleLayout}
        onScrollToIndexFailed={(info) => {
          listRef.current?.scrollToOffset({
            offset: info.index * width,
            animated: false,
          });
        }}
        onMomentumScrollEnd={handleMomentumEnd}
        onScrollEndDrag={handleScrollEndDrag}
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
            isActive={item.id === activeSpreadId}
            resetToken={zoomResetTokenRef.current}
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
