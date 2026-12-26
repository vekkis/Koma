import { create } from 'zustand';

import {
  type AppUpdateInfo,
  checkForAppUpdate,
  downloadAndInstallApk,
  type DownloadUpdateProgress,
} from './githubUpdater';

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up_to_date'
  | 'downloading'
  | 'installing'
  | 'error';

export interface UpdateStoreState {
  status: UpdateStatus;
  updateInfo: AppUpdateInfo | null;
  progress: DownloadUpdateProgress | null;
  errorMessage: string | null;
  dismissedTag: string | null;
  lastCheckedAt: string | null;

  checkForUpdates: (silent?: boolean) => Promise<AppUpdateInfo | null>;
  downloadAndInstall: () => Promise<void>;
  cancelDownload: () => void;
  dismissBanner: () => void;
}

let activeAbortController: AbortController | null = null;

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  if ('name' in err && (err as { name?: string }).name === 'AbortError') {
    return true;
  }
  const msg = err instanceof Error ? err.message : '';
  return /abort|cancel/i.test(msg);
}

export const useUpdateStore = create<UpdateStoreState>((set, get) => ({
  status: 'idle',
  updateInfo: null,
  progress: null,
  errorMessage: null,
  dismissedTag: null,
  lastCheckedAt: null,

  checkForUpdates: async (silent = false) => {
    const currentStatus = get().status;
    if (currentStatus === 'checking' || currentStatus === 'downloading') {
      return get().updateInfo;
    }

    if (!silent) {
      set({ status: 'checking', errorMessage: null });
    }

    try {
      const info = await checkForAppUpdate();
      const now = new Date().toISOString();
      if (info && info.hasUpdate) {
        set({
          status: 'available',
          updateInfo: info,
          errorMessage: null,
          lastCheckedAt: now,
        });
      } else {
        set({
          status: silent ? 'idle' : 'up_to_date',
          updateInfo: info,
          errorMessage: null,
          lastCheckedAt: now,
        });
      }
      return info;
    } catch (err) {
      if (silent) {
        set({ status: 'idle' });
      } else {
        const message =
          err instanceof Error
            ? err.message
            : 'Päivitysten tarkistus epäonnistui.';
        set({
          status: 'error',
          errorMessage: message,
        });
      }
      return null;
    }
  },

  downloadAndInstall: async () => {
    const info = get().updateInfo;
    if (!info || get().status === 'downloading') return;

    const controller = new AbortController();
    activeAbortController = controller;

    set({
      status: 'downloading',
      progress: {
        bytesWritten: 0,
        totalBytes: info.apkSizeBytes,
        percent: 0,
      },
      errorMessage: null,
    });

    try {
      await downloadAndInstallApk(info, {
        signal: controller.signal,
        onProgress: (progress) => {
          set({ progress });
        },
        onBeforeInstall: () => {
          set({ status: 'installing' });
        },
      });
      set({ status: 'available', progress: null });
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) {
        set({ status: 'available', progress: null, errorMessage: null });
      } else {
        const message =
          err instanceof Error
            ? err.message
            : 'Päivityksen lataus tai asennus epäonnistui.';
        set({ status: 'error', progress: null, errorMessage: message });
      }
    } finally {
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
    }
  },

  cancelDownload: () => {
    activeAbortController?.abort();
  },

  dismissBanner: () => {
    const tag = get().updateInfo?.latestTag ?? null;
    set({ dismissedTag: tag });
  },
}));
