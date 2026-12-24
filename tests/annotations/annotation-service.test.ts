import { beforeEach, describe, expect, test, vi } from 'vitest';

const {
  annotationFindManyMock,
  annotationFindUniqueMock,
  annotationCreateMock,
  annotationUpdateMock,
  annotationDeleteMock,
  replyCreateMock,
  replyFindUniqueMock,
  replyUpdateMock,
  replyDeleteMock,
  versionUpdateMock,
  userFindUniqueMock,
  resolveShareMock,
} = vi.hoisted(() => ({
  annotationFindManyMock: vi.fn(),
  annotationFindUniqueMock: vi.fn(),
  annotationCreateMock: vi.fn(),
  annotationUpdateMock: vi.fn(),
  annotationDeleteMock: vi.fn(),
  replyCreateMock: vi.fn(),
  replyFindUniqueMock: vi.fn(),
  replyUpdateMock: vi.fn(),
  replyDeleteMock: vi.fn(),
  versionUpdateMock: vi.fn(),
  userFindUniqueMock: vi.fn(),
  resolveShareMock: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    prototypeAnnotation: {
      findMany: annotationFindManyMock,
      findUnique: annotationFindUniqueMock,
      create: annotationCreateMock,
      update: annotationUpdateMock,
      delete: annotationDeleteMock,
    },
    prototypeAnnotationReply: {
      create: replyCreateMock,
      findUnique: replyFindUniqueMock,
      update: replyUpdateMock,
      delete: replyDeleteMock,
    },
    productVersion: {
      update: versionUpdateMock,
    },
    user: {
      findUnique: userFindUniqueMock,
    },
    $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({
        productVersion: { update: versionUpdateMock },
        prototypeAnnotation: { create: annotationCreateMock },
      }),
    ),
  },
}));

vi.mock('@/lib/server/share-service', () => ({
  resolveActiveShareByToken: resolveShareMock,
}));

import {
  attachGuestTokenCookie,
  createShareAnnotation,
  createShareAnnotationReply,
  deleteShareAnnotation,
  deleteShareReply,
  hashGuestToken,
  listShareAnnotations,
  readGuestTokenFromRequest,
  updateShareAnnotation,
} from '@/lib/server/annotation-service';
import type { AnnotationActor } from '@/lib/domain/annotation';

const now = new Date('2026-05-01T08:00:00.000Z');

const share = {
  id: 1,
  versionId: 10,
  token: 'share-token',
  allowComments: true,
  expiresAt: null,
  revokedAt: null,
  createdById: 'owner-1',
  createdAt: now,
};

const version = {
  id: 10,
  productId: 5,
  version: 'v1.0.0',
  status: 'published',
  annotationSeq: 0,
};

const product = {
  id: 5,
  ownerId: 'owner-1',
  key: 'crm',
  name: 'CRM',
};

const anchor = {
  pagePath: '/index.html',
  cssSelector: 'main > button',
  xpath: '/html/body/main/button',
  tagName: 'button',
  rectInElement: { xRatio: 0.2, yRatio: 0.4 },
  viewport: { width: 1280, height: 720, device: 'desktop' as const },
  elementRect: { width: 120, height: 36 },
};

