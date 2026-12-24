import { z } from 'zod';

import { fail, ok } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import { createUserMcpApiKey, listUserMcpApiKeys } from '@/lib/server/mcp-api-key-service';

const createMcpKeySchema = z.object({
  name: z.string().trim().min(1, '请输入 Key 名称'),
  productIds: z.array(z.number().int().positive()).min(1, '请至少授权一个产品'),
  expiresAt: z.union([z.string().datetime(), z.null()]).optional(),
});

export async function GET(request?: Request) {
  const { scope, response } = await resolveApiAccessScope(request ?? new Request('http://localhost'));
  if (response || !scope) {
    return response ?? fail('Unauthorized', 401);
  }

  return ok(await listUserMcpApiKeys(scope.targetUserId));
}

export async function POST(request: Request) {
  try {
    const { scope, response } = await resolveApiAccessScope(request);
    if (response || !scope) {
      return response ?? fail('Unauthorized', 401);
    }

    const parsed = createMcpKeySchema.parse(await request.json());
    const created = await createUserMcpApiKey({
      userId: scope.targetUserId,
      name: parsed.name,
      productIds: parsed.productIds,
      expiresAt: parsed.expiresAt ?? null,
    });

    if (scope.isImpersonating) {
      await recordAdminAuditLog({
        actorId: scope.actorId,
        targetUserId: scope.targetUserId,
        action: 'mcp_key.create',
        targetType: 'mcp_api_key',
        targetId: String(created.id),
        summary: `Created MCP key ${created.name}`,
        metadata: { name: created.name },
      });
    }

    return ok(created, 'MCP key 创建成功');
  } catch (error) {
    if (error instanceof z.ZodError) {
      return fail(error.issues[0]?.message ?? '参数错误', 400);
    }

    return fail(error instanceof Error ? error.message : 'MCP key 创建失败', 400);
  }
}
