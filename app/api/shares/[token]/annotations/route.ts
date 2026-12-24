import { fail, ok } from '@/lib/api';
import {
  attachGuestTokenCookie,
  buildAnnotationActor,
  createGuestToken,
  createShareAnnotation,
  listShareAnnotations,
  readGuestTokenFromRequest,
} from '@/lib/server/annotation-service';
import { getApiUser } from '@/lib/server/api-auth';
import { resolveActiveShareByToken } from '@/lib/server/share-service';

type Context = {
  params: Promise<{ token: string }>;
};

function errorStatus(error: unknown) {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : 400;
}

export async function GET(request: Request, context: Context) {
  try {
    const { token } = await context.params;
    const user = await getApiUser();
    const resolved = await resolveActiveShareByToken(token);
    if (!resolved) {
      return fail('Share not found', 404);
    }

    const actor = buildAnnotationActor(user, request, resolved.product.ownerId);
    const { searchParams } = new URL(request.url);
    const data = await listShareAnnotations(token, actor, {
      status: searchParams.get('status'),
      kind: searchParams.get('kind'),
      pagePath: searchParams.get('pagePath'),
      q: searchParams.get('q'),
    });

    return ok(data);
  } catch (error) {
    return fail(error instanceof Error ? error.message : '获取标注失败', errorStatus(error));
  }
}

export async function POST(request: Request, context: Context) {
  try {
    const { token } = await context.params;
    const user = await getApiUser();
    const resolved = await resolveActiveShareByToken(token);
    if (!resolved) {
      return fail('Share not found', 404);
    }

    const existingGuestToken = readGuestTokenFromRequest(request);
    const issuedGuestToken = !user?.id && !existingGuestToken ? createGuestToken() : null;
    const actor = buildAnnotationActor(user, request, resolved.product.ownerId, issuedGuestToken);

    const body = await request.json().catch(() => null);
    const data = await createShareAnnotation(token, actor, body);
    const response = ok(data, '标注已创建');
    return issuedGuestToken ? attachGuestTokenCookie(response, issuedGuestToken, request) : response;
  } catch (error) {
    return fail(error instanceof Error ? error.message : '创建标注失败', errorStatus(error));
  }
}
