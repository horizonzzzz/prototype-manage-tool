import { fail, ok } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import { rotateVersionShare } from '@/lib/server/share-service';

type Context = {
  params: Promise<{ id: string }>;
};

function errorStatus(error: unknown) {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : 400;
}

export async function POST(request: Request, context: Context) {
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

    const data = await rotateVersionShare(scope.targetUserId, versionId);

    if (scope.isImpersonating) {
      await recordAdminAuditLog({
        actorId: scope.actorId,
        targetUserId: scope.targetUserId,
        action: 'version.share.rotate',
        targetType: 'version',
        targetId: id,
        summary: `Rotated share link for version ${id}`,
      });
    }

    return ok(data, '分享链接已重置');
  } catch (error) {
    return fail(error instanceof Error ? error.message : '重置分享链接失败', errorStatus(error));
  }
}
