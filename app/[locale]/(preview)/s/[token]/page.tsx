import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Link2Off } from 'lucide-react';

import { PrototypeAnnotationStage } from '@/components/annotations/prototype-annotation-stage';
import { getSessionUser } from '@/lib/server/session-user';
import { getShareViewerContext } from '@/lib/server/share-service';
import { buildPreviewAnnotationsHref } from '@/lib/ui/navigation';

export const dynamic = 'force-dynamic';

type SharePageProps = {
  params: Promise<{ locale: string; token: string }>;
  searchParams: Promise<{ annotationId?: string | string[] }>;
};

export async function generateMetadata({ params }: Pick<SharePageProps, 'params'>): Promise<Metadata> {
  const { token } = await params;
  const t = await getTranslations('sharePage');
  const user = await getSessionUser();
  const context = await getShareViewerContext(token, user);

  return {
    title: context
      ? t('metaTitle', { product: context.productName, version: context.version })
      : t('metaTitleFallback'),
    robots: { index: false, follow: false },
  };
}

export default async function SharePage({ params, searchParams }: SharePageProps) {
  const { locale, token } = await params;
  const query = await searchParams;
  const rawAnnotationId = query.annotationId;
  const annotationId = Array.isArray(rawAnnotationId) ? rawAnnotationId[0] : rawAnnotationId;
  const t = await getTranslations('sharePage');
  const user = await getSessionUser();
  const context = await getShareViewerContext(token, user);

  if (!context) {
    return (
      <main className="flex min-h-screen w-screen items-center justify-center bg-muted/40 p-6">
        <section className="flex w-full max-w-md flex-col items-center gap-3 rounded-xl border border-border bg-card p-6 text-center shadow-sm">
          <span className="flex size-10 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
            <Link2Off className="size-5" aria-hidden="true" />
          </span>
          <h1 className="text-base font-semibold text-foreground">{t('unavailableTitle')}</h1>
          <p className="text-sm leading-6 text-muted-foreground">{t('unavailableDescription')}</p>
        </section>
      </main>
    );
  }

  return (
    <main className="h-screen w-screen overflow-hidden bg-muted/40">
      <div className="flex size-full overflow-auto bg-muted/40">
        <PrototypeAnnotationStage
          shareToken={context.token}
          shareUrl={context.shareUrl}
          assetUrl={context.assetUrl}
          productName={context.productName}
          version={context.version}
          allowComments={context.allowComments}
          viewer={context.viewer}
          initialAnnotationId={annotationId ?? null}
          managementHref={
            context.viewer.isOwner && context.viewer.canManageShare && context.productKey
              ? `/${locale}${buildPreviewAnnotationsHref(context.productKey, context.version)}`
              : undefined
          }
          className="m-auto"
        />
      </div>
    </main>
  );
}
