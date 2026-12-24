import { normalizeUserRole } from '@/lib/domain/roles';
import { prisma } from '@/lib/prisma';
import { isEnvManagedAdminEmail } from '@/lib/server/admin-bootstrap';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import { listUserMcpApiKeys } from '@/lib/server/mcp-api-key-service';
import { hashPassword } from '@/lib/server/password';
import { serializeProductListItem } from '@/lib/server/serializers';
import { USER_SETTINGS_ERROR_CODES, UserSettingsError } from '@/lib/server/user-settings-service';
import type { SystemUserDetail, SystemUserListItem, SystemUserListResponse } from '@/lib/types';

type ListUsersWithStatsOptions = {
  search?: string;
  page?: number;
  pageSize?: number;
};

type ResetUserPasswordByAdminInput = {
  actorId: string;
  userId: string;
  newPassword: string;
  confirmPassword: string;
};

export async function listUsersWithStats(
  options: ListUsersWithStatsOptions = {},
): Promise<SystemUserListResponse> {
  const page = Math.max(1, Math.floor(options.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(options.pageSize ?? 20)));
  const search = options.search?.trim();
  const where = search
    ? {
        OR: [{ email: { contains: search } }, { name: { contains: search } }],
      }
    : {};

  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      select: {
        id: true,
        email: true,
        name: true,
        image: true,
        role: true,
        createdAt: true,
        updatedAt: true,
        products: {
          select: {
            versions: {
              select: {
                status: true,
              },
            },
          },
        },
        _count: {
          select: {
            mcpApiKeys: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.user.count({ where }),
  ]);

  const items: SystemUserListItem[] = users.map((user) => ({
    id: user.id,
    email: user.email,
    name: user.name?.trim() || user.email,
    image: user.image,
    role: normalizeUserRole(user.role),
    isEnvManaged: isEnvManagedAdminEmail(user.email),
    productCount: user.products.length,
    publishedVersionCount: user.products.reduce(
      (count, product) => count + product.versions.filter((version) => version.status === 'published').length,
      0,
    ),
    mcpKeyCount: user._count.mcpApiKeys,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  }));

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function getSystemUserDetail(userId: string): Promise<SystemUserDetail> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      image: true,
      role: true,
      createdAt: true,
      updatedAt: true,
      products: {
        include: {
          versions: true,
        },
        orderBy: { createdAt: 'desc' },
      },
    },
  });

  if (!user) {
    throw new UserSettingsError(USER_SETTINGS_ERROR_CODES.userNotFound);
  }

  const products = user.products.map(serializeProductListItem);
  const mcpKeys = await listUserMcpApiKeys(userId);

  return {
    id: user.id,
    email: user.email,
    name: user.name?.trim() || user.email,
    image: user.image,
    role: normalizeUserRole(user.role),
    isEnvManaged: isEnvManagedAdminEmail(user.email),
    productCount: products.length,
    publishedVersionCount: products.reduce((count, product) => count + product.publishedCount, 0),
    mcpKeyCount: mcpKeys.length,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
    products,
    mcpKeys,
    availableProducts: products.map((product) => ({
      id: product.id,
      key: product.key,
      name: product.name,
    })),
  };
}

export async function resetUserPasswordByAdmin({
  actorId,
  userId,
  newPassword,
  confirmPassword,
}: ResetUserPasswordByAdminInput) {
  if (newPassword.length < 8) {
    throw new UserSettingsError(USER_SETTINGS_ERROR_CODES.passwordTooShort);
  }

  if (newPassword !== confirmPassword) {
    throw new UserSettingsError(USER_SETTINGS_ERROR_CODES.passwordConfirmationMismatch);
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
    },
  });

  if (!user) {
    throw new UserSettingsError(USER_SETTINGS_ERROR_CODES.userNotFound);
  }

  if (isEnvManagedAdminEmail(user.email)) {
    throw new UserSettingsError(USER_SETTINGS_ERROR_CODES.passwordManagedByEnv);
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      passwordHash: hashPassword(newPassword),
    },
  });

  await recordAdminAuditLog({
    actorId,
    action: 'user.password.reset',
    targetUserId: userId,
    targetType: 'user',
    targetId: userId,
    summary: `Reset password for ${user.email}`,
    metadata: { email: user.email },
  });
}
