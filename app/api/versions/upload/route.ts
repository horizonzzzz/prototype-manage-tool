export const runtime = 'nodejs';

import { fail, ok } from '@/lib/api';
import { assertSafeRouteSegment } from '@/lib/domain/route-segment';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import { getApiUser } from '@/lib/server/api-auth';
import { processPrototypeUpload } from '@/lib/server/upload-service';

export async function POST(request: Request) {
  try {
    const user = await getApiUser();
    if (!user?.id) {
      return fail('Unauthorized', 401);
    }

    const formData = await request.formData();
    const { scope, response } = await resolveApiAccessScope(request, formData);
    if (response || !scope) {
      return response ?? fail('Unauthorized', 401);
    }

    const productKey = String(formData.get('productKey') ?? '');
    const version = String(formData.get('version') ?? '');
    const title = String(formData.get('title') ?? '');
    const remark = String(formData.get('remark') ?? '');
    const file = formData.get('file');

    if (!productKey || !version || !(file instanceof File)) {
      return fail('Missing upload fields', 400);
    }

    assertSafeRouteSegment(productKey, 'product key');
    assertSafeRouteSegment(version, 'version');

    const result = await processPrototypeUpload({
      userId: scope.targetUserId,
      productKey,
      version,
      title,
      remark,
      fileName: file.name,
      fileSize: file.size,
      buffer: Buffer.from(await file.arrayBuffer()),
    });

    if (scope.isImpersonating) {
      await recordAdminAuditLog({
        actorId: scope.actorId,
        targetUserId: scope.targetUserId,
        action: 'version.upload',
        targetType: 'version',
        targetId: String(result.id),
        summary: `Uploaded version ${productKey}@${version}`,
        metadata: { productKey, version },
      });
    }

    return ok(result, '上传任务已创建');
  } catch (error) {
    return fail(error instanceof Error ? error.message : '上传失败', 400);
  }
}
