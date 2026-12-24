import type { JWT } from 'next-auth/jwt';
import { describe, expect, test, vi } from 'vitest';

import { resolveTrustHost, syncJwtTokenWithUser } from '@/lib/server/auth-config';
import { readProjectSource } from '@/tests/support/project-source';

const authSource = readProjectSource('auth.ts');

describe('auth configuration', () => {
  test('uses jwt sessions for credentials auth and wires trustHost and user sync', () => {
    expect(authSource).toContain("session: { strategy: 'jwt' }");
    expect(authSource).toContain('trustHost: resolveTrustHost()');
    expect(authSource).toContain('syncJwtTokenWithUser(');
    expect(authSource).toContain('async jwt(');
    expect(authSource).toContain('session.user.id');
    expect(authSource).toContain('token.sub');
  });

  test('parses AUTH_TRUST_HOST booleans explicitly instead of treating "false" as truthy', () => {
    expect(resolveTrustHost({ NODE_ENV: 'production', AUTH_TRUST_HOST: 'true' })).toBe(true);
    expect(resolveTrustHost({ NODE_ENV: 'production', AUTH_TRUST_HOST: '1' })).toBe(true);
    expect(resolveTrustHost({ NODE_ENV: 'production', AUTH_TRUST_HOST: 'false' })).toBe(false);
    expect(resolveTrustHost({ NODE_ENV: 'production', AUTH_TRUST_HOST: '0' })).toBe(false);
    expect(resolveTrustHost({ NODE_ENV: 'development', AUTH_TRUST_HOST: 'false' })).toBe(false);
    expect(resolveTrustHost({ NODE_ENV: 'production', AUTH_TRUST_HOST: '' })).toBe(false);
    expect(resolveTrustHost({ NODE_ENV: 'production', AUTH_URL: 'https://proto.example.com' })).toBe(true);
    expect(resolveTrustHost({ NODE_ENV: 'development' })).toBe(true);
    expect(resolveTrustHost({ NODE_ENV: 'production' })).toBe(false);
  });

  test('invalidates jwt tokens when subject is missing or user no longer exists', async () => {
    const findUserById = vi.fn().mockResolvedValue(null);

    await expect(syncJwtTokenWithUser({} as JWT, findUserById)).resolves.toBeNull();
    expect(findUserById).not.toHaveBeenCalled();

    await expect(syncJwtTokenWithUser({ sub: 'deleted-user' } as JWT, findUserById)).resolves.toBeNull();
    expect(findUserById).toHaveBeenCalledWith('deleted-user');
  });

  test('refreshes jwt claims from database records and normalizes roles', async () => {
    const findUserById = vi.fn().mockResolvedValue({
      id: 'user-1',
      name: 'Updated Name',
      email: 'updated@example.com',
      image: '/user-avatars/user-1/avatar.png',
      role: 'admin',
    });

    const refreshed = await syncJwtTokenWithUser(
      {
        sub: 'user-1',
        name: 'Old Name',
        email: 'old@example.com',
        picture: null,
        role: 'user',
      } as JWT,
      findUserById,
    );

    expect(refreshed).toEqual({
      sub: 'user-1',
      name: 'Updated Name',
      email: 'updated@example.com',
      picture: '/user-avatars/user-1/avatar.png',
      role: 'admin',
    });

    findUserById.mockResolvedValueOnce({
      id: 'user-1',
      name: 'Regular User',
      email: 'user@example.com',
      image: null,
      role: 'unexpected-role',
    });

    const downgraded = await syncJwtTokenWithUser({ sub: 'user-1', role: 'admin' } as JWT, findUserById);
    expect(downgraded?.role).toBe('user');
  });
});
