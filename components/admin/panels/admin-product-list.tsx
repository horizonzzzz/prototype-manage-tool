import { Eye, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';

import {
  DataTableCard,
  DataTableFrame,
  DataTablePagination,
  DataTableStatusRow,
  FilterToolbar,
  PageHeader,
  PageShell,
  SearchInput,
} from '@/components/patterns';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { ProductListItem } from '@/lib/types';
import { formatDateTime } from '@/lib/ui/format';

interface AdminProductListProps {
  products: ProductListItem[];
  loading: boolean;
  page: number;
  totalPages: number;
  totalCount: number;
  search: string;
  embedded?: boolean;
  onSearchChange: (value: string) => void;
  onPageChange: (page: number) => void;
  onCreateProduct?: () => void;
  onOpenDetail: (productKey: string) => void;
  onDeleteProduct: (product: ProductListItem) => void;
}

export function AdminProductList({
  products,
  loading,
  page,
  totalPages,
  totalCount,
  search,
  embedded = false,
  onSearchChange,
  onPageChange,
  onCreateProduct,
  onOpenDetail,
  onDeleteProduct,
}: AdminProductListProps) {
  const t = useTranslations('admin.productList');
  const hasSearch = Boolean(search.trim());
  const createButton = onCreateProduct ? (
    <Button type="button" onClick={onCreateProduct}>
      <Plus />
      {t('create')}
    </Button>
  ) : null;

  const tableCard = (
    <DataTableCard
      title={embedded ? t('title') : t('tableTitle')}
      description={embedded ? t('description') : t('tableDescription')}
      action={embedded ? createButton : undefined}
      toolbar={
        <FilterToolbar>
          <SearchInput
            placeholder={t('searchPlaceholder')}
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </FilterToolbar>
      }
      footer={
        totalCount > 0 ? (
          <DataTablePagination
            page={page}
            totalPages={totalPages}
            totalLabel={t('total', { count: totalCount })}
            previousLabel={t('previous')}
            nextLabel={t('next')}
            onPrevious={() => onPageChange(page - 1)}
            onNext={() => onPageChange(page + 1)}
          />
        ) : null
      }
    >
      <DataTableFrame>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('columns.name')}</TableHead>
              <TableHead>{t('columns.key')}</TableHead>
              <TableHead>{t('columns.description')}</TableHead>
              <TableHead>{t('columns.publishedCount')}</TableHead>
              <TableHead>{t('columns.createdAt')}</TableHead>
              <TableHead className="text-right">{t('columns.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? <DataTableStatusRow colSpan={6} message={t('loading')} /> : null}
            {!loading && !products.length ? (
              <DataTableStatusRow colSpan={6} message={hasSearch ? t('emptySearch') : t('empty')} />
            ) : null}
            {!loading
              ? products.map((product) => (
                  <TableRow key={product.id}>
                    <TableCell className="font-medium text-foreground">{product.name}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="font-mono font-normal">
                        {product.key}
                      </Badge>
                    </TableCell>
                    <TableCell className="max-w-xs truncate text-muted-foreground">
                      {product.description || t('noDescription')}
                    </TableCell>
                    <TableCell className="tabular-nums">{product.publishedCount}</TableCell>
                    <TableCell className="text-muted-foreground tabular-nums">{formatDateTime(product.createdAt)}</TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Button type="button" variant="secondary" size="sm" onClick={() => onOpenDetail(product.key)}>
                          <Eye />
                          {t('detail')}
                        </Button>
                        <Button type="button" variant="destructive" size="sm" onClick={() => onDeleteProduct(product)}>
                          <Trash2 />
                          {t('delete')}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              : null}
          </TableBody>
        </Table>
      </DataTableFrame>
    </DataTableCard>
  );

  if (embedded) {
    return tableCard;
  }

  return (
    <PageShell>
      <PageHeader title={t('title')} description={t('description')} actions={createButton} />
      {tableCard}
    </PageShell>
  );
}
