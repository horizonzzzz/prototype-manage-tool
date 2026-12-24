'use client';

import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Link2,
  Loader2,
  MessageSquare,
  Monitor,
  MousePointer2,
  RefreshCw,
  Smartphone,
  Tablet,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { AnnotationDeviceMode } from '@/lib/domain/annotation';
import { copyText } from '@/lib/ui/preview-link';
import { cn } from '@/lib/utils';

type AnnotationToolbarProps = {
  inspectorActive: boolean;
  onToggleInspector: () => void;
  showPins: boolean;
  onTogglePins: () => void;
  openCount: number;
  onOpenDrawer: () => void;
  device?: AnnotationDeviceMode;
  onDeviceChange?: (device: AnnotationDeviceMode) => void;
  onRefresh: () => void | Promise<void>;
  refreshing?: boolean;
  shareUrl: string;
  canCreateOwnerNote: boolean;
  allowComments: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
};

const DEVICE_OPTIONS: { value: AnnotationDeviceMode; icon: typeof Monitor; labelKey: 'desktop' | 'tablet' | 'mobile' }[] = [
  { value: 'desktop', icon: Monitor, labelKey: 'desktop' },
  { value: 'tablet', icon: Tablet, labelKey: 'tablet' },
  { value: 'mobile', icon: Smartphone, labelKey: 'mobile' },
];

export function AnnotationToolbar({
  inspectorActive,
  onToggleInspector,
  showPins,
  onTogglePins,
  openCount,
  onOpenDrawer,
  device,
  onDeviceChange,
  onRefresh,
  refreshing = false,
  shareUrl,
  canCreateOwnerNote,
  allowComments,
  collapsed,
  onToggleCollapsed,
}: AnnotationToolbarProps) {
  const t = useTranslations('annotations');
  const locale = useLocale();

  const handleCopyShareLink = async () => {
    try {
      const url = new URL(shareUrl, window.location.origin);
      if (locale !== 'zh') {
        url.pathname = url.pathname.replace(/^\/(?!en\/|zh\/)/, `/${locale}/`);
      }
      const copied = await copyText(url.toString());
      if (copied) {
        toast.success(t('toolbar.shareCopied'));
      } else {
        toast.error(t('toolbar.copyFailed'));
      }
    } catch {
      toast.error(t('toolbar.copyFailed'));
    }
  };

  if (collapsed) {
    return (
      <div className="pointer-events-auto absolute bottom-4 left-1/2 z-20 -translate-x-1/2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="rounded-xl bg-background/95 shadow-lg backdrop-blur"
          aria-label={t('toolbar.expand')}
          title={t('toolbar.expand')}
          onClick={onToggleCollapsed}
        >
          <MessageSquare className="size-3.5" />
          <span className="font-mono text-xs tabular-nums">{openCount}</span>
          <ChevronUp className="size-3.5" />
        </Button>
      </div>
    );
  }

  return (
    <div className="pointer-events-auto absolute bottom-4 left-1/2 z-20 flex max-w-[calc(100%-16px)] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-xl border border-border bg-background/95 px-1.5 py-1.5 text-foreground shadow-lg backdrop-blur">
      <Button
        type="button"
        size="sm"
        variant={inspectorActive ? 'default' : 'ghost'}
        className={cn('gap-1.5', inspectorActive && 'ring-2 ring-primary/30')}
        aria-pressed={inspectorActive}
        title={inspectorActive ? t('toolbar.inspectActive') : t('toolbar.inspect')}
        onClick={onToggleInspector}
      >
        <MousePointer2 className="size-3.5" />
        <span>{inspectorActive ? t('toolbar.inspectActive') : t('toolbar.inspect')}</span>
        <kbd className="hidden rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline">
          {t('toolbar.shortcut')}
        </kbd>
      </Button>

      <span className="mx-0.5 h-5 w-px bg-border" aria-hidden="true" />

      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label={showPins ? t('toolbar.hidePins') : t('toolbar.showPins')}
        title={showPins ? t('toolbar.hidePins') : t('toolbar.showPins')}
        onClick={onTogglePins}
      >
        {showPins ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
      </Button>

      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="gap-1.5"
        aria-label={t('toolbar.drawer')}
        title={t('toolbar.drawer')}
        onClick={onOpenDrawer}
      >
        <MessageSquare className="size-3.5" />
        <span className="font-mono text-xs tabular-nums">{openCount}</span>
      </Button>

      {device && onDeviceChange ? (
        <>
          <span className="mx-0.5 h-5 w-px bg-border" aria-hidden="true" />
          <div className="flex items-center gap-0.5">
            {DEVICE_OPTIONS.map((option) => {
              const Icon = option.icon;
              const active = device === option.value;
              return (
                <Button
                  key={option.value}
                  type="button"
                  size="icon-sm"
                  variant={active ? 'secondary' : 'ghost'}
                  aria-label={t(`toolbar.${option.labelKey}`)}
                  title={t(`toolbar.${option.labelKey}`)}
                  aria-pressed={active}
                  onClick={() => onDeviceChange(option.value)}
                >
                  <Icon className="size-3.5" />
                </Button>
              );
            })}
          </div>
        </>
      ) : null}

      <span className="mx-0.5 h-5 w-px bg-border" aria-hidden="true" />

      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label={t('toolbar.refresh')}
        title={t('toolbar.refresh')}
        disabled={refreshing}
        onClick={() => void onRefresh()}
      >
        {refreshing ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
      </Button>

      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label={t('toolbar.copyShare')}
        title={t('toolbar.copyShare')}
        onClick={() => void handleCopyShareLink()}
      >
        <Link2 className="size-3.5" />
      </Button>

      {canCreateOwnerNote ? <Badge variant="warning">{t('toolbar.owner')}</Badge> : null}
      {!allowComments ? <Badge variant="secondary">{t('toolbar.readOnly')}</Badge> : null}

      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label={t('toolbar.collapse')}
        title={t('toolbar.collapse')}
        onClick={onToggleCollapsed}
      >
        <ChevronDown className="size-3.5" />
      </Button>
    </div>
  );
}