function makeAnnotation(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ann-1',
    versionId: 10,
    number: 1,
    kind: 'comment',
    category: 'general',
    status: 'open',
    content: 'first comment',
    pagePath: '/index.html',
    elementTag: 'button',
    elementText: null,
    anchorJson: JSON.stringify(anchor),
    viewportWidth: 1280,
    viewportHeight: 720,
    deviceMode: 'desktop',
    authorId: null,
    authorName: 'Guest A',
    authorRoleTag: null,
    isGuest: true,
    guestTokenHash: hashGuestToken('guest-a'),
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

const ownerActor: AnnotationActor = {
  userId: 'owner-1',
  isOwner: true,
  isAdmin: false,
  guestTokenHash: null,
};

const guestAActor: AnnotationActor = {
  userId: null,
  isOwner: false,
  isAdmin: false,
  guestTokenHash: hashGuestToken('guest-a'),
};

const guestBActor: AnnotationActor = {
  userId: null,
  isOwner: false,
  isAdmin: false,
  guestTokenHash: hashGuestToken('guest-b'),
};

describe('annotation service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveShareMock.mockResolvedValue({ share, version, product });
    userFindUniqueMock.mockResolvedValue({ id: 'owner-1', name: 'Owner', email: 'owner@example.com' });
  });

  test('hashes guest tokens with sha256 and keeps the token in an HttpOnly cookie', () => {
    const hash = hashGuestToken('raw-token');
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hashGuestToken('raw-token')).toBe(hash);

    const readRequest = new Request('http://localhost/api/shares/share-token/annotations', {
      headers: { cookie: 'other=1; pmt_guest_token=raw-token' },
    });
    expect(readGuestTokenFromRequest(readRequest)).toBe('raw-token');

    const response = new Response(null) as unknown as Parameters<typeof attachGuestTokenCookie>[0];
    (response as unknown as { cookies: { set: (value: Record<string, unknown>) => void } }).cookies = {
      set: vi.fn(),
    };
    const httpsRequest = new Request('https://preview.example.com/api/shares/share-token/annotations');
    attachGuestTokenCookie(response, 'raw-token', httpsRequest);

    const set = (response as unknown as { cookies: { set: ReturnType<typeof vi.fn> } }).cookies.set;
    expect(set).toHaveBeenCalledWith({
      name: 'pmt_guest_token',
      value: 'raw-token',
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
      secure: true,
    });
  });

  test('lists annotations without leaking guest token hashes and enforces owner_note permissions', async () => {
    annotationFindManyMock.mockResolvedValue([
      makeAnnotation({ number: 1, kind: 'owner_note', authorId: 'owner-1', authorName: 'Owner', isGuest: false, guestTokenHash: null }),
      makeAnnotation({ number: 2, id: 'ann-2', kind: 'comment' }),
    ]);

    const result = await listShareAnnotations('share-token', guestAActor);

    expect(annotationFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { versionId: 10 },
        orderBy: { number: 'asc' },
      }),
    );
    expect(result.items.map((item) => item.number)).toEqual([1, 2]);
    expect(result.items[0]?.permissions).toEqual({
      canEdit: false,
      canDelete: false,
      canResolve: false,
      canToggleKind: false,
    });
    expect(result.items[1]?.permissions).toMatchObject({ canEdit: true, canDelete: true });
    expect(JSON.stringify(result)).not.toContain('guestTokenHash');
    expect(JSON.stringify(result)).not.toContain(hashGuestToken('guest-a'));
  });

  test('blocks guests from creating owner notes', async () => {
    await expect(
      createShareAnnotation('share-token', guestAActor, {
        kind: 'owner_note',
        content: 'owner only',
        anchor,
      }),
    ).rejects.toMatchObject({ status: 403 });

    expect(annotationCreateMock).not.toHaveBeenCalled();
  });

  test('creates owner notes transactionally with the next annotation number', async () => {
    versionUpdateMock.mockResolvedValue({ annotationSeq: 4 });
    annotationCreateMock.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
      makeAnnotation({
        ...data,
        id: 'ann-new',
        author: { image: 'https://example.com/owner.png' },
        replies: [],
      }),
    );

    const created = await createShareAnnotation('share-token', ownerActor, {
      kind: 'owner_note',
      category: 'prd',
      content: 'new requirement',
      anchor,
    });

    expect(versionUpdateMock).toHaveBeenCalledWith({
      where: { id: 10 },
      data: { annotationSeq: { increment: 1 } },
      select: { annotationSeq: true },
    });
    expect(annotationCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          versionId: 10,
          number: 4,
          kind: 'owner_note',
          authorId: 'owner-1',
          authorName: 'Owner',
          isGuest: false,
          guestTokenHash: null,
        }),
      }),
    );
    expect(created.number).toBe(4);
    expect(created.authorRoleTag).toBeNull();
  });

  test('requires authorName for anonymous comments and stores only the guest token hash', async () => {
    await expect(
      createShareAnnotation('share-token', guestAActor, {
        kind: 'comment',
        content: 'missing name',
        anchor,
      }),
    ).rejects.toMatchObject({ status: 400 });

    versionUpdateMock.mockResolvedValue({ annotationSeq: 1 });
    annotationCreateMock.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
      makeAnnotation({ ...data, id: 'ann-guest', replies: [] }),
    );

    const created = await createShareAnnotation('share-token', guestAActor, {
      kind: 'comment',
      content: 'guest comment',
      authorName: 'Guest A',
      authorRoleTag: 'qa',
      anchor,
    });

    expect(annotationCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          authorId: null,
          authorName: 'Guest A',
          authorRoleTag: 'qa',
          isGuest: true,
          guestTokenHash: hashGuestToken('guest-a'),
        }),
      }),
    );
    expect(created.isGuest).toBe(true);
    expect(created.isOwner).toBe(false);
  });

  test('keeps version scoping and denies guests from updating owner notes', async () => {
    annotationFindUniqueMock.mockResolvedValue(
      makeAnnotation({ kind: 'owner_note', authorId: 'owner-1', authorName: 'Owner', isGuest: false, guestTokenHash: null }),
    );

    await expect(
      updateShareAnnotation('share-token', guestAActor, 'ann-1', { content: 'hacked' }),
    ).rejects.toMatchObject({ status: 403 });

    annotationFindUniqueMock.mockResolvedValue(makeAnnotation({ versionId: 999 }));

    await expect(
      updateShareAnnotation('share-token', ownerActor, 'ann-1', { status: 'resolved' }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(deleteShareAnnotation('share-token', ownerActor, 'ann-1')).rejects.toMatchObject({
      status: 404,
    });
  });

  test('lets owners resolve owner notes and records resolver metadata', async () => {
    annotationFindUniqueMock.mockResolvedValue(
      makeAnnotation({
        id: 'ann-note',
        kind: 'owner_note',
        authorId: 'owner-1',
        authorName: 'Owner',
        isGuest: false,
        guestTokenHash: null,
      }),
    );
    annotationUpdateMock.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
      makeAnnotation({
        id: 'ann-note',
        kind: 'owner_note',
        authorId: 'owner-1',
        ...data,
      }),
    );

    const updated = await updateShareAnnotation('share-token', ownerActor, 'ann-note', {
      status: 'resolved',
    });

    expect(annotationUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'resolved',
          resolvedById: 'owner-1',
          resolvedByName: 'Owner',
          resolvedByIsGuest: false,
          resolvedAt: expect.any(Date),
        }),
      }),
    );
    expect(updated.status).toBe('resolved');
  });

  test('allows guests to reply to owner notes when comments are enabled and validates guest replies', async () => {
    annotationFindUniqueMock.mockResolvedValue({ id: 'ann-note', versionId: 10 });

    await expect(
      createShareAnnotationReply('share-token', guestAActor, 'ann-note', { content: 'missing name' }),
    ).rejects.toMatchObject({ status: 400 });

    replyCreateMock.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      ...data,
      id: 'reply-1',
      createdAt: now,
      updatedAt: now,
      author: { image: null },
    }));

    const reply = await createShareAnnotationReply('share-token', guestAActor, 'ann-note', {
      content: 'question from guest',
      authorName: 'Guest A',
    });

    expect(replyCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          annotationId: 'ann-note',
          guestTokenHash: hashGuestToken('guest-a'),
          isGuest: true,
        }),
      }),
    );
    expect(reply.canEdit).toBe(true);
    expect(reply.canDelete).toBe(true);
  });

  test('only lets the reply author or a moderator delete a reply', async () => {
    replyFindUniqueMock.mockResolvedValue({
      id: 'reply-1',
      annotationId: 'ann-1',
      content: 'reply',
      authorId: null,
      authorName: 'Guest A',
      authorRoleTag: null,
      isGuest: true,
      guestTokenHash: hashGuestToken('guest-a'),
      createdAt: now,
      updatedAt: now,
      annotation: { versionId: 10 },
    });

    await expect(deleteShareReply('share-token', guestBActor, 'reply-1')).rejects.toMatchObject({
      status: 403,
    });
    await deleteShareReply('share-token', guestAActor, 'reply-1');
    expect(replyDeleteMock).toHaveBeenCalledWith({ where: { id: 'reply-1' } });
  });
});
