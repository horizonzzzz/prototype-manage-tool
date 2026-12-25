export const runtime = 'nodejs';

import { fail, ok } from '@/lib/api';
import { appConfig } from '@/lib/config';
import { assertSafeRouteSegment } from '@/lib/domain/route-segment';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import { getApiUser } from '@/lib/server/api-auth';
import {
  cleanupTempFile,
  parseMultipartUpload,
  UploadTooLargeError,
} from '@/lib/server/multipart-upload';
import { processPrototypeUpload } from '@/lib/server/upload-service';

export async function POST(request: Request) {
  let tempPath: string | null = null;

  try {
    const user = await getApiUser();
    if (!user?.id) {
      return fail('Unauthorized', 401);
    }

    const parsed = await parseMultipartUpload(request, {
      maxBytes: appConfig.uploadMaxBytes ?? 200 * 1024 * 1024,
      tempDir: appConfig.uploadsTempDir,
    });
    tempPath = parsed.file?.tempPath ?? null;

    // resolveApiAccessScope 读取 asUserId，这里只回填文本字段，避免重新解析请求体。
    const formData = new FormData();
    for (const [key, value] of Object.entries(parsed.fields)) {
      formData.set(key, value);
    }

    const { scope, response } = await resolveApiAccessScope(request, formData);
    if (response || !scope) {
      return response ?? fail('Unauthorized', 401);
    }

    const productKey = String(parsed.fields.productKey ?? '');
    const version = String(parsed.fields.version ?? '');
    const title = String(parsed.fields.title ?? '');
    const remark = String(parsed.fields.remark ?? '');
    const file = parsed.file;

    if (!productKey || !version || !file) {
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
      fileName: file.fileName,
      fileSize: file.fileSize,
      tempArchivePath: file.tempPath,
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
    if (error instanceof UploadTooLargeError) {
      return fail(error.message, 413);
    }
    return fail(error instanceof Error ? error.message : '上传失败', 400);
  } finally {
    // createBuildJob 成功后已把临时文件移走，这里清理残留路径是幂等的。
    await cleanupTempFile(tempPath);
  }
}
