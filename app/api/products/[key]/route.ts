import { fail, ok } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import { prisma } from '@/lib/prisma';
import { serializeProductDetail } from '@/lib/server/serializers';
import { deleteProduct, getVersionDownloadabilityMap } from '@/lib/server/upload-service';

type Context = {
  params: Promise<{ key: string }>;
};

export async function GET(request: Request, context: Context) {
  const { scope, response } = await resolveApiAccessScope(request);
  if (response || !scope) {
    return response ?? fail('Unauthorized', 401);
  }

  const { key } = await context.params;
  const product = await prisma.product.findFirst({
    where: { key, ownerId: scope.targetUserId },
    include: {
      versions: {
        orderBy: { createdAt: 'desc' },
      },
    },
  });

  if (!product) {
    return fail('Product not found', 404);
  }

  const downloadabilityMap = await getVersionDownloadabilityMap(
    scope.targetUserId,
    key,
    product.versions.map((version) => version.version),
  );

  return ok(serializeProductDetail(product, downloadabilityMap));
}

export async function DELETE(request: Request, context: Context) {
  try {
    const { scope, response } = await resolveApiAccessScope(request);
    if (response || !scope) {
      return response ?? fail('Unauthorized', 401);
    }

    const { key } = await context.params;
    await deleteProduct(scope.targetUserId, key);

    if (scope.isImpersonating) {
      await recordAdminAuditLog({
        actorId: scope.actorId,
        targetUserId: scope.targetUserId,
        action: 'product.delete',
        targetType: 'product',
        targetId: key,
        summary: `Deleted product ${key}`,
      });
    }

    return ok(null, '产品已删除');
  } catch (error) {
    const message = error instanceof Error ? error.message : '删除产品失败';
    return fail(message, message === 'Product not found' ? 404 : 400);
  }
}
