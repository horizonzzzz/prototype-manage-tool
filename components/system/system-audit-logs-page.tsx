'use client';

import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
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
} from '@/components/patterns';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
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
    // 服务端首屏数据已覆盖第 1 页且无筛选条件的场景。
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

  return (
    <PageShell>
      <PageHeader
        title={t('title')}
        description={t('description')}
        backHref="/system"
        backLabel={tSystem('backToUsers')}
      />

      <DataTableCard
        toolbar={
          <FilterToolbar
            actions={
              <>
                <Button type="button" onClick={applyFilters} disabled={loading}>
                  {t('applyFilters')}
                </Button>
                <Button type="button" variant="outline" onClick={resetFilters} disabled={loading}>
                  <RotateCcw />
                  {t('resetFilters')}
                </Button>
              </>
            }
          >
            <Input
              placeholder={t('filterActionPlaceholder')}
              value={actionInput}
              onChange={(event) => setActionInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  applyFilters();
                }
              }}
              className="sm:max-w-xs"
            />
            <Input
              placeholder={t('filterTargetUserPlaceholder')}
              value={targetUserInput}
              onChange={(event) => setTargetUserInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  applyFilters();
                }
              }}
              className="sm:max-w-xs"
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
              disabled={loading}
              onPrevious={() => setPage((current) => Math.max(1, current - 1))}
              onNext={() => setPage((current) => current + 1)}
            />
          ) : null
        }
      >
        {loadError ? (
          <DataTableErrorState
            message={t('loadFailed')}
            retryLabel={tSystem('usersPage.retry')}
            onRetry={() => setReloadToken((value) => value + 1)}
          />
        ) : (
          <DataTableFrame>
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
                {loading ? <DataTableStatusRow colSpan={5} message={t('loading')} /> : null}
                {!loading && !data.items.length ? <DataTableStatusRow colSpan={5} message={t('empty')} /> : null}
                {!loading
                  ? data.items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">
                          {formatDateTime(item.createdAt)}
                        </TableCell>
                        <TableCell>
                          <div className="min-w-0">
                            <div className="truncate font-medium text-foreground">{item.actorName}</div>
                            <div className="truncate text-xs text-muted-foreground">{item.actorEmail}</div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="font-mono font-normal">
                            {item.action}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {[item.targetType, item.targetId ?? item.targetUserId].filter(Boolean).join(' · ') || '—'}
                        </TableCell>
                        <TableCell>{item.summary}</TableCell>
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
