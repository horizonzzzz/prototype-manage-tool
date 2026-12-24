import { z } from 'zod';

import { fail, ok } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import { prisma } from '@/lib/prisma';
import { serializeProductListItem } from '@/lib/server/serializers';

const createProductSchema = z.object({
  key: z.string().regex(/^[a-z0-9._-]+$/i, '产品 Key 只能包含字母、数字、点、下划线和中划线'),
  name: z.string().min(1, '产品名称不能为空'),
  description: z.string().optional(),
});

export async function GET(request?: Request) {
  const { scope, response } = await resolveApiAccessScope(request ?? new Request('http://localhost'));
  if (response || !scope) {
    return response ?? fail('Unauthorized', 401);
  }

  const products = await prisma.product.findMany({
    where: { ownerId: scope.targetUserId },
    include: { versions: true },
    orderBy: { createdAt: 'desc' },
  });

  return ok(products.map(serializeProductListItem));
}

export async function POST(request: Request) {
  try {
    const { scope, response } = await resolveApiAccessScope(request);
    if (response || !scope) {
      return response ?? fail('Unauthorized', 401);
    }

    const parsed = createProductSchema.parse(await request.json());
    const product = await prisma.product.create({
      data: {
        ownerId: scope.targetUserId,
        key: parsed.key,
        name: parsed.name,
        description: parsed.description || null,
      },
      include: { versions: true },
    });

    if (scope.isImpersonating) {
      await recordAdminAuditLog({
        actorId: scope.actorId,
        targetUserId: scope.targetUserId,
        action: 'product.create',
        targetType: 'product',
        targetId: String(product.id),
        summary: `Created product ${product.key}`,
        metadata: { productKey: product.key },
      });
    }

    return ok(serializeProductListItem(product), '产品创建成功');
  } catch (error) {
    if (error instanceof z.ZodError) {
      return fail(error.issues[0]?.message ?? '参数错误', 400);
    }

    return fail(error instanceof Error ? error.message : '创建产品失败', 400);
  }
}
