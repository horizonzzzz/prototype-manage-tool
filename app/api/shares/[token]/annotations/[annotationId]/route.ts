import { fail, ok } from '@/lib/api';
import {
  buildAnnotationActor,
  deleteShareAnnotation,
  updateShareAnnotation,
} from '@/lib/server/annotation-service';
import { getApiUser } from '@/lib/server/api-auth';
import { resolveActiveShareByToken } from '@/lib/server/share-service';

type Context = {
  params: Promise<{ token: string; annotationId: string }>;
};

function errorStatus(error: unknown) {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : 400;
}

export async function PATCH(request: Request, context: Context) {
  try {
    const { token, annotationId } = await context.params;
    const user = await getApiUser();
    const resolved = await resolveActiveShareByToken(token);
    if (!resolved) {
      return fail('Share not found', 404);
    }

    const actor = buildAnnotationActor(user, request, resolved.product.ownerId);
    const body = await request.json().catch(() => null);
    const data = await updateShareAnnotation(token, actor, annotationId, body);

    return ok(data, '标注已更新');
  } catch (error) {
    return fail(error instanceof Error ? error.message : '更新标注失败', errorStatus(error));
  }
}

export async function DELETE(request: Request, context: Context) {
  try {
    const { token, annotationId } = await context.params;
    const user = await getApiUser();
    const resolved = await resolveActiveShareByToken(token);
    if (!resolved) {
      return fail('Share not found', 404);
    }

    const actor = buildAnnotationActor(user, request, resolved.product.ownerId);
    await deleteShareAnnotation(token, actor, annotationId);

    return ok(null, '标注已删除');
  } catch (error) {
    return fail(error instanceof Error ? error.message : '删除标注失败', errorStatus(error));
  }
}
