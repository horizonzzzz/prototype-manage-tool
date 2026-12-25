import { fail, ok } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import {
  AnnotationServiceError,
  buildWorkspaceAnnotationActor,
  deleteProductReply,
  updateProductReply,
} from '@/lib/server/annotation-service';

type Context = {
  params: Promise<{ key: string; replyId: string }>;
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

    const { key, replyId } = await context.params;
    const body = await request.json().catch(() => null);
    const actor = buildWorkspaceAnnotationActor(user, scope.targetUserId);

    const data = await updateProductReply(scope.targetUserId, key, actor, replyId, body);

    if (scope.isImpersonating) {
      await recordAdminAuditLog({
        actorId: scope.actorId,
        targetUserId: scope.targetUserId,
        action: 'annotation.reply.update',
        targetType: 'annotation_reply',
        targetId: replyId,
        summary: `Updated reply ${replyId} in ${key}`,
      });
    }

    return ok(data, '回复已更新');
  } catch (error) {
    return fail(error instanceof Error ? error.message : '更新回复失败', errorStatus(error));
  }
}

export async function DELETE(request: Request, context: Context) {
  try {
    const { scope, user, response } = await resolveApiAccessScope(request);
    if (response || !scope || !user) {
      return response ?? fail('Unauthorized', 401);
    }

    const { key, replyId } = await context.params;
    const actor = buildWorkspaceAnnotationActor(user, scope.targetUserId);

    await deleteProductReply(scope.targetUserId, key, actor, replyId);

    if (scope.isImpersonating) {
      await recordAdminAuditLog({
        actorId: scope.actorId,
        targetUserId: scope.targetUserId,
        action: 'annotation.reply.delete',
        targetType: 'annotation_reply',
        targetId: replyId,
        summary: `Deleted reply ${replyId} in ${key}`,
      });
    }

    return ok(null, '回复已删除');
  } catch (error) {
    return fail(error instanceof Error ? error.message : '删除回复失败', errorStatus(error));
  }
}
