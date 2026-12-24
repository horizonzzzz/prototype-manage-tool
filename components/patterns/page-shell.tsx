import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';

type PageShellProps = {
  children: ReactNode;
  className?: string;
};

/**
 * 工作区页面外层容器，统一所有页面的纵向间距节奏。
 */
export function PageShell({ children, className }: PageShellProps) {
  return <div className={cn('space-y-6', className)}>{children}</div>;
}

type PageHeaderProps = {
  title: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  leading?: ReactNode;
  actions?: ReactNode;
  backHref?: string;
  onBack?: () => void;
  backLabel?: string;
  className?: string;
};

/**
 * 统一页面标题区：返回按钮固定在标题左侧，主操作按钮固定在右侧。
 */
export function PageHeader({
  title,
  description,
  meta,
  leading,
  actions,
  backHref,
  onBack,
  backLabel = 'Back',
  className,
}: PageHeaderProps) {
  const backButton = backHref ? (
    <Button asChild variant="ghost" size="icon-sm" className="mt-0.5 shrink-0">
      <Link href={backHref} aria-label={backLabel} title={backLabel}>
        <ArrowLeft />
      </Link>
    </Button>
  ) : onBack ? (
    <Button type="button" variant="ghost" size="icon-sm" className="mt-0.5 shrink-0" onClick={onBack} aria-label={backLabel} title={backLabel}>
      <ArrowLeft />
    </Button>
  ) : null;

  return (
    <div className={cn('flex flex-col gap-4 md:flex-row md:items-start md:justify-between', className)}>
      <div className="flex min-w-0 items-start gap-3">
        {backButton}
        {leading ? <div className="shrink-0">{leading}</div> : null}
        <div className="min-w-0 space-y-1">
          <h1 className="truncate text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
          {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
          {meta ? <div className="pt-1">{meta}</div> : null}
        </div>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
