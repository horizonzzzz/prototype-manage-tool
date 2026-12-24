import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { TableCell, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

type DataTableCardProps = {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  toolbar?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
};

/**
 * 统一数据表格卡片容器：采用细边框区分层级，避免各页面自行拼凑圆角和阴影。
 */
export function DataTableCard({ title, description, action, toolbar, footer, children, className }: DataTableCardProps) {
  const hasHeader = Boolean(title || description || action);

  return (
    <section className={cn('rounded-xl border border-border bg-card text-card-foreground', className)}>
      {hasHeader ? (
        <div className="flex flex-col gap-3 border-b border-border px-5 py-4 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 space-y-1">
            {title ? <h2 className="text-base font-semibold leading-none tracking-tight">{title}</h2> : null}
            {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
          </div>
          {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
        </div>
      ) : null}

      <div className="space-y-4 p-5">
        {toolbar}
        {children}
        {footer}
      </div>
    </section>
  );
}

type DataTableFrameProps = {
  children: ReactNode;
  scrollable?: boolean;
  className?: string;
};

/**
 * 表格内层边框包装，统一圆角与滚动行为。
 */
export function DataTableFrame({ children, scrollable = true, className }: DataTableFrameProps) {
  return <div className={cn(scrollable ? 'overflow-x-auto' : 'overflow-hidden', 'rounded-lg border border-border', className)}>{children}</div>;
}

type DataTableStatusRowProps = {
  colSpan: number;
  message: ReactNode;
  className?: string;
};

/**
 * 表格加载中 / 空数据统一占位行。
 */
export function DataTableStatusRow({ colSpan, message, className }: DataTableStatusRowProps) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={colSpan} className={cn('h-24 text-center text-sm text-muted-foreground', className)}>
        {message}
      </TableCell>
    </TableRow>
  );
}

type DataTableErrorStateProps = {
  message: ReactNode;
  retryLabel: string;
  onRetry: () => void;
};

/**
 * 表格加载失败时的统一重试占位块。
 */
export function DataTableErrorState({ message, retryLabel, onRetry }: DataTableErrorStateProps) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border bg-muted/30 px-6 py-10 text-center">
      <p className="text-sm text-muted-foreground">{message}</p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        {retryLabel}
      </Button>
    </div>
  );
}
