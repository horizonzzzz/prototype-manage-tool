import { beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  class UserSettingsError extends Error {
    readonly code: string;

    constructor(code: string) {
      super(code);
      this.name = 'UserSettingsError';
      this.code = code;
    }
  }

  return {
    requireAdminApiUserMock: vi.fn(),
    listUsersWithStatsMock: vi.fn(),
    getSystemUserDetailMock: vi.fn(),
    resetUserPasswordByAdminMock: vi.fn(),
    updateUserProfileMock: vi.fn(),
    recordAdminAuditLogMock: vi.fn(),
    listAdminAuditLogsMock: vi.fn(),
    unstableUpdateMock: vi.fn(),
    UserSettingsError,
  };
});

vi.mock('@/lib/server/api-auth', () => ({
  requireAdminApiUser: mocks.requireAdminApiUserMock,
}));

vi.mock('@/lib/server/admin-service', () => ({
  listUsersWithStats: mocks.listUsersWithStatsMock,
  getSystemUserDetail: mocks.getSystemUserDetailMock,
  resetUserPasswordByAdmin: mocks.resetUserPasswordByAdminMock,
}));

vi.mock('@/lib/server/user-settings-service', () => ({
  updateUserProfile: mocks.updateUserProfileMock,
  UserSettingsError: mocks.UserSettingsError,
}));

vi.mock('@/lib/server/admin-audit-log-service', () => ({
  recordAdminAuditLog: mocks.recordAdminAuditLogMock,
  listAdminAuditLogs: mocks.listAdminAuditLogsMock,
}));

vi.mock('@/auth', () => ({
  unstable_update: mocks.unstableUpdateMock,
}));

import { fail } from '@/lib/api';
import { GET as GET_USERS } from '@/app/api/system/users/route';
import { GET as GET_USER_DETAIL } from '@/app/api/system/users/[userId]/route';
import { POST as POST_PROFILE } from '@/app/api/system/users/[userId]/profile/route';
import { POST as POST_PASSWORD } from '@/app/api/system/users/[userId]/password/route';
import { GET as GET_AUDIT_LOGS } from '@/app/api/system/audit-logs/route';

const adminUser = { id: 'admin-1', role: 'admin', email: 'admin@example.com' };

