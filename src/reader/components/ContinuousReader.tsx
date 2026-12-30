import { Image } from 'expo-image';
import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  FlatList,
  type GestureResponderEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type { KomgaClient } from '@/api/komgaClient';
import { resolvePageImageSource } from '@/downloads/localFirst';
import { useTranslation } from '@/i18n';
import {
  type ActiveStreamPosition,
  buildContinuousStream,
  CONTINUOUS_DIVIDER_HEIGHT,
  CONTINUOUS_END_FOOTER_HEIGHT,
  type ContinuousBookSegment,
  type ContinuousStreamItem,
  findStreamIndexForBookPage,
  resolveActiveStreamPosition,
  type StreamViewToken,
} from '@/reader/continuousStream';
import type { ReaderDirection } from '@/reader/tapZones';
import { colors } from '@/theme/colors';

export interface ContinuousReaderHandle {
  goToBookPage: (bookId: string, pageNumber: number, animated?: boolean) => void;
  scrollBy: (deltaY: number) => void;
}

export interface ContinuousReaderProps {
  client?: KomgaClient | null;
  serverUrl?: string;
  authHeaders?: Record<string, string>;
  segments: ContinuousBookSegment[];
  initialBookId: string;
  initialPage: number;
  width: number;
  height: number;
  direction?: ReaderDirection;
  isDarkTheme: boolean;
  isReadlist?: boolean;
  hasNextBook: boolean;
  isLoadingNext?: boolean;
  nextBookError?: string | null;
  onRetryNextBook?: () => void;
  onPositionChange: (pos: ActiveStreamPosition) => void;
  onTap: (coords: { x: number; y: number }) => void;
}

type PageStreamItem = Extract<ContinuousStreamItem, { kind: 'page' }>;
type DividerStreamItem = Extract<ContinuousStreamItem, { kind: 'divider' }>;
type EndStreamItem = Extract<ContinuousStreamItem, { kind: 'end' }>;

function resolveStreamPageImageSource(
  item: PageStreamItem,
  client?: KomgaClient | null,
  serverUrl?: string,
  authHeaders?: Record<string, string>
) {
  if (client) {
    return resolvePageImageSource(
      client,
      item.bookId,
      item.page.number,
      item.downloadedBook
    );
  }

  const localUri = item.downloadedBook?.pageUris?.[item.page.number];
  if (localUri) {
    return { uri: localUri };
  }

  if (serverUrl) {
    const base = serverUrl.replace(/\/+$/, '');
    const uri = `${base}/api/v1/books/${item.bookId}/pages/${item.page.number}`;
    return authHeaders ? { uri, headers: authHeaders } : { uri };
  }

  return null;
}

