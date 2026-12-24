import { beforeEach, describe, expect, test, vi } from 'vitest';

const { userFindUniqueMock } = vi.hoisted(() => ({
  userFindUniqueMock: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findUnique: userFindUniqueMock,
    },
  },
}));

vi.mock('@/lib/server/api-auth', () => ({
  getApiUser: vi.fn(),
}));

import { AccessScopeError, readRequestedUserId, resolveScopedUserId } from '@/lib/server/access-scope';

describe('access scope', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('reads asUserId from query string or form data', () => {
    const reqWithQuery = new Request('http://localhost/api/products?asUserId=%20user-2%20');
    expect(readRequestedUserId(reqWithQuery)).toBe('user-2');

    const formData = new FormData();
    formData.set('asUserId', ' user-3 ');
    const reqWithoutQuery = new Request('http://localhost/api/versions/upload');
    expect(readRequestedUserId(reqWithoutQuery, formData)).toBe('user-3');
    expect(readRequestedUserId(reqWithoutQuery)).toBeNull();
  });

  test('returns own scope when requestedUserId is empty or equals actor id', async () => {
    await expect(resolveScopedUserId({ id: 'user-1', role: 'user' }, null)).resolves.toEqual({
      actorId: 'user-1',
      targetUserId: 'user-1',
      isImpersonating: false,
    });
    await expect(resolveScopedUserId({ id: 'user-1', role: 'user' }, 'user-1')).resolves.toEqual({
      actorId: 'user-1',
      targetUserId: 'user-1',
      isImpersonating: false,
    });
    expect(userFindUniqueMock).not.toHaveBeenCalled();
  });

  test('rejects non-admin attempting to scope to another user with 403', async () => {
    await expect(resolveScopedUserId({ id: 'user-1', role: 'user' }, 'user-2')).rejects.toMatchObject({
      name: 'AccessScopeError',
      status: 403,
      code: 'forbidden',
    } satisfies Partial<AccessScopeError>);
    expect(userFindUniqueMock).not.toHaveBeenCalled();
  });

  test('rejects admin scoping to a missing target user with 404', async () => {
    userFindUniqueMock.mockResolvedValue(null);

    await expect(resolveScopedUserId({ id: 'admin-1', role: 'admin' }, 'missing-user')).rejects.toMatchObject({
      name: 'AccessScopeError',
      status: 404,
      code: 'user_not_found',
    } satisfies Partial<AccessScopeError>);
  });

  test('allows admin to scope to an existing target user', async () => {
    userFindUniqueMock.mockResolvedValue({ id: 'user-2' });

    await expect(resolveScopedUserId({ id: 'admin-1', role: 'admin' }, 'user-2')).resolves.toEqual({
      actorId: 'admin-1',
      targetUserId: 'user-2',
      isImpersonating: true,
    });
  });
});
