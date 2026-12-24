import { fail, ok } from '@/lib/api';
import {
  buildAnnotationActor,
  deleteShareReply,
  updateShareReply,
} from '@/lib/server/annotation-service';
import { getApiUser } from '@/lib/server/api-auth';
import { resolveActiveShareByToken } from '@/lib/server/share-service';

type Context = {
  params: Promise<{ token: string; replyId: string }>;
};

function errorStatus(error: unknown) {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : 400;
}

export async function PATCH(request: Request, context: Context) {
  try {
    const { token, replyId } = await context.params;
    const user = await getApiUser();
    const resolved = await resolveActiveShareByToken(token);
    if (!resolved) {
      return fail('Share not found', 404);
    }

    const actor = buildAnnotationActor(user, request, resolved.product.ownerId);
    const body = await request.json().catch(() => null);
    const data = await updateShareReply(token, actor, replyId, body);

    return ok(data, '回复已更新');
  } catch (error) {
    return fail(error instanceof Error ? error.message : '更新回复失败', errorStatus(error));
  }
}

export async function DELETE(request: Request, context: Context) {
  try {
    const { token, replyId } = await context.params;
    const user = await getApiUser();
    const resolved = await resolveActiveShareByToken(token);
    if (!resolved) {
      return fail('Share not found', 404);
    }

    const actor = buildAnnotationActor(user, request, resolved.product.ownerId);
    await deleteShareReply(token, actor, replyId);

    return ok(null, '回复已删除');
  } catch (error) {
    return fail(error instanceof Error ? error.message : '删除回复失败', errorStatus(error));
  }
}