const ContinuousPageRow = memo(function ContinuousPageRow({
  item,
  client,
  serverUrl,
  authHeaders,
  rowWidth,
  rowHeight,
  isDarkTheme,
  onTap,
}: {
  item: PageStreamItem;
  client?: KomgaClient | null;
  serverUrl?: string;
  authHeaders?: Record<string, string>;
  rowWidth: number;
  rowHeight: number;
  isDarkTheme: boolean;
  onTap: (pageX: number, pageY: number) => void;
}) {
  const { t } = useTranslation();
  const localUri = item.downloadedBook?.pageUris?.[item.page.number] ?? null;
  const isLocal = Boolean(localUri);
  const [loading, setLoading] = useState(!isLocal);
  const [failed, setFailed] = useState(false);
  const [retrySeed, setRetrySeed] = useState(0);

  const source = useMemo(
    () => resolveStreamPageImageSource(item, client, serverUrl, authHeaders),
    [item, client, serverUrl, authHeaders]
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
      onPress={(e: GestureResponderEvent) => {
        const pageX = e?.nativeEvent?.pageX ?? e?.nativeEvent?.locationX ?? 0;
        const pageY = e?.nativeEvent?.pageY ?? e?.nativeEvent?.locationY ?? 0;
        onTap(pageX, pageY);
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
            {t('reader.pageLoadError', { page: item.page.number })}
          </Text>
          <Pressable
            style={styles.retryBtn}
            onPress={(e) => {
              e?.stopPropagation?.();
              setFailed(false);
              setLoading(true);
              setRetrySeed((s) => s + 1);
            }}
          >
            <Text style={styles.retryBtnText}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <Image
            source={imageSource}
            recyclingKey={`${item.bookId}-${item.page.number}`}
            style={{ width: rowWidth, height: rowHeight }}
            contentFit="contain"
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

const ContinuousDividerRow = memo(function ContinuousDividerRow({
  item,
  width,
  isDarkTheme,
  onTap,
}: {
  item: DividerStreamItem;
  width: number;
  isDarkTheme: boolean;
  onTap: (pageX: number, pageY: number) => void;
}) {
  const { t } = useTranslation();
  const nextTitle = item.nextBook.metadata?.title || item.nextBook.name;

  return (
    <Pressable
      onPress={(e: GestureResponderEvent) => {
        const pageX = e?.nativeEvent?.pageX ?? e?.nativeEvent?.locationX ?? 0;
        const pageY = e?.nativeEvent?.pageY ?? e?.nativeEvent?.locationY ?? 0;
        onTap(pageX, pageY);
      }}
      style={[
        styles.dividerRow,
        {
          width,
          height: CONTINUOUS_DIVIDER_HEIGHT,
          borderColor: isDarkTheme ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)',
          backgroundColor: isDarkTheme
            ? 'rgba(255,255,255,0.04)'
            : 'rgba(0,0,0,0.04)',
        },
      ]}
    >
      <Text style={styles.dividerBadge}>{t('reader.nextBookBadge')}</Text>
      <Text
        style={[
          styles.dividerTitle,
          { color: isDarkTheme ? colors.text : '#111827' },
        ]}
        numberOfLines={1}
      >
        {nextTitle}
      </Text>
    </Pressable>
  );
});

const ContinuousEndFooterRow = memo(function ContinuousEndFooterRow({
  item,
  width,
  isDarkTheme,
  onRetryNextBook,
  onTap,
}: {
  item: EndStreamItem;
  width: number;
  isDarkTheme: boolean;
  onRetryNextBook?: () => void;
  onTap: (pageX: number, pageY: number) => void;
}) {
  const { t } = useTranslation();
  const mutedTextColor = isDarkTheme ? colors.textSecondary : '#4B5563';

  return (
    <Pressable
      onPress={(e: GestureResponderEvent) => {
        const pageX = e?.nativeEvent?.pageX ?? e?.nativeEvent?.locationX ?? 0;
        const pageY = e?.nativeEvent?.pageY ?? e?.nativeEvent?.locationY ?? 0;
        onTap(pageX, pageY);
      }}
      style={[
        styles.endFooterRow,
        { width, height: CONTINUOUS_END_FOOTER_HEIGHT },
      ]}
    >
      {item.isLoadingNext ? (
        <View style={styles.footerRowInner}>
          <ActivityIndicator
            size="small"
            color={isDarkTheme ? colors.primaryLight : colors.primary}
          />
          <Text style={[styles.footerText, { color: mutedTextColor }]}>
            {t('reader.loadingNextBook')}
          </Text>
        </View>
      ) : item.errorMessage ? (
        <View style={styles.footerErrorBox}>
          <Text style={[styles.footerText, { color: mutedTextColor }]}>
            {t('reader.nextBookError')}
          </Text>
          <Pressable
            style={styles.retryBtn}
            onPress={(e) => {
              e?.stopPropagation?.();
              onRetryNextBook?.();
            }}
          >
            <Text style={styles.retryBtnText}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      ) : !item.hasNextBook ? (
        <Text style={[styles.footerText, { color: mutedTextColor }]}>
          {item.isReadlist ? t('reader.endOfReadlist') : t('reader.endOfSeries')}
        </Text>
      ) : null}
    </Pressable>
  );
});

/**
 * Multi-book virtualized vertical reader for seamless continuous scrolling
 * within a book and across adjacent books in a series or readlist.
 */
export const ContinuousReader = forwardRef<
  ContinuousReaderHandle,
  ContinuousReaderProps
>(function ContinuousReader(
  {
    client,
    serverUrl,
    authHeaders,
    segments,
    initialBookId,
    initialPage,
    width,
    height,
    direction = 'LTR',
    isDarkTheme,
    isReadlist = false,
    hasNextBook,
    isLoadingNext = false,
    nextBookError = null,
    onRetryNextBook,
    onPositionChange,
    onTap,
  },
  ref
) {
  const { language } = useTranslation();
  const containerRef = useRef<React.ComponentRef<typeof View>>(null);
  const containerOriginRef = useRef({ x: 0, y: 0 });
  const listRef = useRef<FlatList<ContinuousStreamItem>>(null);
  const scrollOffsetRef = useRef(0);
  const activePositionRef = useRef<ActiveStreamPosition>({
    bookId: initialBookId,
    pageNumber: initialPage,
  });
  const onPositionChangeRef = useRef(onPositionChange);
  onPositionChangeRef.current = onPositionChange;
  const onTapRef = useRef(onTap);
  onTapRef.current = onTap;
  const realigningRef = useRef(false);
  const pendingRealignRef = useRef(false);
  const prevViewportKeyRef = useRef(`${width}x${height}`);

  const stream = useMemo(
    () =>
      buildContinuousStream(segments, {
        width,
        maxPageHeight: width > height ? height : undefined,
        isReadlist,
        hasNextBook,
        isLoadingNext,
        errorMessage: nextBookError,
      }),
    [segments, width, height, isReadlist, hasNextBook, isLoadingNext, nextBookError]
  );

  const streamRef = useRef(stream);
  streamRef.current = stream;

  const initialScrollLatchRef = useRef<{
    bookId: string;
    index: number;
  } | null>(null);

  if (
    initialScrollLatchRef.current &&
    initialScrollLatchRef.current.bookId !== initialBookId
  ) {
    initialScrollLatchRef.current = null;
  }

  if (
    initialScrollLatchRef.current === null &&
    stream.items.length > 0 &&
    width > 0 &&
    height > 0
  ) {
    const idx = findStreamIndexForBookPage(
      stream.items,
      initialBookId,
      initialPage
    );
    const clamped =
      idx >= 0 ? Math.max(0, Math.min(stream.items.length - 1, idx)) : 0;
    initialScrollLatchRef.current = { bookId: initialBookId, index: clamped };
    activePositionRef.current = {
      bookId: initialBookId,
      pageNumber: initialPage,
    };
  }

  const initialScrollIndex = initialScrollLatchRef.current?.index ?? 0;

  useEffect(() => {
    activePositionRef.current = {
      bookId: initialBookId,
      pageNumber: initialPage,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialBookId]);

  const measureContainerOrigin = useCallback(() => {
    if (typeof containerRef.current?.measureInWindow === 'function') {
      containerRef.current.measureInWindow((winX, winY) => {
        if (Number.isFinite(winX) && Number.isFinite(winY)) {
          containerOriginRef.current = { x: winX, y: winY };
        }
      });
    }
  }, []);

  const alignToActivePosition = useCallback(() => {
    const currentStream = streamRef.current;
    if (currentStream.items.length === 0 || width <= 0) return;
    const idx = findStreamIndexForBookPage(
      currentStream.items,
      activePositionRef.current.bookId,
      activePositionRef.current.pageNumber
    );
    if (idx < 0) return;
    const targetOffset = currentStream.offsets[idx] ?? 0;
    listRef.current?.scrollToOffset({ offset: targetOffset, animated: false });
    scrollOffsetRef.current = targetOffset;
  }, [width]);

  // Preserve (activeBookId, activePage) across orientation / viewport size changes
  useEffect(() => {
    measureContainerOrigin();
    const viewportKey = `${width}x${height}`;
    if (prevViewportKeyRef.current === viewportKey) {
      return;
    }
    prevViewportKeyRef.current = viewportKey;
    if (streamRef.current.items.length === 0 || width <= 0) {
      return;
    }

    realigningRef.current = true;
    pendingRealignRef.current = true;
    const raf = requestAnimationFrame(() => {
      alignToActivePosition();
      pendingRealignRef.current = false;
      setTimeout(() => {
        realigningRef.current = false;
      }, 60);
    });

    return () => {
      cancelAnimationFrame(raf);
      realigningRef.current = false;
      pendingRealignRef.current = false;
    };
  }, [width, height, measureContainerOrigin, alignToActivePosition]);

  const handleListLayout = useCallback(() => {
    measureContainerOrigin();
    if (!pendingRealignRef.current) return;
    pendingRealignRef.current = false;
    alignToActivePosition();
  }, [measureContainerOrigin, alignToActivePosition]);

  const handleRowTap = useCallback((pageX: number, pageY: number) => {
    let origin = containerOriginRef.current;
    if (typeof containerRef.current?.measureInWindow === 'function') {
      containerRef.current.measureInWindow((winX, winY) => {
        if (Number.isFinite(winX) && Number.isFinite(winY)) {
          const nextOrigin = { x: winX, y: winY };
          containerOriginRef.current = nextOrigin;
          origin = nextOrigin;
        }
      });
    }
    onTapRef.current({
      x: pageX - origin.x,
      y: pageY - origin.y,
    });
  }, []);

  useImperativeHandle(ref, () => ({
    goToBookPage: (bookId: string, pageNumber: number, animated = true) => {
      const currentStream = streamRef.current;
      const idx = findStreamIndexForBookPage(
        currentStream.items,
        bookId,
        pageNumber
      );
      if (idx < 0) return;
      const targetOffset = currentStream.offsets[idx] ?? 0;
      activePositionRef.current = { bookId, pageNumber };
      scrollOffsetRef.current = targetOffset;
      listRef.current?.scrollToOffset({ offset: targetOffset, animated });
      onPositionChangeRef.current({ bookId, pageNumber });
    },
    scrollBy: (deltaY: number) => {
      const target = Math.max(0, scrollOffsetRef.current + deltaY);
      scrollOffsetRef.current = target;
      listRef.current?.scrollToOffset({ offset: target, animated: true });
    },
  }));

  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 35,
  }).current;

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: StreamViewToken[] }) => {
      if (realigningRef.current || viewableItems.length === 0) return;
      const pos = resolveActiveStreamPosition(viewableItems);
      if (!pos) return;
      if (
        pos.bookId !== activePositionRef.current.bookId ||
        pos.pageNumber !== activePositionRef.current.pageNumber
      ) {
        activePositionRef.current = pos;
        onPositionChangeRef.current(pos);
      }
    },
    []
  );

  if (stream.items.length === 0 || width <= 0 || height <= 0) {
    return <View style={styles.container} />;
  }

  return (
    <View
      ref={containerRef}
      collapsable={false}
      style={styles.container}
      onLayout={measureContainerOrigin}
    >
      <FlatList
        ref={listRef}
        style={{ width, height }}
        data={stream.items}
        extraData={`${width}x${height}-${direction}-${isDarkTheme}-${segments.length}-${hasNextBook ? 1 : 0}-${isLoadingNext ? 1 : 0}-${nextBookError ?? ''}-${language}`}
        keyExtractor={(item) => item.key}
        showsVerticalScrollIndicator={false}
        removeClippedSubviews
        initialScrollIndex={initialScrollIndex}
        windowSize={5}
        initialNumToRender={3}
        maxToRenderPerBatch={3}
        onLayout={handleListLayout}
        getItemLayout={(_data, index) => ({
          length: stream.heights[index] ?? Math.round(width * 1.45),
          offset: stream.offsets[index] ?? 0,
          index,
        })}
        onScroll={(e) => {
          scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={32}
        onScrollToIndexFailed={(info) => {
          const fallbackOffset =
            streamRef.current.offsets[info.index] ??
            info.averageItemLength * info.index;
          listRef.current?.scrollToOffset({
            offset: fallbackOffset,
            animated: false,
          });
        }}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewableItemsChanged}
        renderItem={({ item, index }) => {
          if (item.kind === 'divider') {
            return (
              <ContinuousDividerRow
                item={item}
                width={width}
                isDarkTheme={isDarkTheme}
                onTap={handleRowTap}
              />
            );
          }
          if (item.kind === 'end') {
            return (
              <ContinuousEndFooterRow
                item={item}
                width={width}
                isDarkTheme={isDarkTheme}
                onRetryNextBook={onRetryNextBook}
                onTap={handleRowTap}
              />
            );
          }
          return (
            <ContinuousPageRow
              item={item}
              client={client}
              serverUrl={serverUrl}
              authHeaders={authHeaders}
              rowWidth={width}
              rowHeight={stream.heights[index] ?? Math.round(width * 1.45)}
              isDarkTheme={isDarkTheme}
              onTap={handleRowTap}
            />
          );
        }}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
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
  dividerRow: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    gap: 4,
    borderTopWidth: 1,
    borderBottomWidth: 1,
  },
  dividerBadge: {
    color: colors.primaryLight,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  dividerTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  endFooterRow: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  footerRowInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  footerErrorBox: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  footerText: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
});
