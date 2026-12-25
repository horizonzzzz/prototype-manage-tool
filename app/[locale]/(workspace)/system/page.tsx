import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';

import { SystemUsersPage } from '@/components/system/system-users-page';
import { listUsersWithStats } from '@/lib/server/admin-service';
import { requireAdminPage } from '@/lib/server/session-user';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('workspaceShell.nav');
  return { title: t('system') };
}

export default async function SystemPage() {
  const locale = await getLocale();
  await requireAdminPage(locale);
  const data = await listUsersWithStats({ page: 1, pageSize: 10 });

  return <SystemUsersPage initialData={data} />;
}
