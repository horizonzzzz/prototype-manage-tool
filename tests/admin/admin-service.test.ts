import { beforeEach, describe, expect, test, vi } from 'vitest';

const {
  userFindManyMock,
  userCountMock,
  userFindUniqueMock,
  userUpdateMock,
  auditCreateMock,
  auditFindManyMock,
  auditCountMock,
  listUserMcpApiKeysMock,
} = vi.hoisted(() => ({
  userFindManyMock: vi.fn(),
  userCountMock: vi.fn(),
  userFindUniqueMock: vi.fn(),
  userUpdateMock: vi.fn(),
  auditCreateMock: vi.fn(),
  auditFindManyMock: vi.fn(),
  auditCountMock: vi.fn(),
  listUserMcpApiKeysMock: vi.fn(),
}));

const appConfigState = vi.hoisted(() => ({
  adminEmail: 'env-admin@example.com',
}));

vi.mock('@/lib/config', () => ({
  appConfig: appConfigState,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findMany: userFindManyMock,
      count: userCountMock,
      findUnique: userFindUniqueMock,
      update: userUpdateMock,
    },
    adminAuditLog: {
      create: auditCreateMock,
      findMany: auditFindManyMock,
      count: auditCountMock,
    },
  },
}));

vi.mock('@/lib/server/mcp-api-key-service', () => ({
  listUserMcpApiKeys: listUserMcpApiKeysMock,
}));

import { listAdminAuditLogs } from '@/lib/server/admin-audit-log-service';
import { getSystemUserDetail, listUsersWithStats, resetUserPasswordByAdmin } from '@/lib/server/admin-service';
import { verifyPassword } from '@/lib/server/password';
import { changeUserPassword } from '@/lib/server/user-settings-service';

describe('admin service and audit logs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appConfigState.adminEmail = 'env-admin@example.com';
  });

  test('lists users with product, published version, mcp key counts, and env-managed flag', async () => {
    const now = new Date('2026-01-01T00:00:00.000Z');
    userFindManyMock.mockResolvedValue([
      {
        id: 'admin-1',
        email: 'env-admin@example.com',
        name: 'Env Admin',
        image: null,
        role: 'admin',
        createdAt: now,
        updatedAt: now,
        products: [
          { versions: [{ status: 'published' }, { status: 'offline' }] },
          { versions: [{ status: 'published' }] },
        ],
        _count: { mcpApiKeys: 3 },
      },
    ]);
    userCountMock.mockResolvedValue(1);

    const result = await listUsersWithStats({ search: 'admin', page: 1, pageSize: 10 });
    expect(result).toEqual({
      items: [
        {
          id: 'admin-1',
          email: 'env-admin@example.com',
          name: 'Env Admin',
          image: null,
          role: 'admin',
          isEnvManaged: true,
          productCount: 2,
          publishedVersionCount: 2,
          mcpKeyCount: 3,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        },
      ],
      total: 1,
      page: 1,
      pageSize: 10,
      totalPages: 1,
    });
  });

  test('loads system user detail including products and mcp keys', async () => {
    const now = new Date('2026-01-02T00:00:00.000Z');
    userFindUniqueMock.mockResolvedValue({
      id: 'user-2',
      email: 'member@example.com',
      name: 'Member',
      image: null,
      role: 'user',
      createdAt: now,
      updatedAt: now,
      products: [
        {
          id: 10,
          ownerId: 'user-2',
          key: 'crm',
          name: 'CRM',
          description: null,
          createdAt: now,
          versions: [
            {
              id: 1,
              productId: 10,
              version: 'v1',
              title: null,
              remark: null,
              storagePath: '/tmp',
              entryUrl: '/prototypes/user-2/crm/v1/index.html',
              status: 'published',
              isDefault: true,
              createdAt: now,
            },
          ],
        },
      ],
    });
    listUserMcpApiKeysMock.mockResolvedValue([
      {
        id: 5,
        name: 'Default Key',
        token: 'pmt_secret',
        tokenPreview: 'pmt_...ret',
        expiresAt: null,
        createdAt: now.toISOString(),
        products: [{ id: 10, key: 'crm', name: 'CRM' }],
      },
    ]);

    const detail = await getSystemUserDetail('user-2');
    expect(detail.productCount).toBe(1);
    expect(detail.publishedVersionCount).toBe(1);
    expect(detail.mcpKeyCount).toBe(1);
    expect(detail.isEnvManaged).toBe(false);
    expect(detail.availableProducts).toEqual([{ id: 10, key: 'crm', name: 'CRM' }]);
  });

  test('blocks resetting password for env-managed admin account', async () => {
    userFindUniqueMock.mockResolvedValue({
      id: 'admin-1',
      email: 'env-admin@example.com',
    });

    await expect(
      resetUserPasswordByAdmin({
        actorId: 'admin-1',
        userId: 'admin-1',
        newPassword: 'NewPassword123!',
        confirmPassword: 'NewPassword123!',
      }),
    ).rejects.toThrow('password_managed_by_env');

    expect(userUpdateMock).not.toHaveBeenCalled();
    expect(auditCreateMock).not.toHaveBeenCalled();
  });

  test('blocks self password change for env-managed admin account', async () => {
    userFindUniqueMock.mockResolvedValue({
      id: 'admin-1',
      email: 'env-admin@example.com',
      passwordHash: 'stored-hash',
    });

    await expect(
      changeUserPassword({
        userId: 'admin-1',
        currentPassword: 'CurrentPassword123!',
        newPassword: 'NewPassword123!',
        confirmPassword: 'NewPassword123!',
      }),
    ).rejects.toThrow('password_managed_by_env');

    expect(userUpdateMock).not.toHaveBeenCalled();
  });

  test('resets a regular user password and writes an audit log entry', async () => {
    userFindUniqueMock.mockResolvedValue({
      id: 'user-2',
      email: 'member@example.com',
    });

    await resetUserPasswordByAdmin({
      actorId: 'admin-1',
      userId: 'user-2',
      newPassword: 'NewPassword123!',
      confirmPassword: 'NewPassword123!',
    });

    expect(userUpdateMock).toHaveBeenCalledTimes(1);
    const updatedHash = userUpdateMock.mock.calls[0][0].data.passwordHash as string;
    expect(verifyPassword('NewPassword123!', updatedHash)).toBe(true);
    expect(auditCreateMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: 'admin-1',
        action: 'user.password.reset',
        targetUserId: 'user-2',
        targetType: 'user',
        targetId: 'user-2',
      }),
    });
  });

  test('lists paginated audit logs and safely parses metadata json', async () => {
    const now = new Date('2026-01-03T00:00:00.000Z');
    auditFindManyMock.mockResolvedValue([
      {
        id: 7,
        actorId: 'admin-1',
        actor: { email: 'env-admin@example.com', name: 'Env Admin' },
        action: 'user.password.reset',
        targetUserId: 'user-2',
        targetType: 'user',
        targetId: 'user-2',
        summary: 'Reset password for member@example.com',
        metadataJson: '{"email":"member@example.com"}',
        createdAt: now,
      },
    ]);
    auditCountMock.mockResolvedValue(1);

    const result = await listAdminAuditLogs({ page: 1, pageSize: 20 });
    expect(result.items[0]).toMatchObject({
      id: 7,
      actorEmail: 'env-admin@example.com',
      metadata: { email: 'member@example.com' },
      createdAt: now.toISOString(),
    });
  });
});
