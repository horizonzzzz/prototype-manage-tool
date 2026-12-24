import { fail, ok } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import { setDefaultVersion } from '@/lib/server/upload-service';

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
    await setDefaultVersion(scope.targetUserId, Number(id));

    if (scope.isImpersonating) {
      await recordAdminAuditLog({
        actorId: scope.actorId,
        targetUserId: scope.targetUserId,
        action: 'version.set_default',
        targetType: 'version',
        targetId: id,
        summary: `Set version ${id} as default`,
      });
    }

    return ok(null, '默认版本已更新');
  } catch (error) {
    return fail(error instanceof Error ? error.message : '更新默认版本失败', 400);
  }
}
