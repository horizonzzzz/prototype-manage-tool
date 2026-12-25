'use client';

import { useMemo, useState } from 'react';
import { ExternalLink, MessageSquare, Monitor, Smartphone, Tablet, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSession } from 'next-auth/react';

import { PrototypeAnnotationStage } from '@/components/annotations/prototype-annotation-stage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { isAdminRole } from '@/lib/domain/roles';
import type { ProductVersionManifest, ShareViewerContext } from '@/lib/types';
import { cn } from '@/lib/utils';

type PreviewDevice = 'desktop' | 'tablet' | 'mobile';

type PreviewViewerDialogProps = {
  open: boolean;
  productName?: string;
  version?: ProductVersionManifest;
  targetUrl?: string;
  initialAnnotationId?: string | null;
  onOpenAnnotations?: () => void;
  onOpenChange: (open: boolean) => void;
  onOpenInNewWindow: () => void;
};

const deviceShellClasses: Record<PreviewDevice, string> = {
  desktop: 'w-full h-full rounded-none border-0',
  tablet: 'w-[768px] h-[1024px] overflow-hidden rounded-3xl border-8 border-foreground/85 shadow-2xl',
  mobile: 'w-[375px] h-[812px] overflow-hidden rounded-[3rem] border-[12px] border-foreground/85 shadow-2xl',
};

export function PreviewViewerDialog({
  open,
  productName,
  version,
  targetUrl,
  onOpenChange,
  onOpenInNewWindow,
  initialAnnotationId,
  onOpenAnnotations,
}: PreviewViewerDialogProps) {
  const t = useTranslations('preview.viewer');
  const [device, setDevice] = useState<PreviewDevice>('desktop');
  const { data: session } = useSession();
  const sessionUser = session?.user;
  const displayName = sessionUser ? sessionUser.name?.trim() || sessionUser.email || null : null;
  const viewer: ShareViewerContext['viewer'] = {
    isAuthenticated: Boolean(sessionUser?.id),
    isOwner: Boolean(sessionUser?.id),
    isAdmin: isAdminRole(sessionUser?.role),
    canManageShare: Boolean(sessionUser?.id),
    canCreateOwnerNote: Boolean(sessionUser?.id),
    displayName,
    avatar: sessionUser?.image ?? null,
  };

  const title = useMemo(() => {
    if (!productName) {
      return t('fallbackTitle');
    }

    return productName;
  }, [productName, t]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideClose
        className="top-0 left-0 h-screen w-screen max-h-none max-w-none translate-x-0 translate-y-0 gap-0 overflow-hidden rounded-none p-0 sm:max-w-none"
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <DialogDescription className="sr-only">
          {version ? t('descriptionWithVersion', { title, version: version.version }) : t('description')}
        </DialogDescription>
        <div className="flex h-full w-full flex-col overflow-hidden bg-muted/40">
          <div className="z-10 flex h-14 shrink-0 items-center justify-between border-b border-border bg-background px-4">
            <div className="flex min-w-0 items-center gap-3">
              <Button type="button" variant="ghost" size="icon-sm" onClick={() => onOpenChange(false)}>
                <X />
                <span className="sr-only">{t('close')}</span>
              </Button>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-foreground">{title}</div>
                <div className="truncate font-mono text-xs text-muted-foreground">
                  {version ? t('versionLabel', { version: version.version }) : t('noVersion')}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/60 p-0.5">
                <Button
                  type="button"
                  variant={device === 'desktop' ? 'secondary' : 'ghost'}
                  size="icon-sm"
                  onClick={() => setDevice('desktop')}
                >
                  <Monitor />
                  <span className="sr-only">{t('desktop')}</span>
                </Button>
                <Button
                  type="button"
                  variant={device === 'tablet' ? 'secondary' : 'ghost'}
                  size="icon-sm"
                  onClick={() => setDevice('tablet')}
                >
                  <Tablet />
                  <span className="sr-only">{t('tablet')}</span>
                </Button>
                <Button
                  type="button"
                  variant={device === 'mobile' ? 'secondary' : 'ghost'}
                  size="icon-sm"
                  onClick={() => setDevice('mobile')}
                >
                  <Smartphone />
                  <span className="sr-only">{t('mobile')}</span>
                </Button>
              </div>

              {onOpenAnnotations && version ? (
                <Button type="button" variant="outline" size="sm" onClick={onOpenAnnotations}>
                  <MessageSquare />
                  {t('manageAnnotations')}
                  {(version.annotationStats?.open ?? 0) > 0 ? (
                    <Badge variant="warning" className="ml-1 tabular-nums">
                      {version.annotationStats?.open}
                    </Badge>
                  ) : null}
                </Button>
              ) : null}

              <Button type="button" variant="outline" size="sm" onClick={onOpenInNewWindow} disabled={!targetUrl}>
                <ExternalLink />
                {t('openInNewWindow')}
              </Button>
            </div>
          </div>

          <div className="flex flex-1 items-center justify-center overflow-auto bg-muted/40 bg-[radial-gradient(var(--border)_1px,transparent_1px)] [background-size:16px_16px] p-4 md:p-8">
            {version?.shareToken && version?.assetUrl ? (
              <PrototypeAnnotationStage
                shareToken={version.shareToken}
                shareUrl={version.entryUrl}
                assetUrl={version.assetUrl}
                productName={title}
                version={version.version}
                allowComments
                viewer={viewer}
                device={device}
                onDeviceChange={(nextDevice) => setDevice(nextDevice)}
                hideDeviceSwitcher
                initialAnnotationId={initialAnnotationId ?? null}
                className="m-auto"
              />
            ) : targetUrl ? (
              <div className={cn('relative shrink-0 overflow-hidden', deviceShellClasses[device])}>
                <iframe
                  key={`${targetUrl}-${device}`}
                  src={targetUrl}
                  title={version ? `${title} ${version.version}` : title}
                  className="size-full bg-white"
                />
              </div>
            ) : (
              <div className="flex h-full items-center justify-center bg-card p-8 text-center text-sm text-muted-foreground">
                {t('missingEntry')}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
