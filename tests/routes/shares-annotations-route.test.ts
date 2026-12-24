import { beforeEach, describe, expect, test, vi } from 'vitest';

const {
  getApiUserMock,
  resolveShareMock,
  listAnnotationsMock,
  createAnnotationMock,
  updateAnnotationMock,
  deleteAnnotationMock,
  createGuestTokenMock,
  updateReplyMock,
  deleteReplyMock,
} = vi.hoisted(() => ({
  getApiUserMock: vi.fn(),
  resolveShareMock: vi.fn(),
  listAnnotationsMock: vi.fn(),
  createAnnotationMock: vi.fn(),
  updateAnnotationMock: vi.fn(),
  deleteAnnotationMock: vi.fn(),
  createGuestTokenMock: vi.fn(),
  updateReplyMock: vi.fn(),
  deleteReplyMock: vi.fn(),
}));

vi.mock('@/lib/server/api-auth', () => ({
  getApiUser: getApiUserMock,
}));

vi.mock('@/lib/server/share-service', () => ({
  resolveActiveShareByToken: resolveShareMock,
}));

vi.mock('@/lib/server/annotation-service', async () => {
  const actual = await vi.importActual<typeof import('@/lib/server/annotation-service')>(
    '@/lib/server/annotation-service',
  );
  return {
    ...actual,
    createGuestToken: createGuestTokenMock,
    listShareAnnotations: listAnnotationsMock,
    createShareAnnotation: createAnnotationMock,
    updateShareAnnotation: updateAnnotationMock,
    deleteShareAnnotation: deleteAnnotationMock,
    updateShareReply: updateReplyMock,
    deleteShareReply: deleteReplyMock,
  };
});

import { GET, POST } from '@/app/api/shares/[token]/annotations/route';
import { PATCH } from '@/app/api/shares/[token]/annotations/[annotationId]/route';
import { AnnotationServiceError, hashGuestToken } from '@/lib/server/annotation-service';

const resolvedShare = {
  share: { id: 1, token: 'share-token', allowComments: true, revokedAt: null, expiresAt: null },
  version: { id: 10, status: 'published', storagePath: 'C:/prototypes' },
  product: { id: 5, ownerId: 'owner-1' },
};

describe('/api/shares/[token]/annotations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getApiUserMock.mockResolvedValue(null);
    resolveShareMock.mockResolvedValue(resolvedShare);
    createGuestTokenMock.mockReturnValue('raw-guest-token');
    listAnnotationsMock.mockResolvedValue({ items: [], allowComments: true });
    createAnnotationMock.mockResolvedValue({
      id: 'ann-1',
      number: 1,
      kind: 'comment',
      content: 'hello',
      permissions: { canEdit: true, canDelete: true, canResolve: true, canToggleKind: false },
    });
    updateAnnotationMock.mockResolvedValue({ id: 'ann-1', content: 'updated' });
  });

  test('returns annotation list for an active share', async () => {
    const response = await GET(
      new Request('http://localhost/api/shares/share-token/annotations?status=open', {
        headers: { cookie: 'pmt_guest_token=existing-guest' },
      }),
      { params: Promise.resolve({ token: 'share-token' }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      data: { items: [], allowComments: true },
    });
    expect(listAnnotationsMock).toHaveBeenCalledWith(
      'share-token',
      {
        userId: null,
        isOwner: false,
        isAdmin: false,
        guestTokenHash: hashGuestToken('existing-guest'),
      },
      { status: 'open', kind: null, pagePath: null, q: null },
    );
  });

  test('returns 404 when the share token is invalid or inactive', async () => {
    resolveShareMock.mockResolvedValue(null);

    const response = await GET(
      new Request('http://localhost/api/shares/missing/annotations'),
      { params: Promise.resolve({ token: 'missing' }) },
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ success: false });
  });

  test('mints and attaches a guest cookie when an anonymous visitor creates the first annotation', async () => {
    const response = await POST(
      new Request('http://localhost/api/shares/share-token/annotations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'comment', content: 'hello', authorName: 'Guest' }),
      }),
      { params: Promise.resolve({ token: 'share-token' }) },
    );

    expect(response.status).toBe(200);
    const setCookie = response.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('pmt_guest_token=raw-guest-token');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=lax');
    expect(setCookie).toContain('Path=/');
    expect(createAnnotationMock).toHaveBeenCalledWith(
      'share-token',
      {
        userId: null,
        isOwner: false,
        isAdmin: false,
        guestTokenHash: hashGuestToken('raw-guest-token'),
      },
      { kind: 'comment', content: 'hello', authorName: 'Guest' },
    );
  });

  test('reuses an existing guest cookie without issuing a new one', async () => {
    const response = await POST(
      new Request('http://localhost/api/shares/share-token/annotations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: 'pmt_guest_token=existing-guest',
        },
        body: JSON.stringify({ kind: 'comment', content: 'hello', authorName: 'Guest' }),
      }),
      { params: Promise.resolve({ token: 'share-token' }) },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(createAnnotationMock).toHaveBeenCalledWith(
      'share-token',
      expect.objectContaining({ guestTokenHash: hashGuestToken('existing-guest') }),
      expect.any(Object),
    );
  });

  test('uses the authenticated owner identity without minting a guest cookie', async () => {
    getApiUserMock.mockResolvedValue({ id: 'owner-1', name: 'Owner', email: 'owner@example.com', image: null });

    const response = await POST(
      new Request('http://localhost/api/shares/share-token/annotations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'owner_note', content: 'note' }),
      }),
      { params: Promise.resolve({ token: 'share-token' }) },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(createAnnotationMock).toHaveBeenCalledWith(
      'share-token',
      expect.objectContaining({ userId: 'owner-1', isOwner: true, isAdmin: false }),
      expect.any(Object),
    );
  });

  test('maps service permission errors to their HTTP status code', async () => {
    updateAnnotationMock.mockRejectedValue(new AnnotationServiceError('Forbidden', 403));

    const response = await PATCH(
      new Request('http://localhost/api/shares/share-token/annotations/ann-1', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: 'hacked' }),
      }),
      { params: Promise.resolve({ token: 'share-token', annotationId: 'ann-1' }) },
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ success: false, message: 'Forbidden' });
  });
});
