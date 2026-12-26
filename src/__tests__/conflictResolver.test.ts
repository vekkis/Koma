import type { ReadProgressDto } from '@/api/types';
import {
  type PendingProgressItem,
  resolveProgressConflict,
} from '@/sync/conflictResolver';

function makeLocal(overrides?: Partial<PendingProgressItem>): PendingProgressItem {
  return {
    bookId: 'book-1',
    page: 16,
    completed: false,
    clientUpdatedAt: '2026-12-26T12:00:00.000Z',
    baseServerLastModified: '2026-12-26T10:00:00.000Z',
    retryCount: 1,
    ...overrides,
  };
}

function makeServer(overrides?: Partial<ReadProgressDto>): ReadProgressDto {
  return {
    page: 14,
    completed: false,
    readDate: '2026-12-26T10:00:00.000Z',
    created: '2026-12-26T09:00:00.000Z',
    lastModified: '2026-12-26T10:00:00.000Z',
    ...overrides,
  };
}

describe('conflictResolver', () => {
  test('pushes local when server has no progress yet', () => {
    expect(resolveProgressConflict(makeLocal(), null, false)).toEqual({
      action: 'push_local',
    });
  });

  test('pushes local when server lastModified matches base', () => {
    const decision = resolveProgressConflict(makeLocal(), makeServer(), true);
    expect(decision).toEqual({ action: 'push_local' });
  });

  test('accepts server when both sides converged to same page and completion', () => {
    const decision = resolveProgressConflict(
      makeLocal({ page: 22 }),
      makeServer({ page: 22, lastModified: '2026-12-26T11:30:00.000Z' }),
      true
    );
    expect(decision).toEqual({
      action: 'accept_server',
      serverPage: 22,
      serverCompleted: false,
      serverLastModified: '2026-12-26T11:30:00.000Z',
    });
  });

  test('prompts user when another device updated progress while book is open', () => {
    const decision = resolveProgressConflict(
      makeLocal({ page: 16 }),
      makeServer({ page: 22, lastModified: '2026-12-26T12:05:00.000Z' }),
      true
    );
    expect(decision.action).toBe('prompt_user');
    if (decision.action === 'prompt_user') {
      expect(decision.localPage).toBe(16);
      expect(decision.serverPage).toBe(22);
    }
  });

  test('accepts newer server progress during background flush', () => {
    const decision = resolveProgressConflict(
      makeLocal({ page: 16, clientUpdatedAt: '2026-12-26T12:00:00.000Z' }),
      makeServer({ page: 22, completed: false, lastModified: '2026-12-26T12:10:00.000Z' }),
      false
    );
    expect(decision).toEqual({
      action: 'accept_server',
      serverPage: 22,
      serverCompleted: false,
      serverLastModified: '2026-12-26T12:10:00.000Z',
    });
  });

  test('prompts user in background if local edit is newer but server also changed', () => {
    const decision = resolveProgressConflict(
      makeLocal({ page: 16, clientUpdatedAt: '2026-12-26T12:15:00.000Z' }),
      makeServer({ page: 20, completed: true, lastModified: '2026-12-26T12:05:00.000Z' }),
      false
    );
    expect(decision.action).toBe('prompt_user');
    if (decision.action === 'prompt_user') {
      expect(decision.serverCompleted).toBe(true);
    }
  });

  test('ignores self-echo when server matches lastSynced state written by this device', () => {
    const decision = resolveProgressConflict(
      makeLocal({ page: 13, baseServerLastModified: '2026-12-26T10:00:00.000Z' }),
      makeServer({ page: 12, completed: false, lastModified: '2026-12-26T10:00:05.000Z' }),
      true,
      { page: 12, completed: false }
    );
    expect(decision).toEqual({ action: 'push_local' });
  });
});
