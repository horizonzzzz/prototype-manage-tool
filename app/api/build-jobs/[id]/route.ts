import { fail, ok } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { getBuildJob } from '@/lib/server/build-job-service';

type Context = {
  params: Promise<{ id: string }>;
};

export async function GET(request: Request, context: Context) {
  try {
    const { scope, response } = await resolveApiAccessScope(request);
    if (response || !scope) {
      return response ?? fail('Unauthorized', 401);
    }

    const { id } = await context.params;
    return ok(await getBuildJob(scope.targetUserId, Number(id)));
  } catch (error) {
    return fail(error instanceof Error ? error.message : '获取任务详情失败', 400);
  }
}
