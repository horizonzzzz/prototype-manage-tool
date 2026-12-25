import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';

import { ProfileSettings } from '@/components/settings/profile-settings';
import {
  USER_SETTINGS_ERROR_CODES,
  UserSettingsError,
  getUserSettings,
  type UserSettingsProfile,
} from '@/lib/server/user-settings-service';
import { buildLocalizedHref, requirePageUser } from '@/lib/server/session-user';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('settings');
  return { title: t('title') };
}

export default async function SettingsPage() {
  const locale = await getLocale();
  const user = await requirePageUser(locale);
  const t = await getTranslations('settings');
  let profile: UserSettingsProfile;
  try {
    profile = await getUserSettings(user.id);
  } catch (error) {
    // 兜底并发删除用户导致的失效会话，避免渲染为 500 页面。
    if (error instanceof UserSettingsError && error.code === USER_SETTINGS_ERROR_CODES.userNotFound) {
      redirect(buildLocalizedHref(locale, '/login'));
    }

    throw error;
  }

  return (
    <ProfileSettings
      title={t('title')}
      description={t('description')}
      initialProfile={profile}
    />
  );
}
