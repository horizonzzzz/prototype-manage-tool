import { prisma } from '@/lib/prisma';
import type { AdminAuditLogItem, AdminAuditLogListResponse } from '@/lib/types';

type RecordAdminAuditLogInput = {
  actorId: string;
  action: string;
  targetUserId?: string | null;
  targetType: string;
  targetId?: string | null;
  summary: string;
  metadata?: Record<string, unknown>;
};

type ListAdminAuditLogsOptions = {
  page?: number;
  pageSize?: number;
  targetUserId?: string;
  action?: string;
};

function parseMetadata(metadataJson: string | null): Record<string, unknown> | null {
  if (!metadataJson) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(metadataJson);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export async function recordAdminAuditLog(input: RecordAdminAuditLogInput) {
  try {
    await prisma.adminAuditLog.create({
      data: {
        actorId: input.actorId,
        action: input.action,
        targetUserId: input.targetUserId ?? null,
        targetType: input.targetType,
        targetId: input.targetId ?? null,
        summary: input.summary,
        metadataJson: input.metadata ? JSON.stringify(input.metadata) : null,
      },
    });
  } catch (error) {
    console.error('[admin-audit-log] failed to record audit log', error);
  }
}

export async function listAdminAuditLogs(
  options: ListAdminAuditLogsOptions = {},
): Promise<AdminAuditLogListResponse> {
  const page = Math.max(1, Math.floor(options.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(options.pageSize ?? 20)));
  const where: { targetUserId?: string; action?: string } = {};
  if (options.targetUserId) {
    where.targetUserId = options.targetUserId;
  }
  if (options.action) {
    where.action = options.action;
  }

  const [records, total] = await Promise.all([
    prisma.adminAuditLog.findMany({
      where,
      include: {
        actor: {
          select: {
            email: true,
            name: true,
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.adminAuditLog.count({ where }),
  ]);

  const items: AdminAuditLogItem[] = records.map((record) => ({
    id: record.id,
    actorId: record.actorId,
    actorEmail: record.actor.email,
    actorName: record.actor.name?.trim() || record.actor.email,
    action: record.action,
    targetUserId: record.targetUserId,
    targetType: record.targetType,
    targetId: record.targetId,
    summary: record.summary,
    metadata: parseMetadata(record.metadataJson),
    createdAt: record.createdAt.toISOString(),
  }));

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
