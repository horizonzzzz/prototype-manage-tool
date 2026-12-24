import { fail, ok } from '@/lib/api';
import { updateShareSettingsSchema } from '@/lib/domain/annotation';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import { getVersionShareInfo, updateVersionShareSettings } from '@/lib/server/share-service';

type Context = {
  params: Promise<{ id: string }>;
};

function errorStatus(error: unknown) {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : 400;
}

export async function GET(request: Request, context: Context) {
  try {
    const { scope, response } = await resolveApiAccessScope(request);
    if (response || !scope) {
      return response ?? fail('Unauthorized', 401);
    }

    const { id } = await context.params;
    const versionId = Number(id);
    if (!Number.isInteger(versionId)) {
      return fail('Invalid version id', 400);
    }

    const data = await getVersionShareInfo(scope.targetUserId, versionId);
    return ok(data);
  } catch (error) {
    return fail(error instanceof Error ? error.message : '获取分享设置失败', errorStatus(error));
  }
}

export async function PATCH(request: Request, context: Context) {
  try {
    const { scope, response } = await resolveApiAccessScope(request);
    if (response || !scope) {
      return response ?? fail('Unauthorized', 401);
    }

    const { id } = await context.params;
    const versionId = Number(id);
    if (!Number.isInteger(versionId)) {
      return fail('Invalid version id', 400);
    }

    const body = await request.json().catch(() => null);
    const parsed = updateShareSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? 'Invalid share settings', 400);
    }

    const data = await updateVersionShareSettings(scope.targetUserId, versionId, parsed.data);

    if (scope.isImpersonating) {
      await recordAdminAuditLog({
        actorId: scope.actorId,
        targetUserId: scope.targetUserId,
        action: 'version.share.update',
        targetType: 'version',
        targetId: id,
        summary: `Updated share settings for version ${id}`,
      });
    }

    return ok(data, '分享设置已更新');
  } catch (error) {
    return fail(error instanceof Error ? error.message : '更新分享设置失败', errorStatus(error));
  }
}
