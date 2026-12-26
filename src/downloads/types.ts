import type { BookDto, PageDto, ReadingDirection } from '@/api/types';

export type DownloadStatus = 'queued' | 'downloading' | 'completed' | 'error';

export interface DownloadedBookRecord {
  bookId: string;
  seriesId: string;
  seriesTitle: string;
  bookTitle: string;
  bookNumber: number;
  pagesCount: number;
  status: DownloadStatus;
  downloadedPages: number;
  sizeBytes: number;
  coverUri: string | null;
  pageUris: Record<number, string>;
  seriesReadingDirection?: ReadingDirection;
  bookSnapshot: BookDto;
  pagesSnapshot: PageDto[];
  downloadedAt: string;
  errorMessage?: string;
}

export interface DownloadSnapshot {
  books: Record<string, DownloadedBookRecord>;
  totalBytes: number;
  completedCount: number;
  activeDownloadId: string | null;
}
