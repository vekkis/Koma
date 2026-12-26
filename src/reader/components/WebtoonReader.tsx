import { Image } from 'expo-image';
import React, {
  forwardRef,
  memo,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

interface WebtoonViewToken {
  item: PageDto;
  index?: number | null;
  isViewable: boolean;
}

import type { KomgaClient } from '@/api/komgaClient';
import type { PageDto } from '@/api/types';
import { resolvePageImageSource } from '@/downloads/localFirst';
import type { DownloadedBookRecord } from '@/downloads/types';
import { colors } from '@/theme/colors';

export interface WebtoonReaderHandle {
  goToPage: (pageNumber: number, animated?: boolean) => void;
  scrollBy: (deltaY: number) => void;
}

interface WebtoonReaderProps {
  client: KomgaClient | null;
  bookId: string;
  pages: PageDto[];
  initialPage: number;
  width: number;
  height: number;
  isDarkTheme: boolean;
  downloadedBook?: DownloadedBookRecord | null;
  onPageChange: (pageNumber: number) => void;
  onTap: (x: number, y: number) => void;
}

interface ComputedWebtoonLayout {
  heights: number[];
  offsets: number[];
}

const WebtoonPageRow = memo(function WebtoonPageRow({
  client,
  bookId,
  page,
  rowWidth,
  rowHeight,
  isDarkTheme,
  downloadedBook,
  onTap,
}: {
  client: KomgaClient | null;
  bookId: string;
  page: PageDto;
  rowWidth: number;
  rowHeight: number;
  isDarkTheme: boolean;
  downloadedBook?: DownloadedBookRecord | null;
  onTap: (x: number, y: number) => void;
}) {
  const localUri = downloadedBook?.pageUris?.[page.number] ?? null;
  const isLocal = Boolean(localUri);
  const [loading, setLoading] = useState(!isLocal);
  const [failed, setFailed] = useState(false);
  const [retrySeed, setRetrySeed] = useState(0);

  const source = useMemo(
    () => resolvePageImageSource(client, bookId, page.number, downloadedBook),
    [client, bookId, page.number, downloadedBook]
  );

  const imageSource = useMemo(() => {
    if (!source) return null;
    if (isLocal) {
      return { uri: source.uri };
    }
    const uri = retrySeed > 0 ? `${source.uri}?retry=${retrySeed}` : source.uri;
    return source.headers ? { uri, headers: source.headers } : { uri };
  }, [source, isLocal, retrySeed]);

  return (
    <Pressable
      onPress={(e) => {
        onTap(e.nativeEvent.pageX, e.nativeEvent.pageY);
      }}
      style={[styles.row, { width: rowWidth, height: rowHeight }]}
    >
      {failed ? (
        <View style={styles.errorBox}>
          <Text
            style={[
              styles.errorText,
              { color: isDarkTheme ? colors.textSecondary : '#374151' },
            ]}
          >
            Sivua {page.number} ei voitu ladata
          </Text>
          <Pressable
            style={styles.retryBtn}
            onPress={() => {
              setFailed(false);
              setLoading(true);
              setRetrySeed((s) => s + 1);
            }}
          >
            <Text style={styles.retryBtnText}>Yritä uudelleen</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <Image
            source={imageSource}
            style={{ width: rowWidth, height: rowHeight }}
            contentFit="cover"
            cachePolicy={isLocal ? 'memory' : 'memory-disk'}
            transition={isLocal ? 0 : 80}
            onLoadStart={() => {
              if (!isLocal) setLoading(true);
            }}
            onLoadEnd={() => setLoading(false)}
            onError={() => {
              setLoading(false);
              setFailed(true);
            }}
          />
          {loading ? (
            <View style={styles.loadingOverlay} pointerEvents="none">
              <ActivityIndicator
                size="small"
                color={isDarkTheme ? colors.primaryLight : colors.primary}
              />
            </View>
          ) : null}
        </>
      )}
    </Pressable>
  );
});

/**
 * Seamless vertical scrolling Webtoon reader.
 * Precomputes each page height from Komga's PageDto width/height ratio so
 * scrollToIndex for cross-device synced pages lands accurately with zero jump.
 */
export const WebtoonReader = forwardRef<WebtoonReaderHandle, WebtoonReaderProps>(
  function WebtoonReader(
    {
      client,
      bookId,
      pages,
      initialPage,
      width,
      height,
      isDarkTheme,
      downloadedBook,
      onPageChange,
      onTap,
    },
    ref
  ) {
    const listRef = useRef<FlatList<PageDto>>(null);
    const scrollOffsetRef = useRef(0);
    const currentPageRef = useRef(initialPage);

    const layout = useMemo<ComputedWebtoonLayout>(() => {
      const heights: number[] = [];
      const offsets: number[] = [];
      let cursor = 0;
      for (const page of pages) {
        const hasDims = Boolean(page.width && page.height && page.width > 0 && page.height > 0);
        const h = hasDims && page.width && page.height
          ? Math.max(120, Math.round(width * (page.height / page.width)))
          : Math.round(width * 1.45);
        heights.push(h);
        offsets.push(cursor);
        cursor += h;
      }
      return { heights, offsets };
    }, [pages, width]);

    const initialIndex = useMemo(() => {
      const idx = pages.findIndex((p) => p.number === initialPage);
      return idx >= 0 ? idx : 0;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [bookId, pages.length]);

    useImperativeHandle(ref, () => ({
      goToPage: (pageNumber: number, animated = true) => {
        const idx = pages.findIndex((p) => p.number === pageNumber);
        if (idx >= 0) {
          currentPageRef.current = pageNumber;
          listRef.current?.scrollToIndex({ index: idx, animated });
          onPageChange(pageNumber);
        }
      },
      scrollBy: (deltaY: number) => {
        const target = Math.max(0, scrollOffsetRef.current + deltaY);
        listRef.current?.scrollToOffset({ offset: target, animated: true });
      },
    }));

    const viewabilityConfig = useRef({
      itemVisiblePercentThreshold: 35,
    }).current;

    const onViewableItemsChanged = useCallback(
      ({ viewableItems }: { viewableItems: WebtoonViewToken[] }) => {
        if (viewableItems.length === 0) return;
        const firstVisible = viewableItems
          .filter((t) => t.item && t.isViewable)
          .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))[0];
        const pageNum = firstVisible?.item?.number;
        if (pageNum && pageNum !== currentPageRef.current) {
          currentPageRef.current = pageNum;
          onPageChange(pageNum);
        }
      },
      [onPageChange]
    );

    if (pages.length === 0 || width <= 0) {
      return <View style={{ flex: 1 }} />;
    }

    return (
      <FlatList
        ref={listRef}
        data={pages}
        keyExtractor={(item) => `${bookId}-webtoon-${item.number}`}
        showsVerticalScrollIndicator={false}
        initialScrollIndex={initialIndex}
        windowSize={5}
        initialNumToRender={3}
        maxToRenderPerBatch={3}
        getItemLayout={(_data, index) => ({
          length: layout.heights[index] ?? Math.round(width * 1.45),
          offset: layout.offsets[index] ?? 0,
          index,
        })}
        onScroll={(e) => {
          scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={32}
        onScrollToIndexFailed={(info) => {
          listRef.current?.scrollToOffset({
            offset: layout.offsets[info.index] ?? info.averageItemLength * info.index,
            animated: false,
          });
        }}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewableItemsChanged}
        renderItem={({ item, index }) => (
          <WebtoonPageRow
            client={client}
            bookId={bookId}
            page={item}
            rowWidth={width}
            rowHeight={layout.heights[index] ?? Math.round(height * 0.8)}
            isDarkTheme={isDarkTheme}
            downloadedBook={downloadedBook}
            onTap={onTap}
          />
        )}
      />
    );
  }
);

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 20,
  },
  errorText: {
    fontSize: 14,
  },
  retryBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  retryBtnText: {
    color: colors.textOnPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
});
