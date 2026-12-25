'use client';

import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { FilterToolbar, PageHeader, PageShell, SearchInput } from '@/components/patterns';
import { PreviewEmptyState } from '@/components/preview/preview-empty-state';
import { PreviewProductCard } from '@/components/preview/preview-product-card';
import { PreviewViewerDialog } from '@/components/preview/preview-viewer-dialog';
import { useRouter } from '@/i18n/navigation';
import type { ManifestProduct, ProductVersionManifest } from '@/lib/types';
import { copyText, resolvePreviewEntryUrl } from '@/lib/ui/preview-link';
import {
  createPreviewVersionSelections,
  filterPreviewProducts,
  findPreviewVersion,
  syncPreviewVersionSelections,
} from '@/lib/ui/preview-product-list-view';
import { buildPreviewAnnotationsHref } from '@/lib/ui/navigation';
import { buildPreviewStateHref, resolvePreviewViewerState } from '@/lib/ui/preview-viewer-state';

type PreviewProductListProps = {
  products: ManifestProduct[];
  selectedProductKey?: string;
  selectedVersion?: string;
  selectedAnnotationId?: string;
};

export function PreviewProductList({
  products,
  selectedProductKey,
  selectedVersion,
  selectedAnnotationId,
}: PreviewProductListProps) {
  const t = useTranslations('preview.list');
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [versionSelections, setVersionSelections] = useState<Record<string, string | undefined>>(() =>
    createPreviewVersionSelections(products, selectedProductKey, selectedVersion),
  );
  const deferredSearch = useDeferredValue(search);

  const filteredProducts = useMemo(() => filterPreviewProducts(products, deferredSearch), [deferredSearch, products]);
  const viewerState = useMemo(
    () => resolvePreviewViewerState(products, selectedProductKey, selectedVersion),
    [products, selectedProductKey, selectedVersion],
  );
  const viewerProduct = viewerState.productKey ? products.find((item) => item.key === viewerState.productKey) : undefined;
  const viewerVersion = viewerProduct ? findPreviewVersion(viewerProduct, viewerState.version) : undefined;

  useEffect(() => {
    setVersionSelections((current) => syncPreviewVersionSelections(current, products, selectedProductKey, selectedVersion));
  }, [products, selectedProductKey, selectedVersion]);

  const resolveTarget = (version: ProductVersionManifest | undefined) =>
    version?.entryUrl && typeof window !== 'undefined'
      ? resolvePreviewEntryUrl(version.entryUrl, window.location.origin)
      : undefined;

  const openViewer = (productKey: string, version: ProductVersionManifest | undefined) => {
    if (!version) return;
    router.push(buildPreviewStateHref(productKey, version.version), { scroll: false });
  };

  const openAnnotations = (productKey: string, version: ProductVersionManifest | undefined) => {
    router.push(buildPreviewAnnotationsHref(productKey, version?.version));
  };

  const openPreviewInNewWindow = (version: ProductVersionManifest | undefined) => {
    const target = resolveTarget(version);
    if (!target) return;
    window.open(target, '_blank', 'noopener,noreferrer');
  };

  const copyPreviewLink = async (version: ProductVersionManifest | undefined) => {
    const target = resolveTarget(version);
    if (!target) return;
    const copied = await copyText(target);
    copied ? toast.success(t('copied')) : toast.error(t('copyFailed'));
  };

  return (
    <>
      <PageShell>
        <PageHeader title={t('title')} description={t('description')} />

        <FilterToolbar>
          <SearchInput
            placeholder={t('searchPlaceholder')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </FilterToolbar>

        {filteredProducts.length ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filteredProducts.map((product) => {
              const selectedRowVersion = findPreviewVersion(product, versionSelections[product.key]);

              return (
                <PreviewProductCard
                  key={product.key}
                  product={product}
                  selectedVersion={selectedRowVersion}
                  onVersionChange={(value) => setVersionSelections((current) => ({ ...current, [product.key]: value }))}
                  onOpenViewer={() => openViewer(product.key, selectedRowVersion)}
                  onCopyLink={() => void copyPreviewLink(selectedRowVersion)}
                  onOpenInNewWindow={() => openPreviewInNewWindow(selectedRowVersion)}
                  onOpenAnnotations={() => openAnnotations(product.key, selectedRowVersion)}
                />
              );
            })}
          </div>
        ) : (
          <PreviewEmptyState onGoToAdmin={() => router.push('/admin')} />
        )}
      </PageShell>

      <PreviewViewerDialog
        open={viewerState.isOpen}
        productName={viewerProduct?.name}
        version={viewerVersion}
        targetUrl={resolveTarget(viewerVersion)}
        initialAnnotationId={selectedAnnotationId ?? null}
        onOpenAnnotations={viewerProduct ? () => openAnnotations(viewerProduct.key, viewerVersion) : undefined}
        onOpenChange={(open) => {
          if (!open) {
            router.push(buildPreviewStateHref(), { scroll: false });
          }
        }}
        onOpenInNewWindow={() => openPreviewInNewWindow(viewerVersion)}
      />
    </>
  );
}
