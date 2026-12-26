import { QueryClient } from '@tanstack/react-query';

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
    void downloadManager.updateBookReadProgress(
      bookId,
      page,
      completed,
      lastModified ?? undefined
    );
    void queryClient.invalidateQueries({ queryKey: ['book', bookId] });
    void queryClient.invalidateQueries({ queryKey: ['keepReading'] });
    void queryClient.invalidateQueries({ queryKey: ['onDeck'] });
    void queryClient.invalidateQueries({ queryKey: ['series'] });
    void queryClient.invalidateQueries({ queryKey: ['seriesBooks'] });
    void queryClient.invalidateQueries({ queryKey: ['readListBooks'] });
  },
  onAuthError: (message) => {
    useAuthStore.setState({ authError: message });
  },
});

progressSyncManager.subscribe((snapshot) => {
  useSyncStore.getState().setSnapshot(snapshot);
});
