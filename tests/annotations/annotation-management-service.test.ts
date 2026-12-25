import { beforeEach, describe, expect, test, vi } from 'vitest';

const {
  productFindFirstMock,
  versionFindFirstMock,
  annotationFindManyMock,
  annotationFindUniqueMock,
  annotationCountMock,
  annotationGroupByMock,
  annotationUpdateMock,
  annotationUpdateManyMock,
  annotationDeleteMock,
  annotationDeleteManyMock,
  replyCountMock,
  replyCreateMock,
  replyFindUniqueMock,
  replyUpdateMock,
  replyDeleteMock,
  shareUpdateMock,
  userFindUniqueMock,
  transactionMock,
  ensureActiveVersionShareMock,
} = vi.hoisted(() => ({
  productFindFirstMock: vi.fn(),
  versionFindFirstMock: vi.fn(),
  annotationFindManyMock: vi.fn(),
  annotationFindUniqueMock: vi.fn(),
  annotationCountMock: vi.fn(),
  annotationGroupByMock: vi.fn(),
  annotationUpdateMock: vi.fn(),
  annotationUpdateManyMock: vi.fn(),
  annotationDeleteMock: vi.fn(),
  annotationDeleteManyMock: vi.fn(),
  replyCountMock: vi.fn(),
  replyCreateMock: vi.fn(),
  replyFindUniqueMock: vi.fn(),
  replyUpdateMock: vi.fn(),
  replyDeleteMock: vi.fn(),
  shareUpdateMock: vi.fn(),
  userFindUniqueMock: vi.fn(),
  transactionMock: vi.fn(),
  ensureActiveVersionShareMock: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    product: {
      findFirst: productFindFirstMock,
    },
    productVersion: {
      findFirst: versionFindFirstMock,
    },
    prototypeAnnotation: {
      findMany: annotationFindManyMock,
      findUnique: annotationFindUniqueMock,
      count: annotationCountMock,
      groupBy: annotationGroupByMock,
      update: annotationUpdateMock,
      updateMany: annotationUpdateManyMock,
      delete: annotationDeleteMock,
      deleteMany: annotationDeleteManyMock,
    },
    prototypeAnnotationReply: {
      count: replyCountMock,
      create: replyCreateMock,
      findUnique: replyFindUniqueMock,
      update: replyUpdateMock,
      delete: replyDeleteMock,
    },
    prototypeShare: {
      update: shareUpdateMock,
    },
    user: {
      findUnique: userFindUniqueMock,
    },
    $transaction: transactionMock,
  },
}));

vi.mock('@/lib/server/share-service', async () => {
  const actual = await vi.importActual<typeof import('@/lib/server/share-service')>(
    '@/lib/server/share-service',
  );
  return {
    ...actual,
    ensureActiveVersionShare: ensureActiveVersionShareMock,
  };
});

import type { AnnotationActor } from '@/lib/domain/annotation';
import {
  batchUpdateProductAnnotations,
  buildWorkspaceAnnotationActor,
  createProductAnnotationReply,
  deleteProductAnnotation,
  deleteProductReply,
  exportProductAnnotationsMarkdown,
  hashGuestToken,
  listProductAnnotations,
  sanitizeExportFilenamePart,
  updateProductAnnotation,
  updateProductReply,
  updateVersionShareSettings,
} from '@/lib/server/annotation-service';

const now = new Date('2026-06-01T10:00:00.000Z');
const earlier = new Date('2026-05-01T10:00:00.000Z');

const ownerActor: AnnotationActor = buildWorkspaceAnnotationActor(
  { id: 'owner-1', name: 'Owner', email: 'owner@example.com', role: 'user' },
  'owner-1',
);

const anchor = {
  pagePath: '/dashboard',
  cssSelector: 'main > button',
  xpath: '/html/body/main/button',
  tagName: 'button',
  textSnippet: 'Submit order',
  rectInElement: { xRatio: 0.5, yRatio: 0.5 },
  viewport: { width: 1440, height: 900, device: 'desktop' as const },
  elementRect: { width: 120, height: 40 },
};

function makeShare(overrides: Record<string, unknown> = {}) {
  return {
    id: 'share-1',
    versionId: 10,
    token: 'tok-v2',
    allowComments: true,
    expiresAt: null,
    revokedAt: null,
    createdById: 'owner-1',
    createdAt: now,
    ...overrides,
  };
}

