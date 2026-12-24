import { unstable_update } from '@/auth';
import { fail, ok } from '@/lib/api';
import { recordAdminAuditLog } from '@/lib/server/admin-audit-log-service';
import { requireAdminApiUser } from '@/lib/server/api-auth';
import { UserSettingsError, updateUserProfile } from '@/lib/server/user-settings-service';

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
    const formData = await request.formData();
    const name = String(formData.get('name') ?? '');
    const avatarValue = formData.get('avatar');
    const avatarFile = avatarValue instanceof File && avatarValue.size > 0 ? avatarValue : null;

    const profile = await updateUserProfile({ userId, name, avatarFile });

    if (userId === admin.id) {
      await unstable_update({
        user: {
          name: profile.name,
          email: profile.email,
          image: profile.image,
        },
      });
    }

    await recordAdminAuditLog({
      actorId: admin.id,
      action: 'user.profile.update',
      targetUserId: userId,
      targetType: 'user',
      targetId: userId,
      summary: `Updated profile for ${profile.email}`,
      metadata: { name: profile.name, avatarUpdated: Boolean(avatarFile) },
    });

    return ok(profile, 'Profile updated');
  } catch (error) {
    if (error instanceof UserSettingsError) {
      return fail(error.code, error.code === 'user_not_found' ? 404 : 400);
    }

    return fail('profile_update_failed', 400);
  }
}
