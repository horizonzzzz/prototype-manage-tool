import { fail, ok } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import { deleteVersion } from '@/lib/server/upload-service';

type Context = {
  params: Promise<{ id: string }>;
};

export async function DELETE(request: Request, context: Context) {
  try {
    const { scope, response } = await resolveApiAccessScope(request);
    if (response || !scope) {
      return response ?? fail('Unauthorized', 401);
    }

    const { id } = await context.params;
    await deleteVersion(scope.targetUserId, Number(id));

    if (scope.isImpersonating) {
      await recordAdminAuditLog({
        actorId: scope.actorId,
        targetUserId: scope.targetUserId,
        action: 'version.delete',
        targetType: 'version',
        targetId: id,
        summary: `Deleted version ${id}`,
      });
    }

    return ok(null, '版本已删除');
  } catch (error) {
    return fail(error instanceof Error ? error.message : '删除版本失败', 400);
  }
}
