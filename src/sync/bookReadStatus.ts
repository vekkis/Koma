import type { KomgaClient } from '@/api/komgaClient';
import type { BookDto } from '@/api/types';

export interface MarkBookReadOptions {
  updateOfflineRecord?: (
    bookId: string,
    page: number,
    completed: boolean
  ) => void;
}

export interface MarkBooksBatchOptions extends MarkBookReadOptions {
  concurrency?: number;
}

export interface MarkBooksBatchResult {
  succeeded: number;
  failed: number;
}

const DEFAULT_BATCH_CONCURRENCY = 5;

const READ_PROGRESS_QUERY_KEYS: readonly string[][] = [
  ['seriesDetail'],
  ['seriesBooks'],
  ['series'],
  ['readListBooks'],
  ['book'],
  ['keepReading'],
  ['onDeck'],
];

/**
 * Marks a single book as read (completed on its last page) or unread
 * (deletes read progress on Komga) and keeps any offline download snapshot in sync.
 */
export async function markBookReadState(
  client: Pick<KomgaClient, 'updateReadProgress' | 'deleteReadProgress'>,
  book: Pick<BookDto, 'id' | 'media'>,
  read: boolean,
  options?: MarkBookReadOptions
): Promise<void> {
  if (read) {
    const totalPages = Math.max(1, book.media?.pagesCount || 1);
    await client.updateReadProgress(book.id, {
      page: totalPages,
      completed: true,
    });
    options?.updateOfflineRecord?.(book.id, totalPages, true);
  } else {
    await client.deleteReadProgress(book.id);
    options?.updateOfflineRecord?.(book.id, 0, false);
  }
}

/**
 * Marks multiple books as read or unread with bounded concurrency so batch
 * selections stay fast without overwhelming the Komga server.
 */
export async function markBooksReadState(
  client: Pick<KomgaClient, 'updateReadProgress' | 'deleteReadProgress'>,
  books: Array<Pick<BookDto, 'id' | 'media'>>,
  read: boolean,
  options?: MarkBooksBatchOptions
): Promise<MarkBooksBatchResult> {
  if (books.length === 0) {
    return { succeeded: 0, failed: 0 };
  }

  const concurrency = Math.max(
    1,
    Math.min(options?.concurrency ?? DEFAULT_BATCH_CONCURRENCY, books.length)
  );
  let cursor = 0;
  let succeeded = 0;
  let failed = 0;

  const worker = async (): Promise<void> => {
    while (cursor < books.length) {
      const idx = cursor++;
      try {
        await markBookReadState(client, books[idx], read, options);
        succeeded += 1;
      } catch {
        failed += 1;
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return { succeeded, failed };
}

/**
 * Invalidates all React Query caches affected by read-progress mutations.
 */
export async function invalidateReadProgressQueries(qc: {
  invalidateQueries: (filters: { queryKey: string[] }) => Promise<unknown>;
}): Promise<void> {
  await Promise.all(
    READ_PROGRESS_QUERY_KEYS.map((queryKey) =>
      qc.invalidateQueries({ queryKey })
    )
  );
}
