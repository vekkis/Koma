import { Image, type ImageContentFit } from 'expo-image';
import React, { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import type { KomgaClient } from '@/api/komgaClient';
import { resolvePageImageSource } from '@/downloads/localFirst';
import type { DownloadedBookRecord } from '@/downloads/types';
import type { ReaderSpread } from '@/reader/spreadEngine';
import type { FitMode } from '@/store/settingsStore';

function getSingleContentFit(fitMode: FitMode): ImageContentFit {
  switch (fitMode) {
    case 'width':
      return 'cover';
    case 'height':
      return 'contain';
    default:
      return 'contain';
  }
}

export interface SpreadHalfRendererProps {
  client: KomgaClient | null;
  bookId: string;
  spread: ReaderSpread;
  side: 'left' | 'right';
  halfWidth: number;
  height: number;
  backgroundColor: string;
  downloadedBook?: DownloadedBookRecord | null;
}

/**
 * Renders one clipped half (`left` or `right`) of a 2-page spread or wide
 * double-page comic image so the center-spine 3D book flip stays crisp and opaque.
 */
export const SpreadHalfRenderer = memo(function SpreadHalfRenderer({
  client,
  bookId,
  spread,
  side,
  halfWidth,
  height,
  backgroundColor,
  downloadedBook,
}: SpreadHalfRendererProps) {
  const isDouble = spread.displayPages.length === 2;
  const page = isDouble
    ? side === 'left'
      ? spread.displayPages[0]
      : spread.displayPages[1]
    : spread.displayPages[0];

  const isLocal = Boolean(page && downloadedBook?.pageUris?.[page.number]);

  const imageSource = useMemo(() => {
    if (!page) return null;
    const src = resolvePageImageSource(client, bookId, page.number, downloadedBook);
    if (!src) return null;
    if (isLocal) {
      return { uri: src.uri };
    }
    return src.headers ? { uri: src.uri, headers: src.headers } : { uri: src.uri };
  }, [client, bookId, page, downloadedBook, isLocal]);

  if (!page || !imageSource || halfWidth <= 0 || height <= 0) {
    return (
      <View
        style={[
          styles.halfContainer,
          { width: halfWidth, height, backgroundColor },
        ]}
      />
    );
  }

  // Wide single image split cleanly at the center spine
  if (!isDouble && spread.isWide) {
    const fullWidth = halfWidth * 2;
    return (
      <View
        style={[
          styles.halfContainer,
          { width: halfWidth, height, backgroundColor },
        ]}
      >
        <Image
          source={imageSource}
          style={[
            styles.wideImage,
            {
              width: fullWidth,
              height,
              left: side === 'right' ? -halfWidth : 0,
            },
          ]}
          contentFit="contain"
          cachePolicy={isLocal ? 'memory' : 'memory-disk'}
          priority="high"
          transition={0}
        />
      </View>
    );
  }

  return (
    <View
      style={[
        styles.halfContainer,
        { width: halfWidth, height, backgroundColor },
      ]}
    >
      <Image
        source={imageSource}
        style={{ width: halfWidth, height }}
        contentFit="contain"
        contentPosition={
          isDouble
            ? side === 'left'
              ? { right: 0 }
              : { left: 0 }
            : undefined
        }
        cachePolicy={isLocal ? 'memory' : 'memory-disk'}
        priority="high"
        transition={0}
      />
    </View>
  );
});

export interface FullSpreadStaticViewProps {
  client: KomgaClient | null;
  bookId: string;
  spread: ReaderSpread;
  width: number;
  height: number;
  fitMode: FitMode;
  backgroundColor: string;
  downloadedBook?: DownloadedBookRecord | null;
}

/**
 * Lightweight, gesture-free opaque renderer for an entire spread used as the
 * underneath / moving layer during single-page `'book'` or `'cover'` turns.
 */
export const FullSpreadStaticView = memo(function FullSpreadStaticView({
  client,
  bookId,
  spread,
  width,
  height,
  fitMode,
  backgroundColor,
  downloadedBook,
}: FullSpreadStaticViewProps) {
  const isDouble = spread.displayPages.length === 2;
  const tileWidth = isDouble ? Math.floor(width / 2) : width;

  return (
    <View
      style={[
        styles.fullRow,
        { width, height, backgroundColor },
      ]}
    >
      {spread.displayPages.map((page, idx) => {
        const isLocal = Boolean(downloadedBook?.pageUris?.[page.number]);
        const src = resolvePageImageSource(
          client,
          bookId,
          page.number,
          downloadedBook
        );
        const imageSource = src
          ? isLocal
            ? { uri: src.uri }
            : src.headers
              ? { uri: src.uri, headers: src.headers }
              : { uri: src.uri }
          : null;

        const hasDims = Boolean(
          page.width && page.height && page.width > 0 && page.height > 0
        );
        const widthFitHeight =
          hasDims && page.width && page.height
            ? Math.round(tileWidth * (page.height / page.width))
            : height;
        const isWidthFitSingle = fitMode === 'width' && !isDouble;

        return (
          <View
            key={`${bookId}-static-${page.number}`}
            style={[styles.tile, { width: tileWidth, height }]}
          >
            {imageSource ? (
              <Image
                source={imageSource}
                style={{
                  width: tileWidth,
                  height: isWidthFitSingle ? widthFitHeight : height,
                }}
                contentFit={
                  isWidthFitSingle
                    ? 'contain'
                    : isDouble
                      ? 'contain'
                      : getSingleContentFit(fitMode)
                }
                contentPosition={
                  !isDouble
                    ? undefined
                    : idx === 0
                      ? { right: 0 }
                      : { left: 0 }
                }
                cachePolicy={isLocal ? 'memory' : 'memory-disk'}
                priority="high"
                transition={0}
              />
            ) : null}
          </View>
        );
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  halfContainer: {
    overflow: 'hidden',
    position: 'relative',
  },
  wideImage: {
    position: 'absolute',
    top: 0,
  },
  fullRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  tile: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
