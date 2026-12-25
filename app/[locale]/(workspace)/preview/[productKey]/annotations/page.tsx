import type { Metadata } from 'next';
import React from 'react';
import { getLocale, getTranslations } from 'next-intl/server';

import { AnnotationManagementPage } from '@/components/annotations/annotation-management-page';
import { Button } from '@/components/ui/button';
import { Link, redirect } from '@/i18n/navigation';
import { isSafeRouteSegment } from '@/lib/domain/route-segment';
import { prisma } from '@/lib/prisma';
import { requirePageUser } from '@/lib/server/session-user';
import { parseAnnotationManagementQuery } from '@/lib/ui/annotation-management-client';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('preview.card');
  return { title: t('manageAnnotations') };
}

type AnnotationManagementRouteProps = {
  params: Promise<{ productKey: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ProductAnnotationsRoutePage({
  params,
  searchParams,
}: AnnotationManagementRouteProps) {
  const locale = await getLocale();
  const user = await requirePageUser(locale);
  const t = await getTranslations('preview.missingProduct');
  const { productKey } = await params;

  if (!isSafeRouteSegment(productKey)) {
    redirect({ href: '/preview', locale });
  }

  const product = await prisma.product.findUnique({
    where: {
      ownerId_key: {
        ownerId: user.id,
        key: productKey,
      },
    },
    select: {
      id: true,
      key: true,
      name: true,
      description: true,
    },
  });

  if (!product) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center bg-background text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t('title')}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t('description', { productKey })}</p>
        <Button asChild className="mt-6">
          <Link href="/preview">{t('back')}</Link>
        </Button>
      </div>
    );
  }

  const resolvedSearchParams = searchParams ? await searchParams : {};
  const initialQuery = parseAnnotationManagementQuery(resolvedSearchParams);

  return (
    <AnnotationManagementPage
      productKey={product.key}
      initialProductName={product.name}
      initialQuery={initialQuery}
    />
  );
}
