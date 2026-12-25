import { fail, ok } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import {
  AnnotationServiceError,
  updateVersionShareSettings,
} from '@/lib/server/annotation-service';

type Context = {
  params: Promise<{ key: string; version: string }>;
};

function errorStatus(error: unknown) {
  return error instanceof AnnotationServiceError ? error.status : 400;
}

export async function PATCH(request: Request, context: Context) {
  try {
    const { scope, response } = await resolveApiAccessScope(request);
    if (response || !scope) {
      return response ?? fail('Unauthorized', 401);
    }

    const { key, version } = await context.params;
    const body = await request.json().catch(() => null);

    const data = await updateVersionShareSettings(scope.targetUserId, key, version, body);

    if (scope.isImpersonating) {
      await recordAdminAuditLog({
        actorId: scope.actorId,
        targetUserId: scope.targetUserId,
        action: 'version.share.update',
        targetType: 'product_version',
        targetId: `${key}@${data.version}`,
        summary: `Updated share settings for ${key}@${data.version} (allowComments=${data.allowComments})`,
        metadata: {
          allowComments: data.allowComments,
          shareToken: data.shareToken,
        },
      });
    }

    return ok(data, '分享设置已更新');
  } catch (error) {
    return fail(error instanceof Error ? error.message : '更新分享设置失败', errorStatus(error));
  }
}
