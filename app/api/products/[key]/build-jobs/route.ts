import { fail, ok } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { listBuildJobs } from '@/lib/server/build-job-service';

type Context = {
  params: Promise<{ key: string }>;
};

export async function GET(request: Request, context: Context) {
  try {
    const { scope, response } = await resolveApiAccessScope(request);
    if (response || !scope) {
      return response ?? fail('Unauthorized', 401);
    }

    const { key } = await context.params;
    return ok(await listBuildJobs(scope.targetUserId, key));
  } catch (error) {
    return fail(error instanceof Error ? error.message : '获取任务列表失败', 400);
  }
}
