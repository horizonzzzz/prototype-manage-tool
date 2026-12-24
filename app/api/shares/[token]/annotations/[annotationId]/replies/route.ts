import { fail, ok } from '@/lib/api';
import {
  attachGuestTokenCookie,
  buildAnnotationActor,
  createGuestToken,
  createShareAnnotationReply,
  readGuestTokenFromRequest,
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

export async function POST(request: Request, context: Context) {
  try {
    const { token, annotationId } = await context.params;
    const user = await getApiUser();
    const resolved = await resolveActiveShareByToken(token);
    if (!resolved) {
      return fail('Share not found', 404);
    }

    const existingGuestToken = readGuestTokenFromRequest(request);
    const issuedGuestToken = !user?.id && !existingGuestToken ? createGuestToken() : null;
    const actor = buildAnnotationActor(user, request, resolved.product.ownerId, issuedGuestToken);

    const body = await request.json().catch(() => null);
    const data = await createShareAnnotationReply(token, actor, annotationId, body);
    const response = ok(data, '回复已创建');
    return issuedGuestToken ? attachGuestTokenCookie(response, issuedGuestToken, request) : response;
  } catch (error) {
    return fail(error instanceof Error ? error.message : '创建回复失败', errorStatus(error));
  }
}
