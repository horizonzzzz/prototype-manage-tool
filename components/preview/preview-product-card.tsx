'use client';

import { Copy, ExternalLink, MessageSquareText, MonitorPlay } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { ManifestProduct, ProductVersionManifest } from '@/lib/types';

type PreviewProductCardProps = {
  product: ManifestProduct;
  selectedVersion: ProductVersionManifest | undefined;
  onCopyLink: () => void;
  onOpenInNewWindow: () => void;
  onOpenViewer: () => void;
  onVersionChange: (value: string) => void;
  onOpenAnnotations?: () => void;
};

export function PreviewProductCard({
  product,
  selectedVersion,
  onCopyLink,
  onOpenInNewWindow,
  onOpenViewer,
  onVersionChange,
  onOpenAnnotations,
}: PreviewProductCardProps) {
  const t = useTranslations('preview.card');
  const summary = product.description || t('noDescription');

  return (
    <Card className="flex h-full flex-col overflow-hidden transition-colors hover:border-foreground/25">
      <CardHeader className="bg-muted/35 pb-4">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <CardTitle className="truncate text-lg" title={product.name}>
              {product.name}
            </CardTitle>
            <CardDescription className="mt-1 truncate font-mono text-xs">{product.key}</CardDescription>
          </div>
          {product.versions.length ? (
            <Select value={selectedVersion?.version} onValueChange={onVersionChange}>
              <SelectTrigger size="sm" className="min-w-0 max-w-[128px] shrink-0 bg-background text-xs">
                <SelectValue className="block truncate text-left" placeholder={t('selectVersion')} />
              </SelectTrigger>
              <SelectContent>
                {product.versions.map((version) => (
                  <SelectItem key={version.version} value={version.version}>
                    {version.version}
                    {version.isDefault ? t('defaultSuffix') : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Badge variant="outline">{t('noVersions')}</Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="flex-1 pt-4">
        <p className="line-clamp-2 text-sm text-muted-foreground">{summary}</p>
        <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
          <span>{t('publishedCount', { count: product.versions.length })}</span>
          {selectedVersion ? (
            <>
              <span className="size-1 rounded-full bg-border" />
              <span className="font-mono">{t('currentVersion', { version: selectedVersion.version })}</span>
            </>
          ) : null}
        </div>
        {selectedVersion ? (
          selectedVersion.annotationStats && selectedVersion.annotationStats.total > 0 ? (
            <div className="mt-3">
              <Badge
                variant={selectedVersion.annotationStats.open > 0 ? 'warning' : 'secondary'}
                className="tabular-nums"
              >
                {t('annotationSummary', {
                  open: selectedVersion.annotationStats.open,
                  total: selectedVersion.annotationStats.total,
                })}
              </Badge>
            </div>
          ) : (
            <p className="mt-3 text-xs text-muted-foreground">{t('noAnnotations')}</p>
          )
        ) : null}
      </CardContent>

      <CardFooter className="gap-2 border-t border-border bg-muted/35 p-4">
        <Button type="button" className="flex-1" disabled={!selectedVersion} onClick={onOpenViewer}>
          <MonitorPlay className="mr-2 h-4 w-4" />
          {t('preview')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          disabled={!selectedVersion}
          onClick={onCopyLink}
          title={t('copyLink')}
          aria-label={t('copyLink')}
        >
          <Copy className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          disabled={!selectedVersion}
          onClick={onOpenInNewWindow}
          title={t('openInNewWindow')}
          aria-label={t('openInNewWindow')}
        >
          <ExternalLink className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="relative"
          disabled={!selectedVersion}
          onClick={onOpenAnnotations}
          title={t('manageAnnotations')}
          aria-label={t('manageAnnotations')}
        >
          <MessageSquareText className="h-4 w-4" />
          {(selectedVersion?.annotationStats?.open ?? 0) > 0 ? (
            <Badge
              variant="warning"
              className="absolute -right-1 -top-1 h-4 min-w-4 px-1 text-xs tabular-nums"
            >
              {selectedVersion?.annotationStats?.open}
            </Badge>
          ) : null}
        </Button>
      </CardFooter>
    </Card>
  );
}
