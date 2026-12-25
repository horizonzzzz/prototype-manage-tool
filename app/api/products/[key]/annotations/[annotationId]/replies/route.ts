import { fail, ok } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import {
  AnnotationServiceError,
  buildWorkspaceAnnotationActor,
  createProductAnnotationReply,
} from '@/lib/server/annotation-service';

type Context = {
  params: Promise<{ key: string; annotationId: string }>;
};

function errorStatus(error: unknown) {
  return error instanceof AnnotationServiceError ? error.status : 400;
}

export async function POST(request: Request, context: Context) {
  try {
    const { scope, user, response } = await resolveApiAccessScope(request);
    if (response || !scope || !user) {
      return response ?? fail('Unauthorized', 401);
    }

    const { key, annotationId } = await context.params;
    const body = await request.json().catch(() => null);
    const actor = buildWorkspaceAnnotationActor(user, scope.targetUserId);

    const data = await createProductAnnotationReply(scope.targetUserId, key, actor, annotationId, body);

    if (scope.isImpersonating) {
      await recordAdminAuditLog({
        actorId: scope.actorId,
        targetUserId: scope.targetUserId,
        action: 'annotation.reply.create',
        targetType: 'annotation_reply',
        targetId: data.id,
        summary: `Created reply on annotation ${annotationId} in ${key}`,
      });
    }

    return ok(data, '回复已发布');
  } catch (error) {
    return fail(error instanceof Error ? error.message : '发布回复失败', errorStatus(error));
  }
}
