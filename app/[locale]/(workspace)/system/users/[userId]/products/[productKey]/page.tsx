import { getLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { AdminDashboard } from '@/components/admin-dashboard';
import { prisma } from '@/lib/prisma';
import { requireAdminPage } from '@/lib/server/session-user';

type SystemUserProductRouteProps = {
  params: Promise<{ userId: string; productKey: string }>;
};

export default async function SystemUserProductRoute({ params }: SystemUserProductRouteProps) {
  const locale = await getLocale();
  await requireAdminPage(locale);
  const { userId, productKey } = await params;

  const targetUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });

  if (!targetUser) {
    notFound();
  }

  return (
    <AdminDashboard
      productKey={productKey}
      scopeUserId={userId}
      backHref={`/system/users/${encodeURIComponent(userId)}`}
    />
  );
}
