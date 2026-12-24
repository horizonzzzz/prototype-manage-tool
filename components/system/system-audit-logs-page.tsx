'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Link } from '@/i18n/navigation';
import type { AdminAuditLogListResponse } from '@/lib/types';
import { fetchJson } from '@/lib/ui/api-client';
import { formatDateTime } from '@/lib/ui/format';

const PAGE_SIZE = 20;

interface SystemAuditLogsPageProps {
  initialData: AdminAuditLogListResponse;
}

type AuditLogFilters = {
  action: string;
  targetUserId: string;
};

const EMPTY_FILTERS: AuditLogFilters = { action: '', targetUserId: '' };

export function SystemAuditLogsPage({ initialData }: SystemAuditLogsPageProps) {
  const t = useTranslations('system.auditLogs');
  const tSystem = useTranslations('system');
  const [data, setData] = useState(initialData);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<AuditLogFilters>(EMPTY_FILTERS);
  const [actionInput, setActionInput] = useState('');
  const [targetUserInput, setTargetUserInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const isFirstEffectRef = useRef(true);

  useEffect(() => {
    // Initial server data already covers the first render (page 1, no filters).
    if (isFirstEffectRef.current) {
      isFirstEffectRef.current = false;
      return;
    }

    let cancelled = false;

    async function loadAuditLogs() {
      try {
        setLoading(true);
        setLoadError(false);
        const params = new URLSearchParams({
          page: String(page),
          pageSize: String(PAGE_SIZE),
        });
        if (filters.action) {
          params.set('action', filters.action);
        }
        if (filters.targetUserId) {
          params.set('targetUserId', filters.targetUserId);
        }
        const result = await fetchJson<AdminAuditLogListResponse>(`/api/system/audit-logs?${params.toString()}`);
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

    void loadAuditLogs();

    return () => {
      cancelled = true;
    };
  }, [filters, page, reloadToken]);

  function applyFilters() {
    setPage(1);
    setFilters({ action: actionInput.trim(), targetUserId: targetUserInput.trim() });
  }

  function resetFilters() {
    setActionInput('');
    setTargetUserInput('');
    setPage(1);
    setFilters(EMPTY_FILTERS);
  }

  const isPrevDisabled = page <= 1;
  const isNextDisabled = data.total === 0 || page >= data.totalPages;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2">
            <Link href="/system">
              <ArrowLeft />
              {tSystem('backToUsers')}
            </Link>
          </Button>
          <h2 className="text-2xl font-bold tracking-tight">{t('title')}</h2>
          <p className="text-muted-foreground">{t('description')}</p>
        </div>
      </div>

      <div className="rounded-xl border bg-card text-card-foreground shadow-sm">
        <div className="p-6">

          <div className="flex flex-col gap-3 pb-4 md:flex-row md:items-center">
            <Input
              placeholder={t('filterActionPlaceholder')}
              value={actionInput}
              onChange={(event) => setActionInput(event.target.value)}
              className="md:max-w-xs"
            />
            <Input
              placeholder={t('filterTargetUserPlaceholder')}
              value={targetUserInput}
              onChange={(event) => setTargetUserInput(event.target.value)}
              className="md:max-w-xs"
            />
            <div className="flex items-center gap-2">
              <Button type="button" onClick={applyFilters} disabled={loading}>
                {t('applyFilters')}
              </Button>
              <Button type="button" variant="outline" onClick={resetFilters} disabled={loading}>
                <RotateCcw />
                {t('resetFilters')}
              </Button>
            </div>
          </div>

          {loadError ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border py-10 text-center">
              <p className="text-sm text-muted-foreground">{t('loadFailed')}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => setReloadToken((value) => value + 1)}>
                {tSystem('usersPage.retry')}
              </Button>
            </div>
          ) : (
            <div className="rounded-xl border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('columns.time')}</TableHead>
                    <TableHead>{t('columns.actor')}</TableHead>
                    <TableHead>{t('columns.action')}</TableHead>
                    <TableHead>{t('columns.target')}</TableHead>
                    <TableHead>{t('columns.summary')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                        {t('loading')}
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {!loading && !data.items.length ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                        {t('empty')}
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {!loading
                    ? data.items.map((item) => (
                        <TableRow key={item.id}>
                          <TableCell className="whitespace-nowrap text-muted-foreground">
                            {formatDateTime(item.createdAt)}
                          </TableCell>
                          <TableCell>
                            <div className="min-w-0">
                              <div className="truncate font-medium">{item.actorName}</div>
                              <div className="truncate text-sm text-muted-foreground">{item.actorEmail}</div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <span className="inline-flex rounded-full border bg-slate-50 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                              {item.action}
                            </span>
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {[item.targetType, item.targetId ?? item.targetUserId].filter(Boolean).join(' · ') || '—'}
                          </TableCell>
                          <TableCell>{item.summary}</TableCell>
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
                  disabled={isPrevDisabled || loading}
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
                  disabled={isNextDisabled || loading}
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
