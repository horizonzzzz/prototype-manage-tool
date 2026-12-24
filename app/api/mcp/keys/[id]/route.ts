import { fail, ok } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import { deleteUserMcpApiKey } from '@/lib/server/mcp-api-key-service';

type Context = {
  params: Promise<{ id: string }>;
};

export async function DELETE(request: Request, context: Context) {
  try {
    const { scope, response } = await resolveApiAccessScope(request);
    if (response || !scope) {
      return response ?? fail('Unauthorized', 401);
    }

    const { id } = await context.params;
    const parsedId = Number(id);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
      return fail('Invalid MCP key id', 400);
    }

    await deleteUserMcpApiKey(scope.targetUserId, parsedId);

    if (scope.isImpersonating) {
      await recordAdminAuditLog({
        actorId: scope.actorId,
        targetUserId: scope.targetUserId,
        action: 'mcp_key.delete',
        targetType: 'mcp_api_key',
        targetId: id,
        summary: `Deleted MCP key ${id}`,
      });
    }

    return ok(null, 'MCP key 已删除');
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'MCP key 删除失败', 404);
  }
}
