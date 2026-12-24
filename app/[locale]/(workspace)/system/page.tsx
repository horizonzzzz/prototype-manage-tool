import { getLocale } from 'next-intl/server';

import { SystemUsersPage } from '@/components/system/system-users-page';
import { listUsersWithStats } from '@/lib/server/admin-service';
import { requireAdminPage } from '@/lib/server/session-user';

export default async function SystemPage() {
  const locale = await getLocale();
  await requireAdminPage(locale);
  const data = await listUsersWithStats({ page: 1, pageSize: 10 });

  return <SystemUsersPage initialData={data} />;
}