describe('system api routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireAdminApiUserMock.mockResolvedValue({
      user: adminUser,
      response: null,
    });
  });

  test('returns 401 and 403 from the admin guard', async () => {
    mocks.requireAdminApiUserMock.mockResolvedValueOnce({
      user: null,
      response: fail('Unauthorized', 401),
    });
    const unauthorized = await GET_USERS(new Request('http://localhost/api/system/users'));
    expect(unauthorized.status).toBe(401);

    mocks.requireAdminApiUserMock.mockResolvedValueOnce({
      user: null,
      response: fail('Forbidden', 403),
    });
    const forbidden = await GET_AUDIT_LOGS(new Request('http://localhost/api/system/audit-logs'));
    expect(forbidden.status).toBe(403);
    expect(mocks.listUsersWithStatsMock).not.toHaveBeenCalled();
    expect(mocks.listAdminAuditLogsMock).not.toHaveBeenCalled();
  });

  test('lists users with parsed search and pagination params', async () => {
    mocks.listUsersWithStatsMock.mockResolvedValue({
      items: [],
      total: 0,
      page: 2,
      pageSize: 10,
      totalPages: 1,
    });

    const response = await GET_USERS(
      new Request('http://localhost/api/system/users?search=ali&page=2&pageSize=10'),
    );

    expect(response.status).toBe(200);
    expect(mocks.listUsersWithStatsMock).toHaveBeenCalledWith({
      search: 'ali',
      page: 2,
      pageSize: 10,
    });
  });

  test('returns system user detail and maps missing users to 404', async () => {
    mocks.getSystemUserDetailMock.mockResolvedValue({ id: 'user-2', email: 'user@example.com' });

    const response = await GET_USER_DETAIL(new Request('http://localhost/api/system/users/user-2'), {
      params: Promise.resolve({ userId: 'user-2' }),
    });
    expect(response.status).toBe(200);
    expect(mocks.getSystemUserDetailMock).toHaveBeenCalledWith('user-2');

    mocks.getSystemUserDetailMock.mockRejectedValueOnce(new mocks.UserSettingsError('user_not_found'));
    const missing = await GET_USER_DETAIL(new Request('http://localhost/api/system/users/missing'), {
      params: Promise.resolve({ userId: 'missing' }),
    });
    expect(missing.status).toBe(404);
  });

  test('resets a user password and maps env-managed accounts to 403', async () => {
    const success = await POST_PASSWORD(
      new Request('http://localhost/api/system/users/user-2/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword: 'new-password-123', confirmPassword: 'new-password-123' }),
      }),
      { params: Promise.resolve({ userId: 'user-2' }) },
    );

    expect(success.status).toBe(200);
    expect(mocks.resetUserPasswordByAdminMock).toHaveBeenCalledWith({
      actorId: 'admin-1',
      userId: 'user-2',
      newPassword: 'new-password-123',
      confirmPassword: 'new-password-123',
    });

    mocks.resetUserPasswordByAdminMock.mockRejectedValueOnce(
      new mocks.UserSettingsError('password_managed_by_env'),
    );
    const envManaged = await POST_PASSWORD(
      new Request('http://localhost/api/system/users/admin-1/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword: 'new-password-123', confirmPassword: 'new-password-123' }),
      }),
      { params: Promise.resolve({ userId: 'admin-1' }) },
    );
    expect(envManaged.status).toBe(403);
  });

  test('updates another user profile without refreshing the admin session', async () => {
    mocks.updateUserProfileMock.mockResolvedValue({
      id: 'user-2',
      name: 'Updated User',
      email: 'user-2@example.com',
      image: null,
    });

    const formData = new FormData();
    formData.set('name', 'Updated User');
    const response = await POST_PROFILE(
      new Request('http://localhost/api/system/users/user-2/profile', {
        method: 'POST',
        body: formData,
      }),
      { params: Promise.resolve({ userId: 'user-2' }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.updateUserProfileMock).toHaveBeenCalledWith({
      userId: 'user-2',
      name: 'Updated User',
      avatarFile: null,
    });
    expect(mocks.unstableUpdateMock).not.toHaveBeenCalled();
    expect(mocks.recordAdminAuditLogMock).toHaveBeenCalledWith({
      actorId: 'admin-1',
      action: 'user.profile.update',
      targetUserId: 'user-2',
      targetType: 'user',
      targetId: 'user-2',
      summary: 'Updated profile for user-2@example.com',
      metadata: { name: 'Updated User', avatarUpdated: false },
    });
  });

  test('refreshes the session when an admin updates their own profile', async () => {
    mocks.updateUserProfileMock.mockResolvedValue({
      id: 'admin-1',
      name: 'Admin',
      email: 'admin@example.com',
      image: null,
    });

    const formData = new FormData();
    formData.set('name', 'Admin');
    const response = await POST_PROFILE(
      new Request('http://localhost/api/system/users/admin-1/profile', {
        method: 'POST',
        body: formData,
      }),
      { params: Promise.resolve({ userId: 'admin-1' }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.unstableUpdateMock).toHaveBeenCalledWith({
      user: { name: 'Admin', email: 'admin@example.com', image: null },
    });
  });

  test('lists audit logs with parsed filters', async () => {
    mocks.listAdminAuditLogsMock.mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });

    const response = await GET_AUDIT_LOGS(
      new Request(
        'http://localhost/api/system/audit-logs?page=3&pageSize=5&targetUserId=user-2&action=product.create',
      ),
    );

    expect(response.status).toBe(200);
    expect(mocks.listAdminAuditLogsMock).toHaveBeenCalledWith({
      page: 3,
      pageSize: 5,
      targetUserId: 'user-2',
      action: 'product.create',
    });
  });
});
