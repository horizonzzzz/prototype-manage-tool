import { z } from 'zod';

import { fail, ok } from '@/lib/api';
import { requireAdminApiUser } from '@/lib/server/api-auth';
import { resetUserPasswordByAdmin } from '@/lib/server/admin-service';
import { UserSettingsError } from '@/lib/server/user-settings-service';

const resetPasswordSchema = z.object({
  newPassword: z.string(),
  confirmPassword: z.string(),
});

type Context = {
  params: Promise<{ userId: string }>;
};

export async function POST(request: Request, context: Context) {
  const { user: admin, response } = await requireAdminApiUser();
  if (response || !admin) {
    return response ?? fail('Unauthorized', 401);
  }

  try {
    const { userId } = await context.params;
    const parsed = resetPasswordSchema.parse(await request.json());
    await resetUserPasswordByAdmin({
      actorId: admin.id,
      userId,
      newPassword: parsed.newPassword,
      confirmPassword: parsed.confirmPassword,
    });

    return ok(null, 'Password updated');
  } catch (error) {
    if (error instanceof z.ZodError) {
      return fail('password_payload_invalid', 400);
    }

    if (error instanceof UserSettingsError) {
      if (error.code === 'user_not_found') {
        return fail(error.code, 404);
      }

      if (error.code === 'password_managed_by_env') {
        return fail(error.code, 403);
      }

      return fail(error.code, 400);
    }

    return fail('password_update_failed', 400);
  }
}
