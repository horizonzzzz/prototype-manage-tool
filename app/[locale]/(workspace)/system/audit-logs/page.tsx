import { getLocale } from 'next-intl/server';

import { SystemAuditLogsPage } from '@/components/system/system-audit-logs-page';
import { listAdminAuditLogs } from '@/lib/server/admin-audit-log-service';
import { requireAdminPage } from '@/lib/server/session-user';

export default async function SystemAuditLogsRoute() {
  const locale = await getLocale();
  await requireAdminPage(locale);
  const data = await listAdminAuditLogs({ page: 1, pageSize: 20 });

  return <SystemAuditLogsPage initialData={data} />;
}
