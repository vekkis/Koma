import type { ReadProgressDto } from '@/api/types';

export interface PendingProgressItem {
  bookId: string;
  page: number;
  completed: boolean;
  clientUpdatedAt: string;
  baseServerLastModified: string | null;
  retryCount: number;
  /** True only when the update waited offline or retried after a network error. */
  wasOffline?: boolean;
}

export interface LastSyncedProgress {
  page: number;
  completed: boolean;
}

export interface SyncConflict {
  bookId: string;
  localPage: number;
  localCompleted: boolean;
  serverPage: number;
  serverCompleted: boolean;
  serverLastModified: string;
  detectedAt: string;
}

export type ConflictDecision =
  | { action: 'push_local' }
  | {
      action: 'accept_server';
      serverPage: number;
      serverCompleted: boolean;
      serverLastModified: string;
    }
  | {
      action: 'prompt_user';
      localPage: number;
      localCompleted: boolean;
      serverPage: number;
      serverCompleted: boolean;
      serverLastModified: string;
    };

/**
 * Pure 3-way conflict resolver comparing a pending local progress update
 * against the server's current ReadProgressDto.
 */
export function resolveProgressConflict(
  local: PendingProgressItem,
  server: ReadProgressDto | null,
  isBookCurrentlyOpen: boolean,
  lastSynced?: LastSyncedProgress | null
): ConflictDecision {
  // No server progress exists yet -> safe to push local progress.
  if (!server) {
    return { action: 'push_local' };
  }

  // Server has not changed since we started reading from this base -> safe to push.
  if (server.lastModified === local.baseServerLastModified) {
    return { action: 'push_local' };
  }

  // Server state matches the last progress THIS device successfully wrote (self-echo)
  // -> safe to push newer local page without raising a conflict.
  if (
    lastSynced &&
    server.page === lastSynced.page &&
    server.completed === lastSynced.completed
  ) {
    return { action: 'push_local' };
  }

  // Both sides already agree on page and completion status -> accept server state.
  if (server.page === local.page && server.completed === local.completed) {
    return {
      action: 'accept_server',
      serverPage: server.page,
      serverCompleted: server.completed,
      serverLastModified: server.lastModified,
    };
  }

  // Another device modified this book's progress while we had pending local edits.
  if (isBookCurrentlyOpen) {
    return {
      action: 'prompt_user',
      localPage: local.page,
      localCompleted: local.completed,
      serverPage: server.page,
      serverCompleted: server.completed,
      serverLastModified: server.lastModified,
    };
  }

  // Background flush: compare timestamps.
  const serverTime = Date.parse(server.lastModified);
  const localTime = Date.parse(local.clientUpdatedAt);

  if (Number.isFinite(serverTime) && Number.isFinite(localTime) && serverTime > localTime) {
    return {
      action: 'accept_server',
      serverPage: server.page,
      serverCompleted: server.completed,
      serverLastModified: server.lastModified,
    };
  }

  // Local change is newer (or timestamps tied/unparseable) while server also moved:
  // ask user rather than silently overwriting another device's progress.
  return {
    action: 'prompt_user',
    localPage: local.page,
    localCompleted: local.completed,
    serverPage: server.page,
    serverCompleted: server.completed,
    serverLastModified: server.lastModified,
  };
}
