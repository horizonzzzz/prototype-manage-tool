'use client';

import { MonitorPlay } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';

type PreviewEmptyStateProps = {
  onGoToAdmin: () => void;
};

export function PreviewEmptyState({ onGoToAdmin }: PreviewEmptyStateProps) {
  const t = useTranslations('preview.empty');

  return (
    <div className="flex min-h-[400px] flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/30 px-6 text-center">
      <MonitorPlay className="mb-4 size-12 text-muted-foreground/50" />
      <h2 className="text-lg font-medium text-foreground">{t('title')}</h2>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{t('description')}</p>
      <Button type="button" variant="outline" className="mt-5" onClick={onGoToAdmin}>
        {t('action')}
      </Button>
    </div>
  );
}
