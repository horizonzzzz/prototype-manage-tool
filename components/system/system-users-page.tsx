'use client';

import { useDeferredValue, useEffect, useRef, useState } from 'react';
import dayjs from 'dayjs';
import { ScrollText } from 'lucide-react';
import { useTranslations } from 'next-intl';

import {
  DataTableCard,
  DataTableErrorState,
  DataTableFrame,
  DataTablePagination,
  DataTableStatusRow,
  FilterToolbar,
  PageHeader,
  PageShell,
  SearchInput,
} from '@/components/patterns';
import { SystemRoleBadge, SystemUserAvatar } from '@/components/system/system-user-avatar';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Link } from '@/i18n/navigation';
import type { SystemUserListResponse } from '@/lib/types';
import { fetchJson } from '@/lib/ui/api-client';

const PAGE_SIZE = 10;

interface SystemUsersPageProps {
  initialData: SystemUserListResponse;
}

export function SystemUsersPage({ initialData }: SystemUsersPageProps) {
  const t = useTranslations('system.usersPage');
  const [data, setData] = useState(initialData);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const deferredSearch = useDeferredValue(search);
  const isFirstEffectRef = useRef(true);

  useEffect(() => {
    // 服务端首屏数据已覆盖第 1 页且无搜索词的场景。
    if (isFirstEffectRef.current) {
      isFirstEffectRef.current = false;
      return;
    }

    let cancelled = false;

    async function loadUsers() {
      try {
        setLoading(true);
        setLoadError(false);
        const params = new URLSearchParams({
          search: deferredSearch.trim(),
          page: String(page),
          pageSize: String(PAGE_SIZE),
        });
        const result = await fetchJson<SystemUserListResponse>(`/api/system/users?${params.toString()}`);
        if (!cancelled) {
          setData(result);
        }
      } catch {
        if (!cancelled) {
          setLoadError(true);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadUsers();

    return () => {
      cancelled = true;
    };
  }, [deferredSearch, page, reloadToken]);

  const isFiltering = search !== deferredSearch;
  const isLoading = loading || isFiltering;
  const hasSearch = Boolean(search.trim());

  return (
    <PageShell>
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          <Button asChild variant="outline">
            <Link href="/system/audit-logs">
              <ScrollText />
              {t('auditLogsButton')}
            </Link>
          </Button>
        }
      />

      <DataTableCard
        toolbar={
          <FilterToolbar>
            <SearchInput
              placeholder={t('searchPlaceholder')}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </FilterToolbar>
        }
        footer={
          !loadError && data.total > 0 ? (
            <DataTablePagination
              page={data.page}
              totalPages={data.totalPages}
              totalLabel={t('total', { count: data.total })}
              previousLabel={t('previous')}
              nextLabel={t('next')}
              disabled={isLoading}
              onPrevious={() => setPage((current) => Math.max(1, current - 1))}
              onNext={() => setPage((current) => current + 1)}
            />
          ) : null
        }
      >
        {loadError ? (
          <DataTableErrorState
            message={t('loadFailed')}
            retryLabel={t('retry')}
            onRetry={() => setReloadToken((value) => value + 1)}
          />
        ) : (
          <DataTableFrame>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('columns.user')}</TableHead>
                  <TableHead>{t('columns.role')}</TableHead>
                  <TableHead>{t('columns.products')}</TableHead>
                  <TableHead>{t('columns.publishedVersions')}</TableHead>
                  <TableHead>{t('columns.mcpKeys')}</TableHead>
                  <TableHead>{t('columns.createdAt')}</TableHead>
                  <TableHead className="text-right">{t('columns.actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? <DataTableStatusRow colSpan={7} message={t('loading')} /> : null}
                {!isLoading && !data.items.length ? (
                  <DataTableStatusRow colSpan={7} message={hasSearch ? t('emptySearch') : t('empty')} />
                ) : null}
                {!isLoading
                  ? data.items.map((user) => (
                      <TableRow key={user.id}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <SystemUserAvatar name={user.name} email={user.email} image={user.image} />
                            <div className="min-w-0">
                              <div className="truncate font-medium text-foreground">{user.name}</div>
                              <div className="truncate text-xs text-muted-foreground">{user.email}</div>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <SystemRoleBadge role={user.role} isEnvManaged={user.isEnvManaged} />
                        </TableCell>
                        <TableCell className="tabular-nums">{user.productCount}</TableCell>
                        <TableCell className="tabular-nums">{user.publishedVersionCount}</TableCell>
                        <TableCell className="tabular-nums">{user.mcpKeyCount}</TableCell>
                        <TableCell className="text-muted-foreground tabular-nums">
                          {dayjs(user.createdAt).format('YYYY-MM-DD')}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button asChild variant="secondary" size="sm">
                            <Link href={`/system/users/${encodeURIComponent(user.id)}`}>{t('manage')}</Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  : null}
              </TableBody>
            </Table>
          </DataTableFrame>
        )}
      </DataTableCard>
    </PageShell>
  );
}
