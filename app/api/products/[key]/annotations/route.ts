import { fail, ok } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import {
  AnnotationServiceError,
  buildWorkspaceAnnotationActor,
  listProductAnnotations,
} from '@/lib/server/annotation-service';

type Context = {
  params: Promise<{ key: string }>;
};

function errorStatus(error: unknown) {
  return error instanceof AnnotationServiceError ? error.status : 400;
}

export async function GET(request: Request, context: Context) {
  try {
    const { scope, user, response } = await resolveApiAccessScope(request);
    if (response || !scope || !user) {
      return response ?? fail('Unauthorized', 401);
    }

    const { key } = await context.params;
    const { searchParams } = new URL(request.url);
    const actor = buildWorkspaceAnnotationActor(user, scope.targetUserId);

    const data = await listProductAnnotations(scope.targetUserId, key, actor, {
      version: searchParams.get('v'),
      status: searchParams.get('status'),
      kind: searchParams.get('kind'),
      category: searchParams.get('category'),
      pagePath: searchParams.get('pagePath'),
      q: searchParams.get('q'),
      sort: searchParams.get('sort'),
      page: searchParams.get('page'),
      pageSize: searchParams.get('pageSize'),
    });

    return ok(data);
  } catch (error) {
    return fail(error instanceof Error ? error.message : '加载批注列表失败', errorStatus(error));
  }
}
