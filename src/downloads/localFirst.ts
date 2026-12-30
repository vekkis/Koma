import type { AuthenticatedImageSource, KomgaClient } from '@/api/komgaClient';
import {
  type AppLanguage,
  DEFAULT_LANGUAGE,
  getCurrentLanguage,
  isSupportedLanguage,
} from '@/i18n';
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
    return { uri: localUri };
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
    return { uri: localUri };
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
    return { uri: downloaded.coverUri };
  }
  return client ? client.getBookThumbnail(bookId) : null;
}

/**
 * Formats a byte count using locale-appropriate units (English B/KB/MB/GB by
 * default, or Finnish t/kt/Mt/Gt when `language` is `'fi'`).
 */
export function formatBytes(
  bytes: number,
  language: AppLanguage = getCurrentLanguage()
): string {
  const lang = isSupportedLanguage(language) ? language : DEFAULT_LANGUAGE;
  const isFi = lang === 'fi';
  const unitB = isFi ? 't' : 'B';
  const unitKB = isFi ? 'kt' : 'KB';
  const unitMB = isFi ? 'Mt' : 'MB';
  const unitGB = isFi ? 'Gt' : 'GB';
  const formatDecimal = (value: number, decimals: number) => {
    const fixed = value.toFixed(decimals);
    return isFi ? fixed.replace('.', ',') : fixed;
  };

  if (!Number.isFinite(bytes) || bytes <= 0) {
    return `0 ${unitMB}`;
  }
  const kb = 1024;
  const mb = kb * 1024;
  const gb = mb * 1024;
  if (bytes >= gb) {
    return `${formatDecimal(bytes / gb, 2)} ${unitGB}`;
  }
  if (bytes >= mb) {
    return `${formatDecimal(bytes / mb, 1)} ${unitMB}`;
  }
  if (bytes >= kb) {
    return `${Math.round(bytes / kb)} ${unitKB}`;
  }
  return `${bytes} ${unitB}`;
}
