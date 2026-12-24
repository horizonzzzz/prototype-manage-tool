'use client';

import { useDeferredValue, useEffect, useRef, useState } from 'react';
import dayjs from 'dayjs';
import { ChevronLeft, ChevronRight, ScrollText, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { SystemRoleBadge, SystemUserAvatar } from '@/components/system/system-user-avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
    // Initial server data already covers the first render (page 1, no search).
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
  const isPrevDisabled = page <= 1;
  const isNextDisabled = data.total === 0 || page >= data.totalPages;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">{t('title')}</h2>
          <p className="text-muted-foreground">{t('description')}</p>
        </div>
        <Button asChild variant="outline">
          <Link href="/system/audit-logs">
            <ScrollText />
            {t('auditLogsButton')}
          </Link>
        </Button>
      </div>

      <div className="rounded-xl border bg-card text-card-foreground shadow-sm">
        <div className="p-6">
          <div className="flex items-center pb-4">
            <div className="relative w-full max-w-sm">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder={t('searchPlaceholder')}
                className="pl-8"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>

          {loadError ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border py-10 text-center">
              <p className="text-sm text-muted-foreground">{t('loadFailed')}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => setReloadToken((value) => value + 1)}>
                {t('retry')}
              </Button>
            </div>
          ) : (
            <div className="rounded-xl border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('columns.user')}</TableHead>
                    <TableHead>{t('columns.role')}</TableHead>
                    <TableHead>{t('columns.products')}</TableHead>
                    <TableHead>{t('columns.publishedVersions')}</TableHead>
                    <TableHead>{t('columns.mcpKeys')}</TableHead>
                    <TableHead>{t('columns.createdAt')}</TableHead>
                    <TableHead>{t('columns.actions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading ? (
                    <TableRow>
                      <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                        {t('loading')}
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {!isLoading && !data.items.length ? (
                    <TableRow>
                      <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                        {hasSearch ? t('emptySearch') : t('empty')}
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {!isLoading
                    ? data.items.map((user) => (
                        <TableRow key={user.id}>
                          <TableCell>
                            <div className="flex items-center gap-3">
                              <SystemUserAvatar name={user.name} email={user.email} image={user.image} />
                              <div className="min-w-0">
                                <div className="truncate font-medium">{user.name}</div>
                                <div className="truncate text-sm text-muted-foreground">{user.email}</div>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <SystemRoleBadge role={user.role} isEnvManaged={user.isEnvManaged} />
                          </TableCell>
                          <TableCell>{user.productCount}</TableCell>
                          <TableCell>{user.publishedVersionCount}</TableCell>
                          <TableCell>{user.mcpKeyCount}</TableCell>
                          <TableCell className="text-muted-foreground">
                            {dayjs(user.createdAt).format('YYYY-MM-DD')}
                          </TableCell>
                          <TableCell>
                            <Button asChild variant="secondary" size="sm">
                              <Link href={`/system/users/${encodeURIComponent(user.id)}`}>{t('manage')}</Link>
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    : null}
                </TableBody>
              </Table>
            </div>
          )}

          {!loadError && data.total > 0 ? (
            <div className="flex items-center justify-end space-x-2 py-4">
              <div className="flex-1 text-sm text-muted-foreground">{t('total', { count: data.total })}</div>
              <div className="space-x-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isPrevDisabled || isLoading}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  <ChevronLeft className="h-4 w-4" />
                  {t('previous')}
                </Button>
                <div className="inline-flex items-center justify-center px-2 text-sm font-medium">
                  {data.page} / {data.totalPages}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isNextDisabled || isLoading}
                  onClick={() => setPage((current) => current + 1)}
                >
                  {t('next')}
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
