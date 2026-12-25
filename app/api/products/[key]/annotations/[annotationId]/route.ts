import { fail, ok } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import {
  AnnotationServiceError,
  buildWorkspaceAnnotationActor,
  deleteProductAnnotation,
  updateProductAnnotation,
} from '@/lib/server/annotation-service';

type Context = {
  params: Promise<{ key: string; annotationId: string }>;
};

function errorStatus(error: unknown) {
  return error instanceof AnnotationServiceError ? error.status : 400;
}

export async function PATCH(request: Request, context: Context) {
  try {
    const { scope, user, response } = await resolveApiAccessScope(request);
    if (response || !scope || !user) {
      return response ?? fail('Unauthorized', 401);
    }

    const { key, annotationId } = await context.params;
    const body = await request.json().catch(() => null);
    const actor = buildWorkspaceAnnotationActor(user, scope.targetUserId);

    const data = await updateProductAnnotation(scope.targetUserId, key, actor, annotationId, body);

    if (scope.isImpersonating) {
      await recordAdminAuditLog({
        actorId: scope.actorId,
        targetUserId: scope.targetUserId,
        action: 'annotation.update',
        targetType: 'annotation',
        targetId: annotationId,
        summary: `Updated annotation #${data.number} in ${key}`,
      });
    }

    return ok(data, '批注已更新');
  } catch (error) {
    return fail(error instanceof Error ? error.message : '更新批注失败', errorStatus(error));
  }
}

export async function DELETE(request: Request, context: Context) {
  try {
    const { scope, user, response } = await resolveApiAccessScope(request);
    if (response || !scope || !user) {
      return response ?? fail('Unauthorized', 401);
    }

    const { key, annotationId } = await context.params;
    const actor = buildWorkspaceAnnotationActor(user, scope.targetUserId);

    await deleteProductAnnotation(scope.targetUserId, key, actor, annotationId);

    if (scope.isImpersonating) {
      await recordAdminAuditLog({
        actorId: scope.actorId,
        targetUserId: scope.targetUserId,
        action: 'annotation.delete',
        targetType: 'annotation',
        targetId: annotationId,
        summary: `Deleted annotation ${annotationId} in ${key}`,
      });
    }

    return ok(null, '批注已删除');
  } catch (error) {
    return fail(error instanceof Error ? error.message : '删除批注失败', errorStatus(error));
  }
}
