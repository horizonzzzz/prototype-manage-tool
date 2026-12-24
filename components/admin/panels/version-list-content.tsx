'use client';

import React from 'react';
import { CheckCircle2, CircleDashed, Download, MoreHorizontal, Power, PowerOff, Star, TerminalSquare, Trash2, XCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { DataTableFrame, DataTableStatusRow } from '@/components/patterns/data-table-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { ProductVersionItem } from '@/lib/types';
import { formatDateTime } from '@/lib/ui/format';
import { getVersionStatusMessageKey, isVersionActionEnabled } from '@/lib/ui/product-detail-view';

function VersionStatusBadge({ status }: { status: string }) {
  const t = useTranslations('admin.versionStatus');
  const label = t(getVersionStatusMessageKey(status));

  if (status === 'published') {
    return (
      <Badge variant="success">
        <CheckCircle2 />
        {label}
      </Badge>
    );
  }

  if (status === 'failed') {
    return (
      <Badge variant="destructive">
        <XCircle />
        {label}
      </Badge>
    );
  }

  if (status === 'offline') {
    return (
      <Badge variant="secondary">
        <PowerOff />
        {label}
      </Badge>
    );
  }

  return (
    <Badge variant="info">
      <CircleDashed className="animate-spin" />
      {label}
    </Badge>
  );
}

type VersionListContentProps = {
  versions: ProductVersionItem[];
  onHistory: (item: ProductVersionItem) => void;
  onDownload: (item: ProductVersionItem) => void;
  onSetDefault: (item: ProductVersionItem) => void;
  onOffline: (item: ProductVersionItem) => void;
  onDelete: (item: ProductVersionItem) => void;
};

export function VersionListContent({
  versions,
  onHistory,
  onDownload,
  onSetDefault,
  onOffline,
  onDelete,
}: VersionListContentProps) {
  const t = useTranslations('admin.versionList');

  return (
    <DataTableFrame scrollable={false}>
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead className="w-[18%]">{t('columns.version')}</TableHead>
            <TableHead className="w-[16%]">{t('columns.status')}</TableHead>
            <TableHead>{t('columns.description')}</TableHead>
            <TableHead className="w-[18%]">{t('columns.createdAt')}</TableHead>
            <TableHead className="w-[12%] text-right">{t('columns.actions')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {versions.length ? (
            versions.map((item) => (
              <TableRow key={item.id}>
                <TableCell className="py-3.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-foreground">{item.version}</span>
                    {item.isDefault ? <Badge variant="info">{t('default')}</Badge> : null}
                  </div>
                </TableCell>
                <TableCell className="py-3.5">
                  <VersionStatusBadge status={item.status} />
                </TableCell>
                <TableCell className="truncate py-3.5 text-muted-foreground">
                  {item.remark || item.title || t('notAvailable')}
                </TableCell>
                <TableCell className="py-3.5 text-muted-foreground tabular-nums">{formatDateTime(item.createdAt)}</TableCell>
                <TableCell className="py-3.5 text-right">
                  <div className="inline-flex items-center gap-1">
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => onHistory(item)}
                      title={t('history')}
                      aria-label={t('history')}
                    >
                      <TerminalSquare />
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={t('moreActions', { version: item.version })}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem disabled={!item.downloadable} onSelect={() => onDownload(item)}>
                          <Download className="mr-2 size-4" />
                          {t('download')}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={!isVersionActionEnabled('setDefault', item)}
                          onSelect={() => onSetDefault(item)}
                        >
                          <Star className="mr-2 size-4" />
                          {t('setDefault')}
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={!isVersionActionEnabled('offline', item)} onSelect={() => onOffline(item)}>
                          <Power className="mr-2 size-4" />
                          {t('offline')}
                        </DropdownMenuItem>
                        <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => onDelete(item)}>
                          <Trash2 className="mr-2 size-4" />
                          {t('delete')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </TableCell>
              </TableRow>
            ))
          ) : (
            <DataTableStatusRow colSpan={5} message={t('empty')} />
          )}
        </TableBody>
      </Table>
    </DataTableFrame>
  );
}
