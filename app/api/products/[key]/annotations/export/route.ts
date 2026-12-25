import { fail } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import {
  AnnotationServiceError,
  buildWorkspaceAnnotationActor,
  exportProductAnnotationsMarkdown,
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

    const { markdown, filename } = await exportProductAnnotationsMarkdown(
      scope.targetUserId,
      key,
      actor,
      {
        version: searchParams.get('v'),
        status: searchParams.get('status'),
        kind: searchParams.get('kind'),
        category: searchParams.get('category'),
        pagePath: searchParams.get('pagePath'),
        q: searchParams.get('q'),
        sort: searchParams.get('sort'),
        locale: searchParams.get('locale'),
      },
    );

    return new Response(markdown, {
      status: 200,
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return fail(error instanceof Error ? error.message : '导出批注失败', errorStatus(error));
  }
}
