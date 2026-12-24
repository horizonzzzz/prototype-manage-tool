import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const { userFindUniqueMock, userCreateMock, userUpdateMock } = vi.hoisted(() => ({
  userFindUniqueMock: vi.fn(),
  userCreateMock: vi.fn(),
  userUpdateMock: vi.fn(),
}));

const appConfigState = vi.hoisted(() => ({
  adminEmail: '',
  adminPasswordHash: '',
  adminPassword: '',
}));

vi.mock('@/lib/config', () => ({
  appConfig: appConfigState,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findUnique: userFindUniqueMock,
      create: userCreateMock,
      update: userUpdateMock,
    },
  },
}));

import {
  bootstrapEnvAdmin,
  isEnvManagedAdminEmail,
  isValidPasswordHashFormat,
} from '@/lib/server/admin-bootstrap';
import { hashPassword } from '@/lib/server/password';

describe('admin bootstrap', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appConfigState.adminEmail = '';
    appConfigState.adminPasswordHash = '';
    appConfigState.adminPassword = '';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('validates salt:hash password hash format', () => {
    const generated = hashPassword('StrongPass123!');
    expect(isValidPasswordHashFormat(generated)).toBe(true);
    expect(isValidPasswordHashFormat('not-a-hash')).toBe(false);
    expect(isValidPasswordHashFormat('abc:def')).toBe(false);
  });

  test('matches env-managed admin email case-insensitively and returns false when unconfigured', () => {
    expect(isEnvManagedAdminEmail('admin@example.com')).toBe(false);

    appConfigState.adminEmail = 'admin@example.com';
    expect(isEnvManagedAdminEmail('  ADMIN@Example.com ')).toBe(true);
    expect(isEnvManagedAdminEmail('other@example.com')).toBe(false);
  });

  test('skips when ADMIN_EMAIL is not configured', async () => {
    await expect(bootstrapEnvAdmin()).resolves.toEqual({
      status: 'skipped',
      reason: 'no_admin_email',
    });
    expect(userFindUniqueMock).not.toHaveBeenCalled();
  });

  test('skips with warning when ADMIN_EMAIL is set without password or hash', async () => {
    appConfigState.adminEmail = 'admin@example.com';
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(bootstrapEnvAdmin()).resolves.toEqual({
      status: 'skipped',
      reason: 'missing_admin_password',
    });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(userFindUniqueMock).not.toHaveBeenCalled();
  });

  test('throws on malformed ADMIN_PASSWORD_HASH', async () => {
    appConfigState.adminEmail = 'admin@example.com';
    appConfigState.adminPasswordHash = 'invalid-hash-value';

    await expect(bootstrapEnvAdmin()).rejects.toThrow('ADMIN_PASSWORD_HASH format is invalid');
  });

  test('creates admin user when missing using ADMIN_PASSWORD_HASH', async () => {
    const passwordHash = hashPassword('AdminPass123!');
    appConfigState.adminEmail = 'admin@example.com';
    appConfigState.adminPasswordHash = passwordHash;
    userFindUniqueMock.mockResolvedValue(null);
    userCreateMock.mockResolvedValue({ id: 'admin-1' });

    await expect(bootstrapEnvAdmin()).resolves.toEqual({
      status: 'created',
      userId: 'admin-1',
    });
    expect(userCreateMock).toHaveBeenCalledWith({
      data: {
        email: 'admin@example.com',
        name: 'admin',
        role: 'admin',
        passwordHash,
      },
      select: { id: true },
    });
  });

  test('updates existing user when role or password differs', async () => {
    const newHash = hashPassword('NewAdminPass123!');
    appConfigState.adminEmail = 'admin@example.com';
    appConfigState.adminPasswordHash = newHash;
    userFindUniqueMock.mockResolvedValue({
      id: 'admin-1',
      role: 'user',
      passwordHash: hashPassword('OldPass123!'),
    });

    await expect(bootstrapEnvAdmin()).resolves.toEqual({
      status: 'updated',
      userId: 'admin-1',
    });
    expect(userUpdateMock).toHaveBeenCalledWith({
      where: { id: 'admin-1' },
      data: {
        role: 'admin',
        passwordHash: newHash,
      },
    });
  });

  test('returns unchanged when role and plaintext password already match', async () => {
    appConfigState.adminEmail = 'admin@example.com';
    appConfigState.adminPassword = 'PlainPassword123!';
    userFindUniqueMock.mockResolvedValue({
      id: 'admin-1',
      role: 'admin',
      passwordHash: hashPassword('PlainPassword123!'),
    });

    await expect(bootstrapEnvAdmin()).resolves.toEqual({
      status: 'unchanged',
      userId: 'admin-1',
    });
    expect(userUpdateMock).not.toHaveBeenCalled();
  });
});
