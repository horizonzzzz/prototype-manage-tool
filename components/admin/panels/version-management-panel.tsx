'use client';

import { Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { VersionListContent } from '@/components/admin/panels/version-list-content';
import { DataTableCard, DataTablePagination } from '@/components/patterns';
import { Button } from '@/components/ui/button';
import type { ProductVersionItem } from '@/lib/types';

type VersionManagementPanelProps = {
  currentPage: number;
  loading: boolean;
  showLoadingState: boolean;
  totalPages: number;
  totalVersions: number;
  versions: ProductVersionItem[];
  onDelete: (item: ProductVersionItem) => void;
  onDownload: (item: ProductVersionItem) => void;
  onHistory: (item: ProductVersionItem) => void;
  onNextPage: () => void;
  onOffline: (item: ProductVersionItem) => void;
  onPreviousPage: () => void;
  onSetDefault: (item: ProductVersionItem) => void;
  onUploadVersion: () => void;
};

export function VersionManagementPanel({
  currentPage,
  loading,
  showLoadingState,
  totalPages,
  totalVersions,
  versions,
  onDelete,
  onDownload,
  onHistory,
  onNextPage,
  onOffline,
  onPreviousPage,
  onSetDefault,
  onUploadVersion,
}: VersionManagementPanelProps) {
  const t = useTranslations('admin.versionManagement');

  return (
    <DataTableCard
      title={t('title')}
      description={t('description')}
      action={
        <Button type="button" onClick={onUploadVersion}>
          <Upload />
          {t('upload')}
        </Button>
      }
      footer={
        totalVersions ? (
          <DataTablePagination
            page={currentPage}
            totalPages={totalPages}
            totalLabel={t('total', { count: totalVersions })}
            previousLabel={t('previous')}
            nextLabel={t('next')}
            disabled={loading}
            onPrevious={onPreviousPage}
            onNext={onNextPage}
          />
        ) : null
      }
    >
      {showLoadingState ? (
        <div className="flex min-h-56 items-center justify-center rounded-lg border border-border bg-muted/40 px-4 text-sm text-muted-foreground">
          {t('loading')}
        </div>
      ) : (
        <VersionListContent
          versions={versions}
          onHistory={onHistory}
          onDownload={onDownload}
          onSetDefault={onSetDefault}
          onOffline={onOffline}
          onDelete={onDelete}
        />
      )}
    </DataTableCard>
  );
}
