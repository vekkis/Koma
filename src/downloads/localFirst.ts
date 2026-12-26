import type { AuthenticatedImageSource, KomgaClient } from '@/api/komgaClient';
import type { DownloadedBookRecord } from './types';

export function isBookFullyDownloaded(
  record?: DownloadedBookRecord | null
): record is DownloadedBookRecord {
  return Boolean(record && record.status === 'completed' && record.pagesCount > 0);
}

/**
 * Resolves a book page image local-first: returns the downloaded file:// URI
 * with no auth headers if available, falling back to Komga server URL.
 */
export function resolvePageImageSource(
  client: KomgaClient | null,
  bookId: string,
  pageNumber: number,
  downloaded?: DownloadedBookRecord | null
): AuthenticatedImageSource | null {
  const localUri = downloaded?.pageUris?.[pageNumber];
  if (localUri) {
    return { uri: localUri, headers: {} };
  }
  return client ? client.getBookPageImage(bookId, pageNumber) : null;
}

/**
 * Resolves a scrubber page thumbnail local-first: uses the local page image
 * when downloaded so scrubbing never hits the network.
 */
export function resolvePageThumbnailSource(
  client: KomgaClient | null,
  bookId: string,
  pageNumber: number,
  downloaded?: DownloadedBookRecord | null
): AuthenticatedImageSource | null {
  const localUri = downloaded?.pageUris?.[pageNumber];
  if (localUri) {
    return { uri: localUri, headers: {} };
  }
  return client ? client.getBookPageThumbnail(bookId, pageNumber) : null;
}

/**
 * Resolves a book cover thumbnail local-first.
 */
export function resolveBookCoverSource(
  client: KomgaClient | null,
  bookId: string,
  downloaded?: DownloadedBookRecord | null
): AuthenticatedImageSource | null {
  if (downloaded?.coverUri) {
    return { uri: downloaded.coverUri, headers: {} };
  }
  return client ? client.getBookThumbnail(bookId) : null;
}

/**
 * Formats byte count in Finnish units (t, kt, Mt, Gt).
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Mt';
  const kb = 1024;
  const mb = kb * 1024;
  const gb = mb * 1024;
  if (bytes >= gb) {
    return `${(bytes / gb).toFixed(2).replace('.', ',')} Gt`;
  }
  if (bytes >= mb) {
    return `${(bytes / mb).toFixed(1).replace('.', ',')} Mt`;
  }
  if (bytes >= kb) {
    return `${Math.round(bytes / kb)} kt`;
  }
  return `${bytes} t`;
}
