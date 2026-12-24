import { headers } from 'next/headers';
import { getLocale, getTranslations } from 'next-intl/server';
import { ArrowLeft } from 'lucide-react';

import { SystemUserDetailPage } from '@/components/system/system-user-detail-page';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { appConfig } from '@/lib/config';
import { getSystemUserDetail } from '@/lib/server/admin-service';
import { buildMcpEndpointUrl, resolveRequestOrigin } from '@/lib/server/request-origin';
import { requireAdminPage } from '@/lib/server/session-user';
import { USER_SETTINGS_ERROR_CODES, UserSettingsError } from '@/lib/server/user-settings-service';
import type { SystemUserDetail } from '@/lib/types';

type SystemUserDetailRouteProps = {
  params: Promise<{ userId: string }>;
};

export default async function SystemUserDetailRoute({ params }: SystemUserDetailRouteProps) {
  const locale = await getLocale();
  await requireAdminPage(locale);
  const { userId } = await params;
  const t = await getTranslations('system.userDetail');
  const tSystem = await getTranslations('system');

  let detail: SystemUserDetail | null = null;
  try {
    detail = await getSystemUserDetail(userId);
  } catch (error) {
    if (!(error instanceof UserSettingsError) || error.code !== USER_SETTINGS_ERROR_CODES.userNotFound) {
      throw error;
    }
  }

  if (!detail) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
        <h2 className="text-2xl font-bold">{t('missingTitle')}</h2>
        <Button asChild variant="outline">
          <Link href="/system">
            <ArrowLeft />
            {tSystem('backToUsers')}
          </Link>
        </Button>
      </div>
    );
  }

  const requestHeaders = await headers();
  const requestOrigin = resolveRequestOrigin(requestHeaders, appConfig.appUrl);
  const mcpEndpointUrl = buildMcpEndpointUrl(requestOrigin);

  return <SystemUserDetailPage initialDetail={detail} mcpEndpointUrl={mcpEndpointUrl} />;
}
