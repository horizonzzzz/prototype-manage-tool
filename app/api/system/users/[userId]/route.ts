import { fail, ok } from '@/lib/api';
import { requireAdminApiUser } from '@/lib/server/api-auth';
import { getSystemUserDetail } from '@/lib/server/admin-service';
import { UserSettingsError } from '@/lib/server/user-settings-service';

type Context = {
  params: Promise<{ userId: string }>;
};

export async function GET(_request: Request, context: Context) {
  const { response } = await requireAdminApiUser();
  if (response) {
    return response;
  }

  try {
    const { userId } = await context.params;
    return ok(await getSystemUserDetail(userId));
  } catch (error) {
    if (error instanceof UserSettingsError) {
      return fail(error.code, error.code === 'user_not_found' ? 404 : 400);
    }

    return fail('load_user_detail_failed', 400);
  }
}