function makeVersion(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    productId: 1,
    version: 'v2.0.0',
    title: 'Second release',
    remark: null,
    storagePath: '/tmp/v2',
    entryUrl: '/s/tok-v2',
    status: 'published',
    isDefault: false,
    annotationSeq: 2,
    createdAt: now,
    shares: [makeShare()],
    ...overrides,
  };
}

function makeProduct(versions = [makeVersion()], overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    ownerId: 'owner-1',
    key: 'crm-app',
    name: 'CRM App',
    description: 'Customer portal',
    createdAt: earlier,
    versions,
    ...overrides,
  };
}

function makeAnnotation(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ann-1',
    versionId: 10,
    number: 12,
    kind: 'comment',
    category: 'bug',
    status: 'open',
    content: 'Button alignment is off\nSecond line detail',
    pagePath: '/dashboard',
    elementTag: 'button',
    elementText: 'Submit order',
    anchorJson: JSON.stringify(anchor),
    viewportWidth: 1440,
    viewportHeight: 900,
    deviceMode: 'desktop',
    authorId: null,
    authorName: 'QA Guest',
    authorRoleTag: 'qa',
    isGuest: true,
    guestTokenHash: hashGuestToken('guest-1'),
    resolvedById: null,
    resolvedByName: null,
    resolvedByIsGuest: null,
    resolvedAt: null,
    createdAt: now,
    updatedAt: now,
    author: { image: null },
    replies: [],
    ...overrides,
  };
}

