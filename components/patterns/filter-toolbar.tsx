import type { ComponentProps, ReactNode } from 'react';
import { Search } from 'lucide-react';

import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type FilterToolbarProps = {
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
};

/**
 * 统一列表筛选栏：左侧放搜索与筛选控件，右侧放查询/重置等辅助操作。
 */
export function FilterToolbar({ children, actions, className }: FilterToolbarProps) {
  return (
    <div className={cn('flex flex-col gap-3 md:flex-row md:items-center md:justify-between', className)}>
      <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">{children}</div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}

type SearchInputProps = Omit<ComponentProps<typeof Input>, 'type'> & {
  containerClassName?: string;
};

/**
 * 统一带左侧放大镜图标的搜索输入框。
 */
export function SearchInput({ containerClassName, className, ...props }: SearchInputProps) {
  return (
    <div className={cn('relative w-full sm:max-w-xs', containerClassName)}>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" className={cn('pl-8', className)} {...props} />
    </div>
  );
}
