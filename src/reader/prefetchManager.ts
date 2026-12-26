import NetInfo from '@react-native-community/netinfo';
import { Image } from 'expo-image';

import type { KomgaClient } from '@/api/komgaClient';

export interface PrefetchWindowOptions {
  client: KomgaClient;
  bookId: string;
  currentPage: number;
  totalPages: number;
  wifiAhead: number;
  cellularAhead: number;
}

const prefetchedByBook = new Map<string, Set<number>>();

function getBookSet(bookId: string): Set<number> {
  let set = prefetchedByBook.get(bookId);
  if (!set) {
    set = new Set<number>();
    prefetchedByBook.set(bookId, set);
  }
  return set;
}

export function clearPrefetchCacheForBook(bookId: string): void {
  prefetchedByBook.delete(bookId);
}

/**
 * Prefetches nearby comic/manga pages into expo-image memory-disk cache
 * using a sliding window sized according to Wi-Fi vs cellular connection.
 */
export async function prefetchSurroundingPages(
  options: PrefetchWindowOptions
): Promise<number[]> {
  const { client, bookId, currentPage, totalPages, wifiAhead, cellularAhead } = options;
  if (totalPages <= 0) {
    return [];
  }

  let isWifi = true;
  try {
    const netState = await NetInfo.fetch();
    if (netState.isConnected === false) {
      return [];
    }
    isWifi = netState.type === 'wifi' || netState.type === 'ethernet';
  } catch {
    isWifi = true;
  }

  const ahead = isWifi ? Math.max(0, wifiAhead) : Math.max(0, cellularAhead);
  const behind = isWifi ? 2 : 1;

  const seen = getBookSet(bookId);
  const targetPages: number[] = [];

  for (let offset = 1; offset <= ahead; offset++) {
    const p = currentPage + offset;
    if (p >= 1 && p <= totalPages && !seen.has(p)) {
      targetPages.push(p);
    }
  }
  for (let offset = 1; offset <= behind; offset++) {
    const p = currentPage - offset;
    if (p >= 1 && p <= totalPages && !seen.has(p)) {
      targetPages.push(p);
    }
  }

  if (targetPages.length === 0) {
    return [];
  }

  for (const p of targetPages) {
    seen.add(p);
  }

  const urls = targetPages.map((p) => client.getBookPageImage(bookId, p).uri);
  const headers = client.getAuthHeaders();

  try {
    await Image.prefetch(urls, {
      cachePolicy: 'memory-disk',
      headers,
    });
  } catch {
    // Allow failed pages to be retried on next turn
    for (const p of targetPages) {
      seen.delete(p);
    }
  }

  return targetPages;
}

export interface LocalPrefetchOptions {
  bookId: string;
  pageUris: Record<number, string>;
  currentPage: number;
  totalPages: number;
  ahead?: number;
  behind?: number;
}

/**
 * Pre-decodes nearby downloaded local file:// pages into expo-image's RAM cache
 * with zero network traffic so page turns and tablet spreads render instantaneously.
 */
export async function prefetchLocalPages(
  options: LocalPrefetchOptions
): Promise<number[]> {
  const { bookId, pageUris, currentPage, totalPages, ahead = 4, behind = 2 } = options;
  if (totalPages <= 0) {
    return [];
  }

  const seen = getBookSet(bookId);
  const targetPages: number[] = [];

  for (let offset = 1; offset <= ahead; offset++) {
    const p = currentPage + offset;
    if (p >= 1 && p <= totalPages && pageUris[p] && !seen.has(p)) {
      targetPages.push(p);
    }
  }
  for (let offset = 1; offset <= behind; offset++) {
    const p = currentPage - offset;
    if (p >= 1 && p <= totalPages && pageUris[p] && !seen.has(p)) {
      targetPages.push(p);
    }
  }

  if (targetPages.length === 0) {
    return [];
  }

  for (const p of targetPages) {
    seen.add(p);
  }

  const uris = targetPages.map((p) => pageUris[p]);
  try {
    await Image.prefetch(uris, {
      cachePolicy: 'memory',
    });
  } catch {
    for (const p of targetPages) {
      seen.delete(p);
    }
  }

  return targetPages;
}