describe('annotation management service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    userFindUniqueMock.mockResolvedValue({ id: 'owner-1', name: 'Owner', email: 'owner@example.com' });
    annotationGroupByMock.mockResolvedValue([]);
    replyCountMock.mockResolvedValue(0);
    annotationFindManyMock.mockResolvedValue([]);
    annotationCountMock.mockResolvedValue(0);
    transactionMock.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({
        prototypeAnnotation: {
          count: annotationCountMock,
          updateMany: annotationUpdateManyMock,
          deleteMany: annotationDeleteManyMock,
        },
      }),
    );
    ensureActiveVersionShareMock.mockResolvedValue(makeShare({ id: 'share-new', token: 'tok-backfill' }));
  });

  test('buildWorkspaceAnnotationActor sets owner/admin flags and clears guestTokenHash', () => {
    expect(ownerActor).toEqual({
      userId: 'owner-1',
      isOwner: true,
      isAdmin: false,
      guestTokenHash: null,
    });
    expect(
      buildWorkspaceAnnotationActor({ id: 'admin-1', role: 'admin' }, 'owner-1'),
    ).toEqual({
      userId: 'admin-1',
      isOwner: false,
      isAdmin: true,
      guestTokenHash: null,
    });
  });

  test('selects default published version first and keeps stats scoped to the whole selected version', async () => {
    const vLatest = makeVersion({ id: 12, version: 'v2.0.0', status: 'published', isDefault: false, createdAt: now });
    const vDefault = makeVersion({
      id: 11,
      version: 'v1.5.0',
      status: 'published',
      isDefault: true,
      createdAt: earlier,
      shares: [],
    });
    const vOffline = makeVersion({
      id: 10,
      version: 'v1.0.0',
      status: 'offline',
      isDefault: false,
      createdAt: new Date('2026-04-01T10:00:00.000Z'),
      shares: [makeShare({ token: 'old-tok' })],
    });
    productFindFirstMock.mockResolvedValue(makeProduct([vLatest, vDefault, vOffline]));

    annotationGroupByMock
      .mockResolvedValueOnce([
        { versionId: 11, status: 'open', kind: 'comment', _count: { _all: 3 } },
        { versionId: 11, status: 'resolved', kind: 'owner_note', _count: { _all: 2 } },
      ])
      .mockResolvedValueOnce([
        { pagePath: '/dashboard', _count: { _all: 4 } },
        { pagePath: '/settings', _count: { _all: 1 } },
      ]);
    replyCountMock.mockResolvedValue(7);
    annotationFindManyMock.mockResolvedValue([makeAnnotation({ versionId: 11 })]);
    annotationCountMock.mockResolvedValue(1);

    const result = await listProductAnnotations('owner-1', 'crm-app', ownerActor, {
      status: 'open',
      kind: 'comment',
      category: 'bug',
      pagePath: '/dashboard',
      q: '#12',
      sort: 'most_replied',
      page: '2',
      pageSize: '250',
    });

    expect(ensureActiveVersionShareMock).toHaveBeenCalledWith(11, 'owner-1');
    expect(result.selectedVersion?.version).toBe('v1.5.0');
    expect(result.selectedVersion?.shareToken).toBe('tok-backfill');
    expect(result.selectedVersion?.shareUrl).toBe('/s/tok-backfill');
    expect(result.isReadOnlyArchive).toBe(false);
    expect(result.versions.find((item) => item.version === 'v1.0.0')).toMatchObject({
      shareToken: null,
      shareUrl: null,
      allowComments: false,
    });
    expect(result.stats).toEqual({
      total: 5,
      open: 3,
      resolved: 2,
      ownerNote: 2,
      pageCount: 2,
      replyCount: 7,
    });
    expect(result.pagePaths).toEqual([
      { pagePath: '/dashboard', count: 4 },
      { pagePath: '/settings', count: 1 },
    ]);
    expect(result.page).toBe(2);
    expect(result.pageSize).toBe(100);
    expect(annotationFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          versionId: 11,
          status: 'open',
          kind: 'comment',
          category: 'bug',
          pagePath: '/dashboard',
          OR: expect.arrayContaining([
            { pagePath: { contains: '#12' } },
            { number: 12 },
          ]),
        }),
        orderBy: [{ replies: { _count: 'desc' } }, { createdAt: 'desc' }],
        skip: 100,
        take: 100,
      }),
    );
  });

  test('falls back to latest offline version with read-only archive permissions when no published versions exist', async () => {
    const vOffline = makeVersion({ id: 20, version: 'v1.0.0', status: 'offline', isDefault: false });
    productFindFirstMock.mockResolvedValue(makeProduct([vOffline]));
    annotationFindManyMock.mockResolvedValue([
      makeAnnotation({
        versionId: 20,
        authorId: 'owner-1',
        isGuest: false,
        guestTokenHash: null,
        replies: [
          {
            id: 'reply-1',
            annotationId: 'ann-1',
            content: 'reply',
            authorId: 'owner-1',
            authorName: 'Owner',
            authorRoleTag: null,
            isGuest: false,
            guestTokenHash: null,
            createdAt: now,
            updatedAt: now,
            author: { image: null },
          },
        ],
      }),
    ]);
    annotationCountMock.mockResolvedValue(1);

    const result = await listProductAnnotations('owner-1', 'crm-app', ownerActor);

    expect(result.selectedVersion?.version).toBe('v1.0.0');
    expect(result.isReadOnlyArchive).toBe(true);
    expect(result.items[0]?.permissions).toEqual({
      canEdit: false,
      canDelete: false,
      canResolve: false,
      canToggleKind: false,
    });
    expect(result.items[0]?.replies[0]).toMatchObject({ canEdit: false, canDelete: false });
  });

  test('returns 404 when explicit version query does not match a selectable version', async () => {
    productFindFirstMock.mockResolvedValue(makeProduct([makeVersion({ version: 'v1.0.0' })]));

    await expect(
      listProductAnnotations('owner-1', 'crm-app', ownerActor, { version: 'v9.9.9' }),
    ).rejects.toMatchObject({ status: 404, message: 'Version not found' });
  });

  test('returns empty payload when a product has no published or offline versions', async () => {
    productFindFirstMock.mockResolvedValue(makeProduct([]));

    const result = await listProductAnnotations('owner-1', 'crm-app', ownerActor);

    expect(result.selectedVersion).toBeNull();
    expect(result.versions).toEqual([]);
    expect(result.items).toEqual([]);
    expect(result.totalPages).toBe(1);
  });

  test('rejects all mutations on offline versions with 400', async () => {
    productFindFirstMock.mockResolvedValue({ id: 1, ownerId: 'owner-1' });
    versionFindFirstMock.mockResolvedValue({ id: 10, version: 'v1.0.0', status: 'offline' });
    annotationFindUniqueMock.mockResolvedValue(
      makeAnnotation({
        version: { id: 10, productId: 1, status: 'offline', shares: [] },
      }),
    );
    replyFindUniqueMock.mockResolvedValue({
      id: 'reply-1',
      annotationId: 'ann-1',
      content: 'reply',
      authorId: 'owner-1',
      authorName: 'Owner',
      authorRoleTag: null,
      isGuest: false,
      guestTokenHash: null,
      createdAt: now,
      updatedAt: now,
      annotation: { version: { productId: 1, status: 'offline' } },
      author: { image: null },
    });

    await expect(
      batchUpdateProductAnnotations('owner-1', 'crm-app', ownerActor, {
        version: 'v1.0.0',
        action: 'resolve',
        ids: ['ann-1'],
      }),
    ).rejects.toMatchObject({ status: 400, message: 'Offline versions are read-only' });

    await expect(
      updateProductAnnotation('owner-1', 'crm-app', ownerActor, 'ann-1', { status: 'resolved' }),
    ).rejects.toMatchObject({ status: 400, message: 'Offline versions are read-only' });

    await expect(
      deleteProductAnnotation('owner-1', 'crm-app', ownerActor, 'ann-1'),
    ).rejects.toMatchObject({ status: 400, message: 'Offline versions are read-only' });

    await expect(
      createProductAnnotationReply('owner-1', 'crm-app', ownerActor, 'ann-1', { content: 'hi' }),
    ).rejects.toMatchObject({ status: 400, message: 'Offline versions are read-only' });

    await expect(
      updateProductReply('owner-1', 'crm-app', ownerActor, 'reply-1', { content: 'hi' }),
    ).rejects.toMatchObject({ status: 400, message: 'Offline versions are read-only' });

    await expect(
      deleteProductReply('owner-1', 'crm-app', ownerActor, 'reply-1'),
    ).rejects.toMatchObject({ status: 400, message: 'Offline versions are read-only' });

    await expect(
      updateVersionShareSettings('owner-1', 'crm-app', 'v1.0.0', { allowComments: false }),
    ).rejects.toMatchObject({ status: 400, message: 'Offline versions are read-only' });
  });

  test('executes batch resolve, reopen, and delete atomically and verifies all deduplicated IDs exist', async () => {
    productFindFirstMock.mockResolvedValue({ id: 1, ownerId: 'owner-1' });
    versionFindFirstMock.mockResolvedValue({ id: 10, version: 'v2.0.0', status: 'published' });

    annotationCountMock.mockResolvedValueOnce(1);
    await expect(
      batchUpdateProductAnnotations('owner-1', 'crm-app', ownerActor, {
        version: 'v2.0.0',
        action: 'resolve',
        ids: ['ann-1', 'ann-missing'],
      }),
    ).rejects.toMatchObject({ status: 404, message: 'Some annotations were not found' });

    annotationCountMock.mockResolvedValueOnce(2);
    annotationUpdateManyMock.mockResolvedValueOnce({ count: 2 });
    await expect(
      batchUpdateProductAnnotations('owner-1', 'crm-app', ownerActor, {
        version: 'v2.0.0',
        action: 'resolve',
        ids: ['ann-1', 'ann-1', 'ann-2'],
      }),
    ).resolves.toEqual({ action: 'resolve', affectedCount: 2 });

    expect(annotationUpdateManyMock).toHaveBeenCalledWith({
      where: { id: { in: ['ann-1', 'ann-2'] }, versionId: 10 },
      data: expect.objectContaining({
        status: 'resolved',
        resolvedById: 'owner-1',
        resolvedByName: 'Owner',
        resolvedByIsGuest: false,
        resolvedAt: expect.any(Date),
      }),
    });

    annotationCountMock.mockResolvedValueOnce(2);
    annotationUpdateManyMock.mockResolvedValueOnce({ count: 2 });
    await expect(
      batchUpdateProductAnnotations('owner-1', 'crm-app', ownerActor, {
        version: 'v2.0.0',
        action: 'reopen',
        ids: ['ann-1', 'ann-2'],
      }),
    ).resolves.toEqual({ action: 'reopen', affectedCount: 2 });
    expect(annotationUpdateManyMock).toHaveBeenLastCalledWith({
      where: { id: { in: ['ann-1', 'ann-2'] }, versionId: 10 },
      data: {
        status: 'open',
        resolvedById: null,
        resolvedByName: null,
        resolvedByIsGuest: null,
        resolvedAt: null,
      },
    });

    annotationCountMock.mockResolvedValueOnce(1);
    annotationDeleteManyMock.mockResolvedValueOnce({ count: 1 });
    await expect(
      batchUpdateProductAnnotations('owner-1', 'crm-app', ownerActor, {
        version: 'v2.0.0',
        action: 'delete',
        ids: ['ann-1'],
      }),
    ).resolves.toEqual({ action: 'delete', affectedCount: 1 });
  });

  test('prevents owners from editing another author comment content while allowing resolve/delete', async () => {
    productFindFirstMock.mockResolvedValue({ id: 1, ownerId: 'owner-1' });
    annotationFindUniqueMock.mockResolvedValue(
      makeAnnotation({
        version: { id: 10, productId: 1, status: 'published', shares: [makeShare()] },
      }),
    );

    await expect(
      updateProductAnnotation('owner-1', 'crm-app', ownerActor, 'ann-1', { content: 'tampered' }),
    ).rejects.toMatchObject({ status: 403 });

    annotationUpdateMock.mockResolvedValue(
      makeAnnotation({ status: 'resolved', resolvedById: 'owner-1', resolvedByName: 'Owner', resolvedAt: now }),
    );
    const resolved = await updateProductAnnotation('owner-1', 'crm-app', ownerActor, 'ann-1', {
      status: 'resolved',
    });
    expect(resolved.status).toBe('resolved');

    await deleteProductAnnotation('owner-1', 'crm-app', ownerActor, 'ann-1');
    expect(annotationDeleteMock).toHaveBeenCalledWith({ where: { id: 'ann-1' } });
  });

  test('updates share allowComments after ensuring an active share exists', async () => {
    productFindFirstMock.mockResolvedValue({ id: 1, ownerId: 'owner-1' });
    versionFindFirstMock.mockResolvedValue({ id: 10, version: 'v2.0.0', status: 'published' });
    ensureActiveVersionShareMock.mockResolvedValue(makeShare({ id: 'share-10', token: 'tok-10', allowComments: true }));
    shareUpdateMock.mockResolvedValue(makeShare({ id: 'share-10', token: 'tok-10', allowComments: false }));

    const result = await updateVersionShareSettings('owner-1', 'crm-app', 'v2.0.0', {
      allowComments: false,
    });

    expect(ensureActiveVersionShareMock).toHaveBeenCalledWith(10, 'owner-1');
    expect(shareUpdateMock).toHaveBeenCalledWith({
      where: { id: 'share-10' },
      data: { allowComments: false },
    });
    expect(result).toEqual({
      version: 'v2.0.0',
      shareToken: 'tok-10',
      allowComments: false,
    });
  });

  test('exports structured Markdown for offline archives and sanitizes filename', async () => {
    expect(sanitizeExportFilenamePart('crm app/v1:beta')).toBe('crm-app-v1-beta');

    productFindFirstMock.mockResolvedValue(
      makeProduct(
        [makeVersion({ id: 30, version: 'v1.0 beta', status: 'offline', shares: [] })],
        { key: 'crm/app', name: 'CRM App' },
      ),
    );
    annotationFindManyMock.mockResolvedValue([
      makeAnnotation({
        number: 1,
        status: 'open',
        kind: 'comment',
        content: 'Open issue body',
        replies: [
          {
            id: 'r-1',
            annotationId: 'ann-1',
            content: 'Line 1\nLine 2',
            authorId: 'owner-1',
            authorName: 'Owner',
            authorRoleTag: null,
            isGuest: false,
            guestTokenHash: null,
            createdAt: now,
            updatedAt: now,
            author: { image: null },
          },
        ],
      }),
      makeAnnotation({
        id: 'ann-2',
        number: 2,
        status: 'resolved',
        kind: 'owner_note',
        content: 'Owner PRD note',
        authorId: 'owner-1',
        authorName: 'Owner',
        authorRoleTag: null,
        isGuest: false,
        guestTokenHash: null,
        resolvedByName: 'Owner',
        resolvedAt: now,
        replies: [],
      }),
    ]);

    const zhExport = await exportProductAnnotationsMarkdown('owner-1', 'crm/app', ownerActor, {
      version: 'v1.0 beta',
      locale: 'zh',
    });
    expect(zhExport.filename).toBe('crm-app-v1.0-beta-annotations.md');
    expect(zhExport.markdown).toContain('# CRM App (crm/app) · v1.0 beta 批注清单');
    expect(zhExport.markdown).toContain('offline（只读归档）');
    expect(zhExport.markdown).toContain('## [ ] #1');
    expect(zhExport.markdown).toContain('## [x] #2');
    expect(zhExport.markdown).toContain('解决信息：Owner');
    expect(zhExport.markdown).toContain('### 回复 (1)');
    expect(zhExport.markdown).toContain('Line 1\n  Line 2');

    const enExport = await exportProductAnnotationsMarkdown('owner-1', 'crm/app', ownerActor, {
      version: 'v1.0 beta',
      locale: 'en',
      status: 'resolved',
    });
    expect(enExport.markdown).toContain('# CRM App (crm/app) · v1.0 beta Annotations');
    expect(enExport.markdown).toContain('offline (read-only archive)');
    expect(enExport.markdown).toContain('status=resolved');
    expect(enExport.markdown).toContain('Resolved by: Owner');
  });
});
