import { fail, ok } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import {
  AnnotationServiceError,
  batchUpdateProductAnnotations,
  buildWorkspaceAnnotationActor,
} from '@/lib/server/annotation-service';

type Context = {
  params: Promise<{ key: string }>;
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

    const { key } = await context.params;
    const body = await request.json().catch(() => null);
    const actor = buildWorkspaceAnnotationActor(user, scope.targetUserId);

    const data = await batchUpdateProductAnnotations(scope.targetUserId, key, actor, body);

    if (scope.isImpersonating) {
      const version =
        body && typeof body === 'object' && 'version' in body && typeof body.version === 'string'
          ? body.version.trim()
          : '';
      await recordAdminAuditLog({
        actorId: scope.actorId,
        targetUserId: scope.targetUserId,
        action: 'annotation.batch',
        targetType: 'product_version',
        targetId: version ? `${key}@${version}` : key,
        summary: `Batch ${data.action} ${data.affectedCount} annotations in ${key}${version ? `@${version}` : ''}`,
        metadata: {
          action: data.action,
          affectedCount: data.affectedCount,
          version: version || null,
        },
      });
    }

    return ok(data, '批量操作已完成');
  } catch (error) {
    return fail(error instanceof Error ? error.message : '批量操作失败', errorStatus(error));
  }
}
