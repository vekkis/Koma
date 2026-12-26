import { QueryClient } from '@tanstack/react-query';

import type { BookDto } from '@/api/types';
import { useAuthStore } from '@/auth/authStore';
import { downloadManager } from '@/downloads/downloadService';
import { ProgressSyncManager, useSyncStore } from './progressSyncManager';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 10 * 60_000,
      retry: (failureCount, error) => {
        if (
          error &&
          typeof error === 'object' &&
          'isAuthError' in error &&
          (error as { isAuthError?: boolean }).isAuthError
        ) {
          return false;
        }
        return failureCount < 2;
      },
    },
  },
});

export const progressSyncManager = new ProgressSyncManager({
  getClient: () => useAuthStore.getState().client,
  onProgressSynced: (bookId, page, completed, lastModified) => {
    downloadManager.updateBookReadProgress(
      bookId,
      page,
      completed,
      lastModified ?? undefined
    );
    // Update cached book entry in place instead of refetching over network on every page turn
    queryClient.setQueryData<BookDto | undefined>(['book', bookId], (old) => {
      if (!old) return old;
      const now = lastModified ?? new Date().toISOString();
      return {
        ...old,
        readProgress: {
          page,
          completed,
          readDate: now,
          created: old.readProgress?.created ?? now,
          lastModified: now,
        },
      };
    });
    // Defer shelf invalidations while this book is open (ReaderScreen invalidates on exit)
    if (progressSyncManager.getOpenBookId() !== bookId) {
      void queryClient.invalidateQueries({ queryKey: ['keepReading'] });
      void queryClient.invalidateQueries({ queryKey: ['onDeck'] });
      void queryClient.invalidateQueries({ queryKey: ['series'] });
      void queryClient.invalidateQueries({ queryKey: ['seriesBooks'] });
      void queryClient.invalidateQueries({ queryKey: ['readListBooks'] });
    }
  },
  onAuthError: (message) => {
    useAuthStore.setState({ authError: message });
  },
});

progressSyncManager.subscribe((snapshot) => {
  useSyncStore.getState().setSnapshot(snapshot);
});
