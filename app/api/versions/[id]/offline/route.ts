import { fail, ok } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import { setVersionOffline } from '@/lib/server/upload-service';

type Context = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: Request, context: Context) {
  try {
    const { scope, response } = await resolveApiAccessScope(request);
    if (response || !scope) {
      return response ?? fail('Unauthorized', 401);
    }

    const { id } = await context.params;
    await setVersionOffline(scope.targetUserId, Number(id));

    if (scope.isImpersonating) {
      await recordAdminAuditLog({
        actorId: scope.actorId,
        targetUserId: scope.targetUserId,
        action: 'version.offline',
        targetType: 'version',
        targetId: id,
        summary: `Took version ${id} offline`,
      });
    }

    return ok(null, '版本已下线');
  } catch (error) {
    return fail(error instanceof Error ? error.message : '下线版本失败', 400);
  }
}
