import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const { sourceSnapshotFindManyMock, sourceSnapshotUpdateManyMock, rebuildSourceIndexMock } = vi.hoisted(() => ({
  sourceSnapshotFindManyMock: vi.fn(),
  sourceSnapshotUpdateManyMock: vi.fn(),
  rebuildSourceIndexMock: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    sourceSnapshot: {
      findMany: sourceSnapshotFindManyMock,
      updateMany: sourceSnapshotUpdateManyMock,
    },
  },
}));

vi.mock('@/lib/server/source-index-builder', () => ({
  MAX_INDEX_ATTEMPTS: 3,
  rebuildSourceSnapshotIndex: rebuildSourceIndexMock,
}));

import {
  __resetSourceIndexQueueState,
  ensureSourceIndexBackfillScheduled,
  recoverStuckSourceIndexes,
} from '@/lib/server/source-index-queue';

describe('source index queue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetSourceIndexQueueState();
    sourceSnapshotFindManyMock.mockResolvedValue([]);
    sourceSnapshotUpdateManyMock.mockResolvedValue({ count: 0 });
    rebuildSourceIndexMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    __resetSourceIndexQueueState();
    vi.restoreAllMocks();
  });

  test('resets snapshots stuck in indexing back to pending', async () => {
    sourceSnapshotUpdateManyMock.mockResolvedValue({ count: 2 });

    await expect(recoverStuckSourceIndexes()).resolves.toBe(2);
    expect(sourceSnapshotUpdateManyMock).toHaveBeenCalledWith({
      where: {
        indexStatus: 'indexing',
      },
      data: {
        indexStatus: 'pending',
        indexNextRetryAt: null,
      },
    });
  });

  test('scans only pending and due failed snapshots below the retry limit', async () => {
    const now = Date.parse('2026-01-01T00:00:00.000Z');
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      sourceSnapshotFindManyMock.mockResolvedValue([{ versionId: 11 }, { versionId: 12 }]);

      await ensureSourceIndexBackfillScheduled();

      expect(sourceSnapshotFindManyMock).toHaveBeenCalledWith({
        where: {
          status: 'ready',
          version: {
            status: 'published',
          },
          OR: [
            {
              indexStatus: 'pending',
            },
            {
              indexStatus: 'failed',
              indexAttempts: {
                lt: 3,
              },
              indexNextRetryAt: {
                lte: new Date(now),
              },
            },
          ],
        },
        select: {
          versionId: true,
        },
        orderBy: {
          versionId: 'asc',
        },
      });

      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(rebuildSourceIndexMock).toHaveBeenCalledWith(11);
      expect(rebuildSourceIndexMock).toHaveBeenCalledWith(12);
    } finally {
      nowSpy.mockRestore();
    }
  });
});
