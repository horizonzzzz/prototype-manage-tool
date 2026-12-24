import { ChevronLeft, ChevronRight } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type DataTablePaginationProps = {
  page: number;
  totalPages: number;
  totalLabel: string;
  previousLabel: string;
  nextLabel: string;
  disabled?: boolean;
  onPrevious: () => void;
  onNext: () => void;
  className?: string;
};

/**
 * 统一表格底部分页条：左侧显示总数，右侧显示上一页 / 当前页 / 下一页。
 */
export function DataTablePagination({
  page,
  totalPages,
  totalLabel,
  previousLabel,
  nextLabel,
  disabled = false,
  onPrevious,
  onNext,
  className,
}: DataTablePaginationProps) {
  const safeTotalPages = Math.max(1, totalPages);
  const isPrevDisabled = disabled || page <= 1;
  const isNextDisabled = disabled || page >= safeTotalPages;

  return (
    <div className={cn('flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between', className)}>
      <div className="text-sm text-muted-foreground tabular-nums">{totalLabel}</div>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={isPrevDisabled} onClick={onPrevious}>
          <ChevronLeft />
          {previousLabel}
        </Button>
        <div className="min-w-14 text-center text-sm font-medium text-foreground tabular-nums">
          {page} / {safeTotalPages}
        </div>
        <Button type="button" variant="outline" size="sm" disabled={isNextDisabled} onClick={onNext}>
          {nextLabel}
          <ChevronRight />
        </Button>
      </div>
    </div>
  );
}
