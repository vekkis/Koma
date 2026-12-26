import { useAuthStore } from '@/auth/authStore';
import { DownloadManager, useDownloadStore } from './downloadManager';

export const downloadManager = new DownloadManager({
  getClient: () => useAuthStore.getState().client,
});

downloadManager.subscribe((snapshot) => {
  useDownloadStore.getState().setSnapshot(snapshot);
});
