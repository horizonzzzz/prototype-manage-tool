'use client';

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  Eye,
  Link2,
  MapPin,
  MessageSquare,
  Monitor,
  MonitorPlay,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Smartphone,
  Tablet,
  Trash2,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { AnnotationManagementDetailSheet } from '@/components/annotations/annotation-management-detail-sheet';
import { ConfirmDialog } from '@/components/confirm-dialog';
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
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Link, useRouter } from '@/i18n/navigation';
import { ANNOTATION_CATEGORIES, type AnnotationDeviceMode } from '@/lib/domain/annotation';
import type {
  AnnotationItem,
  AnnotationManagementSort,
  BatchAnnotationAction,
  ProductAnnotationsManagementResponse,
} from '@/lib/types';
import { copyAnnotationLink } from '@/lib/ui/annotation-client';
import {
  ANNOTATION_MANAGEMENT_SORTS,
  buildAnnotationManagementHref,
  buildLocateInPrototypeHref,
  buildViewPrototypeHref,
  computeResolutionRate,
  deleteManagedAnnotation,
  exportProductAnnotationsMarkdown,
  fetchProductAnnotations,
  hasActiveAnnotationFilters,
  runBatchAnnotationAction,
  updateManagedAnnotation,
  updateVersionShareSettings,
  type AnnotationManagementCategoryFilter,
  type AnnotationManagementKindFilter,
  type AnnotationManagementQueryState,
  type AnnotationManagementStatusFilter,
} from '@/lib/ui/annotation-management-client';
import { isApiClientError } from '@/lib/ui/api-client';
import { formatDateTime } from '@/lib/ui/format';
import { cn } from '@/lib/utils';

const ALL_PAGE_PATH = '__all__';

type AnnotationManagementPageProps = {
  productKey: string;
  initialProductName: string;
  initialQuery: AnnotationManagementQueryState;
};

function getInitial(name: string) {
  const trimmed = name.trim();
  return trimmed ? Array.from(trimmed)[0]!.toUpperCase() : '?';
}

function summarizeMarkdownSnippet(content: string): string {
  return content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^[#>*\-\d.\s]+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function DeviceIcon({ device, className }: { device: AnnotationDeviceMode; className?: string }) {
  switch (device) {
    case 'mobile':
      return <Smartphone className={className} aria-hidden="true" />;
    case 'tablet':
      return <Tablet className={className} aria-hidden="true" />;
    default:
      return <Monitor className={className} aria-hidden="true" />;
  }
}

export function AnnotationManagementPage({
  productKey,
  initialProductName,
  initialQuery,
}: AnnotationManagementPageProps) {
  const t = useTranslations('annotationManagement');
  const tCategories = useTranslations('annotations.categories');
  const tRoles = useTranslations('annotations.roles');
  const locale = useLocale();
  const router = useRouter();

  const [query, setQuery] = useState<AnnotationManagementQueryState>(initialQuery);
  const [searchInput, setSearchInput] = useState(initialQuery.q);
  const deferredSearch = useDeferredValue(searchInput);

  const [data, setData] = useState<ProductAnnotationsManagementResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);

  const [exporting, setExporting] = useState(false);
  const [togglingComments, setTogglingComments] = useState(false);

  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null);
  const [activeAnnotationSnapshot, setActiveAnnotationSnapshot] = useState<AnnotationItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AnnotationItem | null>(null);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);

  const hasMountedRef = useRef(false);
  const hasLoadedOnceRef = useRef(false);
  const requestIdRef = useRef(0);
  const silentRefetchRef = useRef(false);

  // Sync deferred search text into query state and reset page / selection.
  useEffect(() => {
    if (deferredSearch === query.q) {
      return;
    }
    setSelectedIds([]);
    setQuery((prev) => ({
      ...prev,
      q: deferredSearch,
      page: 1,
    }));
  }, [deferredSearch, query.q]);

  // Keep URL query parameters synchronized with filter/version/page state.
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    const href = buildAnnotationManagementHref(productKey, query);
    router.replace(href, { scroll: false });
  }, [productKey, query, router]);

  // Fetch annotations whenever query or reloadToken changes.
  useEffect(() => {
    const controller = new AbortController();
    const currentRequestId = ++requestIdRef.current;
    const isSilent = silentRefetchRef.current;
    silentRefetchRef.current = false;

    async function load() {
      if (!isSilent || !hasLoadedOnceRef.current) {
        setLoading(true);
      }
      setLoadError(false);

      try {
        const result = await fetchProductAnnotations(productKey, query, controller.signal);
        if (controller.signal.aborted || requestIdRef.current !== currentRequestId) {
          return;
        }
        hasLoadedOnceRef.current = true;
        setData(result);

        if (result.totalPages >= 1 && query.page > result.totalPages) {
          setQuery((prev) => ({ ...prev, page: result.totalPages }));
        }
      } catch (error) {
        if (controller.signal.aborted || requestIdRef.current !== currentRequestId) {
          return;
        }
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        setLoadError(true);
      } finally {
        if (!controller.signal.aborted && requestIdRef.current === currentRequestId) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      controller.abort();
    };
  }, [productKey, query, reloadToken]);

  const triggerSilentRefresh = useCallback(() => {
    silentRefetchRef.current = true;
    setReloadToken((prev) => prev + 1);
  }, []);

  const selectedVersion = data?.selectedVersion ?? null;
  const isReadOnlyArchive = Boolean(data?.isReadOnlyArchive);
  const items = data?.items ?? [];
  const stats = data?.stats ?? {
    total: 0,
    open: 0,
    resolved: 0,
    ownerNote: 0,
    pageCount: 0,
    replyCount: 0,
  };

  const publishedVersions = useMemo(
    () => (data?.versions ?? []).filter((item) => item.status === 'published'),
    [data?.versions],
  );
  const offlineVersions = useMemo(
    () => (data?.versions ?? []).filter((item) => item.status !== 'published'),
    [data?.versions],
  );

  // Keep active annotation synced with latest server data.
  const activeAnnotation = useMemo(() => {
    if (!activeAnnotationId) return null;
    const found = items.find((item) => item.id === activeAnnotationId);
    if (found) return found;
    return activeAnnotationSnapshot?.id === activeAnnotationId ? activeAnnotationSnapshot : null;
  }, [activeAnnotationId, activeAnnotationSnapshot, items]);

  useEffect(() => {
    if (!activeAnnotationId) return;
    const found = items.find((item) => item.id === activeAnnotationId);
    if (found) {
      setActiveAnnotationSnapshot(found);
    }
  }, [activeAnnotationId, items]);

  // Clear selection when exiting editable mode or switching items.
  useEffect(() => {
    if (isReadOnlyArchive && selectedIds.length > 0) {
      setSelectedIds([]);
    }
  }, [isReadOnlyArchive, selectedIds.length]);

  const updateQuery = useCallback((patch: Partial<AnnotationManagementQueryState>) => {
    setSelectedIds([]);
    setQuery((prev) => ({
      ...prev,
      ...patch,
    }));
  }, []);

  const handleVersionChange = (nextVersion: string) => {
    setActiveAnnotationId(null);
    setActiveAnnotationSnapshot(null);
    updateQuery({
      v: nextVersion,
      pagePath: '',
      page: 1,
    });
  };

  const handleResetFilters = () => {
    setSearchInput('');
    updateQuery({
      status: 'all',
      kind: 'all',
      category: 'all',
      pagePath: '',
      q: '',
      sort: 'newest',
      page: 1,
    });
  };

  const handleToggleAllowComments = async () => {
    if (!selectedVersion || isReadOnlyArchive || togglingComments) return;
    const nextValue = !selectedVersion.allowComments;

    setTogglingComments(true);
    try {
      const updated = await updateVersionShareSettings(productKey, selectedVersion.version, {
        allowComments: nextValue,
      });
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          versions: prev.versions.map((ver) =>
            ver.version === updated.version ? { ...ver, allowComments: updated.allowComments } : ver,
          ),
          selectedVersion:
            prev.selectedVersion?.version === updated.version
              ? { ...prev.selectedVersion, allowComments: updated.allowComments }
              : prev.selectedVersion,
        };
      });
      toast.success(
        updated.allowComments ? t('header.allowCommentsEnabled') : t('header.allowCommentsDisabled'),
      );
    } catch (error) {
      toast.error(isApiClientError(error) ? error.message : t('header.allowCommentsUpdateFailed'));
    } finally {
      setTogglingComments(false);
    }
  };

  const handleExportMarkdown = async () => {
    if (!selectedVersion || exporting) return;

    setExporting(true);
    try {
      const exportState: AnnotationManagementQueryState = {
        ...query,
        v: selectedVersion.version,
      };
      const { filename } = await exportProductAnnotationsMarkdown(productKey, exportState, locale);
      toast.success(t('toast.exportSuccess', { filename }));
    } catch (error) {
      toast.error(isApiClientError(error) ? error.message : t('toast.exportFailed'));
    } finally {
      setExporting(false);
    }
  };

  const handleBatchAction = async (action: BatchAnnotationAction) => {
    if (!selectedVersion || isReadOnlyArchive || selectedIds.length === 0 || batchBusy) return;

    setBatchBusy(true);
    try {
      const result = await runBatchAnnotationAction(productKey, {
        version: selectedVersion.version,
        action,
        ids: selectedIds,
      });
      if (action === 'resolve') {
        toast.success(t('toast.batchResolved', { count: result.affectedCount }));
      } else if (action === 'reopen') {
        toast.success(t('toast.batchReopened', { count: result.affectedCount }));
      } else {
        toast.success(t('toast.batchDeleted', { count: result.affectedCount }));
        if (activeAnnotationId && selectedIds.includes(activeAnnotationId)) {
          setActiveAnnotationId(null);
          setActiveAnnotationSnapshot(null);
        }
      }
      setSelectedIds([]);
      setBatchDeleteOpen(false);
      triggerSilentRefresh();
    } catch (error) {
      toast.error(isApiClientError(error) ? error.message : t('toast.batchFailed'));
    } finally {
      setBatchBusy(false);
    }
  };

  const handleRowResolveToggle = async (annotation: AnnotationItem) => {
    if (isReadOnlyArchive || rowBusyId) return;
    const nextStatus = annotation.status === 'resolved' ? 'open' : 'resolved';

    setRowBusyId(annotation.id);
    try {
      await updateManagedAnnotation(productKey, annotation.id, { status: nextStatus });
      toast.success(nextStatus === 'resolved' ? t('toast.resolved') : t('toast.reopened'));
      triggerSilentRefresh();
    } catch (error) {
      toast.error(isApiClientError(error) ? error.message : t('toast.updateFailed'));
    } finally {
      setRowBusyId(null);
    }
  };

  const handleRowKindToggle = async (annotation: AnnotationItem) => {
    if (isReadOnlyArchive || rowBusyId) return;
    const nextKind = annotation.kind === 'owner_note' ? 'comment' : 'owner_note';

    setRowBusyId(annotation.id);
    try {
      await updateManagedAnnotation(productKey, annotation.id, { kind: nextKind });
      toast.success(t('toast.updated'));
      triggerSilentRefresh();
    } catch (error) {
      toast.error(isApiClientError(error) ? error.message : t('toast.updateFailed'));
    } finally {
      setRowBusyId(null);
    }
  };

  const handleRowCopyLink = async (annotation: AnnotationItem) => {
    const shareUrl = selectedVersion?.shareUrl;
    if (!shareUrl) return;
    const copied = await copyAnnotationLink(window.location.origin, shareUrl, annotation.id, locale);
    if (copied) {
      toast.success(t('toast.linkCopied'));
    } else {
      toast.error(t('toast.copyFailed'));
    }
  };

  const handleConfirmRowDelete = async () => {
    if (!deleteTarget || isReadOnlyArchive || rowBusyId) return;
    const targetId = deleteTarget.id;

    setRowBusyId(targetId);
    try {
      await deleteManagedAnnotation(productKey, targetId);
      toast.success(t('toast.deleted'));
      setDeleteTarget(null);
      setSelectedIds((prev) => prev.filter((id) => id !== targetId));
      if (activeAnnotationId === targetId) {
        setActiveAnnotationId(null);
        setActiveAnnotationSnapshot(null);
      }
      triggerSilentRefresh();
    } catch (error) {
      toast.error(isApiClientError(error) ? error.message : t('toast.deleteFailed'));
    } finally {
      setRowBusyId(null);
    }
  };

  const allVisibleSelected = items.length > 0 && items.every((item) => selectedIds.includes(item.id));
  const someVisibleSelected = items.some((item) => selectedIds.includes(item.id)) && !allVisibleSelected;

  const toggleSelectAll = () => {
    if (isReadOnlyArchive || items.length === 0) return;
    if (allVisibleSelected) {
      const visibleSet = new Set(items.map((item) => item.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedIds(items.map((item) => item.id));
    }
  };

  const toggleRowSelection = (annotationId: string) => {
    if (isReadOnlyArchive) return;
    setSelectedIds((prev) =>
      prev.includes(annotationId) ? prev.filter((id) => id !== annotationId) : [...prev, annotationId],
    );
  };

  const openDetail = (annotation: AnnotationItem) => {
    setActiveAnnotationSnapshot(annotation);
    setActiveAnnotationId(annotation.id);
  };

  const resolutionRate = computeResolutionRate(stats.resolved, stats.total);
  const filtersActive = hasActiveAnnotationFilters(query) || Boolean(searchInput.trim());
  const isTableLoading = loading || searchInput !== deferredSearch;
  const colSpan = isReadOnlyArchive ? 6 : 7;

  return (
    <PageShell>
      <PageHeader
        backHref="/preview"
        backLabel={t('backToPreviews')}
        title={data?.product.name ?? initialProductName}
        description={t('description')}
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-mono">
              {productKey}
            </Badge>
            {selectedVersion ? (
              <>
                <Badge variant="outline" className="font-mono">
                  {selectedVersion.version}
                </Badge>
                {selectedVersion.status === 'published' ? (
                  <Badge variant="success">{t('header.versionStatusPublished')}</Badge>
                ) : (
                  <Badge variant="secondary" className="gap-1">
                    <Archive className="size-3" aria-hidden="true" />
                    {t('header.archivedBadge')}
                  </Badge>
                )}
              </>
            ) : null}
          </div>
        }
        actions={
          <>
            {data && data.versions.length > 0 ? (
              <Select
                value={selectedVersion?.version ?? query.v}
                onValueChange={handleVersionChange}
              >
                <SelectTrigger className="min-w-52 font-mono text-xs" aria-label={t('header.versionPlaceholder')}>
                  <SelectValue placeholder={t('header.versionPlaceholder')} />
                </SelectTrigger>
                <SelectContent>
                  {publishedVersions.length > 0 ? (
                    <SelectGroup>
                      <SelectLabel>{t('header.publishedGroup')}</SelectLabel>
                      {publishedVersions.map((ver) => (
                        <SelectItem key={ver.id} value={ver.version}>
                          <span className="font-mono font-medium">{ver.version}</span>
                          {ver.isDefault ? (
                            <span className="text-[11px] text-muted-foreground">({t('header.defaultTag')})</span>
                          ) : null}
                          <span className="ml-1 text-[11px] text-muted-foreground tabular-nums">
                            {t('header.versionOptionStats', {
                              open: ver.annotationStats.open,
                              total: ver.annotationStats.total,
                            })}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ) : null}
                  {publishedVersions.length > 0 && offlineVersions.length > 0 ? <SelectSeparator /> : null}
                  {offlineVersions.length > 0 ? (
                    <SelectGroup>
                      <SelectLabel>{t('header.offlineGroup')}</SelectLabel>
                      {offlineVersions.map((ver) => (
                        <SelectItem key={ver.id} value={ver.version}>
                          <span className="font-mono font-medium">{ver.version}</span>
                          <span className="ml-1 text-[11px] text-muted-foreground tabular-nums">
                            {t('header.versionOptionStats', {
                              open: ver.annotationStats.open,
                              total: ver.annotationStats.total,
                            })}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ) : null}
                </SelectContent>
              </Select>
            ) : null}

            {selectedVersion && !isReadOnlyArchive ? (
              <button
                type="button"
                role="switch"
                aria-checked={selectedVersion.allowComments}
                disabled={togglingComments}
                onClick={() => void handleToggleAllowComments()}
                className="inline-flex h-8 items-center gap-2 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border border-transparent transition-colors',
                    selectedVersion.allowComments ? 'bg-primary' : 'bg-input',
                  )}
                >
                  <span
                    className={cn(
                      'inline-block size-3 rounded-full bg-background transition-transform',
                      selectedVersion.allowComments ? 'translate-x-3.5' : 'translate-x-0.5',
                    )}
                  />
                </span>
                <span>{t('header.allowComments')}</span>
              </button>
            ) : null}

            <Button
              type="button"
              variant="outline"
              disabled={!selectedVersion || exporting}
              onClick={() => void handleExportMarkdown()}
            >
              <Download className="size-4" aria-hidden="true" />
              {exporting ? t('header.exporting') : t('header.exportMarkdown')}
            </Button>

            {selectedVersion && !isReadOnlyArchive ? (
              <Button asChild>
                <Link href={buildViewPrototypeHref(productKey, selectedVersion.version)}>
                  <MonitorPlay className="size-4" aria-hidden="true" />
                  {t('header.viewPrototype')}
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      {isReadOnlyArchive ? (
        <Alert variant="warning" className="flex items-start gap-3">
          <Archive className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <AlertTitle>{t('archiveAlert.title')}</AlertTitle>
            <AlertDescription>{t('archiveAlert.description')}</AlertDescription>
          </div>
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() =>
            updateQuery({
              status: query.status === 'open' ? 'all' : 'open',
              page: 1,
            })
          }
          aria-pressed={query.status === 'open'}
          className={cn(
            'rounded-xl border p-4 text-left transition-colors',
            query.status === 'open'
              ? 'border-info-border bg-info-muted/40'
              : 'border-border bg-card hover:bg-muted/40',
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">{t('stats.open')}</span>
            <Badge variant="info" className="px-1.5 py-0 text-[10px]">
              {t('table.statusOpen')}
            </Badge>
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-foreground">{stats.open}</div>
          <p className="mt-1 text-xs text-muted-foreground">{t('stats.openHint')}</p>
        </button>

        <button
          type="button"
          onClick={() =>
            updateQuery({
              kind: query.kind === 'owner_note' ? 'all' : 'owner_note',
              page: 1,
            })
          }
          aria-pressed={query.kind === 'owner_note'}
          className={cn(
            'rounded-xl border p-4 text-left transition-colors',
            query.kind === 'owner_note'
              ? 'border-warning-border bg-warning-muted/40'
              : 'border-border bg-card hover:bg-muted/40',
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">{t('stats.ownerNote')}</span>
            <Badge variant="warning" className="gap-1 px-1.5 py-0 text-[10px]">
              <Sparkles className="size-2.5" aria-hidden="true" />
              {t('table.kindOwnerNote')}
            </Badge>
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-foreground">{stats.ownerNote}</div>
          <p className="mt-1 text-xs text-muted-foreground">{t('stats.ownerNoteHint')}</p>
        </button>

        <button
          type="button"
          onClick={() =>
            updateQuery({
              status: query.status === 'resolved' ? 'all' : 'resolved',
              page: 1,
            })
          }
          aria-pressed={query.status === 'resolved'}
          className={cn(
            'rounded-xl border p-4 text-left transition-colors',
            query.status === 'resolved'
              ? 'border-success-border bg-success-muted/40'
              : 'border-border bg-card hover:bg-muted/40',
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">{t('stats.resolved')}</span>
            <Badge variant="success" className="px-1.5 py-0 text-[10px] tabular-nums">
              {t('stats.resolvedRate', { rate: resolutionRate })}
            </Badge>
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-foreground">{stats.resolved}</div>
          <p className="mt-1 text-xs text-muted-foreground">{t('stats.resolvedHint')}</p>
        </button>

        <div className="rounded-xl border border-border bg-card p-4 text-left">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">{t('stats.pagesAndReplies')}</span>
            <MessageSquare className="size-4 text-muted-foreground" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-foreground">{stats.pageCount}</span>
            <span className="text-xs text-muted-foreground">{t('stats.pagesCount', { count: stats.pageCount })}</span>
          </div>
          <p className="mt-1 text-xs tabular-nums text-muted-foreground">
            {t('stats.repliesCount', { count: stats.replyCount })}
          </p>
        </div>
      </div>

      <DataTableCard
        title={t('table.title')}
        toolbar={
          <div className="space-y-3">
            <FilterToolbar
              actions={
                filtersActive ? (
                  <Button type="button" variant="outline" size="sm" onClick={handleResetFilters}>
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    {t('filters.reset')}
                  </Button>
                ) : null
              }
            >
              <SearchInput
                placeholder={t('filters.searchPlaceholder')}
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />

              <Select
                value={query.status}
                onValueChange={(value) =>
                  updateQuery({ status: value as AnnotationManagementStatusFilter, page: 1 })
                }
              >
                <SelectTrigger className="w-full sm:w-32" aria-label={t('filters.statusLabel')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('filters.statusAll')}</SelectItem>
                  <SelectItem value="open">{t('filters.statusOpen')}</SelectItem>
                  <SelectItem value="resolved">{t('filters.statusResolved')}</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={query.kind}
                onValueChange={(value) =>
                  updateQuery({ kind: value as AnnotationManagementKindFilter, page: 1 })
                }
              >
                <SelectTrigger className="w-full sm:w-32" aria-label={t('filters.kindLabel')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('filters.kindAll')}</SelectItem>
                  <SelectItem value="comment">{t('filters.kindComment')}</SelectItem>
                  <SelectItem value="owner_note">{t('filters.kindOwnerNote')}</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={query.category}
                onValueChange={(value) =>
                  updateQuery({ category: value as AnnotationManagementCategoryFilter, page: 1 })
                }
              >
                <SelectTrigger className="w-full sm:w-32" aria-label={t('filters.categoryLabel')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('filters.categoryAll')}</SelectItem>
                  {ANNOTATION_CATEGORIES.map((category) => (
                    <SelectItem key={category} value={category}>
                      {tCategories(category)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={query.pagePath || ALL_PAGE_PATH}
                onValueChange={(value) =>
                  updateQuery({ pagePath: value === ALL_PAGE_PATH ? '' : value, page: 1 })
                }
              >
                <SelectTrigger className="w-full sm:max-w-52" aria-label={t('filters.pagePathLabel')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_PAGE_PATH}>{t('filters.pagePathAll')}</SelectItem>
                  {(data?.pagePaths ?? []).map((option) => (
                    <SelectItem key={option.pagePath} value={option.pagePath}>
                      <span className="max-w-44 truncate font-mono text-xs">{option.pagePath}</span>
                      <span className="text-[11px] text-muted-foreground tabular-nums">({option.count})</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={query.sort}
                onValueChange={(value) =>
                  updateQuery({ sort: value as AnnotationManagementSort, page: 1 })
                }
              >
                <SelectTrigger className="w-full sm:w-36" aria-label={t('filters.sortLabel')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ANNOTATION_MANAGEMENT_SORTS.map((sortKey) => (
                    <SelectItem key={sortKey} value={sortKey}>
                      {sortKey === 'newest'
                        ? t('filters.sortNewest')
                        : sortKey === 'updated'
                          ? t('filters.sortUpdated')
                          : sortKey === 'number_asc'
                            ? t('filters.sortNumberAsc')
                            : t('filters.sortMostReplied')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FilterToolbar>

            {!isReadOnlyArchive && selectedIds.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2">
                <span className="text-xs font-medium tabular-nums text-foreground">
                  {t('bulk.selectedCount', { count: selectedIds.length })}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={batchBusy}
                    onClick={() => void handleBatchAction('resolve')}
                  >
                    <CheckCircle2 className="size-3.5" aria-hidden="true" />
                    {t('bulk.resolve')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={batchBusy}
                    onClick={() => void handleBatchAction('reopen')}
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    {t('bulk.reopen')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={batchBusy}
                    onClick={() => setBatchDeleteOpen(true)}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    {t('bulk.delete')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={batchBusy}
                    onClick={() => setSelectedIds([])}
                  >
                    {t('bulk.clear')}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        }
        footer={
          !loadError && (data?.total ?? 0) > 0 ? (
            <DataTablePagination
              page={data?.page ?? query.page}
              totalPages={data?.totalPages ?? 1}
              totalLabel={t('table.total', { count: data?.total ?? 0 })}
              previousLabel={t('table.previous')}
              nextLabel={t('table.next')}
              disabled={isTableLoading}
              onPrevious={() => updateQuery({ page: Math.max(1, (data?.page ?? query.page) - 1) })}
              onNext={() =>
                updateQuery({ page: Math.min(data?.totalPages ?? 1, (data?.page ?? query.page) + 1) })
              }
            />
          ) : null
        }
      >
        {loadError ? (
          <DataTableErrorState
            message={t('table.loadError')}
            retryLabel={t('table.retry')}
            onRetry={() => setReloadToken((prev) => prev + 1)}
          />
        ) : (
          <DataTableFrame>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {!isReadOnlyArchive ? (
                    <TableHead className="w-10">
                      <input
                        type="checkbox"
                        className="size-4 cursor-pointer rounded border-input accent-primary"
                        aria-label={t('bulk.selectAll')}
                        checked={allVisibleSelected}
                        ref={(element) => {
                          if (element) {
                            element.indeterminate = someVisibleSelected;
                          }
                        }}
                        disabled={isTableLoading || items.length === 0}
                        onChange={toggleSelectAll}
                      />
                    </TableHead>
                  ) : null}
                  <TableHead className="w-36">{t('table.columns.numberAndStatus')}</TableHead>
                  <TableHead className="min-w-72">{t('table.columns.contentAndLocation')}</TableHead>
                  <TableHead className="w-44">{t('table.columns.author')}</TableHead>
                  <TableHead className="w-20 text-right">{t('table.columns.replies')}</TableHead>
                  <TableHead className="w-40">{t('table.columns.createdAt')}</TableHead>
                  <TableHead className="w-32 text-right">{t('table.columns.actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isTableLoading && !data ? (
                  <DataTableStatusRow colSpan={colSpan} message={t('table.loading')} />
                ) : !selectedVersion && data ? (
                  <DataTableStatusRow colSpan={colSpan} message={t('table.noVersions')} />
                ) : isTableLoading && items.length === 0 ? (
                  <DataTableStatusRow colSpan={colSpan} message={t('table.loading')} />
                ) : items.length === 0 ? (
                  <DataTableStatusRow
                    colSpan={colSpan}
                    message={filtersActive ? t('table.emptyFiltered') : t('table.empty')}
                  />
                ) : (
                  items.map((annotation) => {
                    const isOwnerNote = annotation.kind === 'owner_note';
                    const isResolved = annotation.status === 'resolved';
                    const isSelected = selectedIds.includes(annotation.id);
                    const isRowBusy = rowBusyId === annotation.id;
                    const snippet = summarizeMarkdownSnippet(annotation.content) || annotation.content;

                    return (
                      <TableRow
                        key={annotation.id}
                        className={cn(
                          'cursor-pointer',
                          isOwnerNote && 'bg-warning-muted/15 hover:bg-warning-muted/25',
                          isSelected && 'bg-muted/60',
                        )}
                        onClick={() => openDetail(annotation)}
                      >
                        {!isReadOnlyArchive ? (
                          <TableCell
                            className="w-10"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              className="size-4 cursor-pointer rounded border-input accent-primary"
                              aria-label={t('bulk.selectRow', { number: annotation.number })}
                              checked={isSelected}
                              onChange={() => toggleRowSelection(annotation.id)}
                            />
                          </TableCell>
                        ) : null}

                        <TableCell className="align-top">
                          <div className="flex flex-col gap-1.5">
                            <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                              #{annotation.number}
                            </span>
                            <div className="flex flex-wrap items-center gap-1">
                              <Badge
                                variant={isResolved ? 'success' : 'info'}
                                className="px-1.5 py-0 text-[10px]"
                              >
                                {isResolved ? t('table.statusResolved') : t('table.statusOpen')}
                              </Badge>
                              {isOwnerNote ? (
                                <Badge variant="warning" className="gap-0.5 px-1.5 py-0 text-[10px]">
                                  <Sparkles className="size-2.5" aria-hidden="true" />
                                  {t('table.kindOwnerNote')}
                                </Badge>
                              ) : null}
                            </div>
                          </div>
                        </TableCell>

                        <TableCell className="max-w-md whitespace-normal align-top">
                          <p className="line-clamp-2 text-sm text-foreground">{snippet}</p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                              {tCategories(annotation.category)}
                            </Badge>
                            <span className="inline-flex max-w-52 items-center gap-1 truncate rounded-sm bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                              {annotation.pagePath}
                            </span>
                            <span
                              className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"
                              title={t(`devices.${annotation.deviceMode}`)}
                            >
                              <DeviceIcon device={annotation.deviceMode} className="size-3" />
                              <span className="font-mono tabular-nums">
                                {annotation.viewportWidth}×{annotation.viewportHeight}
                              </span>
                            </span>
                            {annotation.elementText ? (
                              <span
                                className="max-w-44 truncate text-[11px] text-muted-foreground"
                                title={annotation.elementText}
                              >
                                “{annotation.elementText}”
                              </span>
                            ) : null}
                          </div>
                        </TableCell>

                        <TableCell className="align-top">
                          <div className="flex min-w-0 items-center gap-2">
                            <Avatar className="size-6">
                              <AvatarImage
                                src={annotation.authorAvatar ?? undefined}
                                alt={annotation.authorName}
                              />
                              <AvatarFallback className="text-[10px]">
                                {getInitial(annotation.authorName)}
                              </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0">
                              <div className="truncate text-xs font-medium text-foreground">
                                {annotation.authorName}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                                {annotation.authorRoleTag ? (
                                  <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                                    {tRoles(annotation.authorRoleTag)}
                                  </Badge>
                                ) : null}
                                {annotation.isGuest ? (
                                  <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                                    {t('table.authorGuest')}
                                  </Badge>
                                ) : annotation.isOwner ? (
                                  <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                                    {t('table.authorOwner')}
                                  </Badge>
                                ) : null}
                              </div>
                            </div>
                          </div>
                        </TableCell>

                        <TableCell className="text-right align-top">
                          <span className="inline-flex items-center justify-end gap-1 font-mono text-xs tabular-nums text-muted-foreground">
                            <MessageSquare className="size-3.5" aria-hidden="true" />
                            {annotation.replies.length}
                          </span>
                        </TableCell>

                        <TableCell className="align-top font-mono text-xs tabular-nums text-muted-foreground">
                          {formatDateTime(annotation.createdAt)}
                        </TableCell>

                        <TableCell
                          className="text-right align-top"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <div className="flex items-center justify-end gap-1">
                            {!isReadOnlyArchive && selectedVersion ? (
                              <Button
                                asChild
                                variant="ghost"
                                size="icon-sm"
                                title={t('table.locateInPrototype')}
                                aria-label={t('table.locateInPrototype')}
                              >
                                <Link
                                  href={buildLocateInPrototypeHref(
                                    productKey,
                                    selectedVersion.version,
                                    annotation.id,
                                  )}
                                >
                                  <MapPin className="size-3.5" aria-hidden="true" />
                                </Link>
                              </Button>
                            ) : null}

                            {!isReadOnlyArchive && annotation.permissions.canResolve ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                disabled={isRowBusy}
                                title={isResolved ? t('table.reopen') : t('table.resolve')}
                                aria-label={isResolved ? t('table.reopen') : t('table.resolve')}
                                onClick={() => void handleRowResolveToggle(annotation)}
                              >
                                {isResolved ? (
                                  <RotateCcw className="size-3.5" aria-hidden="true" />
                                ) : (
                                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                                )}
                              </Button>
                            ) : null}

                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label={t('table.moreActions')}
                                >
                                  <MoreHorizontal className="size-4" aria-hidden="true" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onSelect={() => openDetail(annotation)}>
                                  <Eye className="mr-2 size-3.5" aria-hidden="true" />
                                  {t('table.viewDetails')}
                                </DropdownMenuItem>

                                {!isReadOnlyArchive && annotation.permissions.canToggleKind ? (
                                  <DropdownMenuItem
                                    disabled={isRowBusy}
                                    onSelect={() => void handleRowKindToggle(annotation)}
                                  >
                                    <RefreshCw className="mr-2 size-3.5" aria-hidden="true" />
                                    {isOwnerNote ? t('table.toComment') : t('table.toOwnerNote')}
                                  </DropdownMenuItem>
                                ) : null}

                                {selectedVersion?.shareUrl ? (
                                  <DropdownMenuItem onSelect={() => void handleRowCopyLink(annotation)}>
                                    <Link2 className="mr-2 size-3.5" aria-hidden="true" />
                                    {t('table.copyLink')}
                                  </DropdownMenuItem>
                                ) : null}

                                {!isReadOnlyArchive && annotation.permissions.canDelete ? (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      className="text-destructive focus:text-destructive"
                                      disabled={isRowBusy}
                                      onSelect={() => setDeleteTarget(annotation)}
                                    >
                                      <Trash2 className="mr-2 size-3.5" aria-hidden="true" />
                                      {t('table.delete')}
                                    </DropdownMenuItem>
                                  </>
                                ) : null}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </DataTableFrame>
        )}
      </DataTableCard>

      <AnnotationManagementDetailSheet
        open={Boolean(activeAnnotationId)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setActiveAnnotationId(null);
            setActiveAnnotationSnapshot(null);
          }
        }}
        productKey={productKey}
        version={selectedVersion?.version ?? ''}
        shareUrl={selectedVersion?.shareUrl ?? null}
        isReadOnlyArchive={isReadOnlyArchive}
        annotation={activeAnnotation}
        onChanged={(updated) => {
          if (updated) {
            setActiveAnnotationSnapshot(updated);
          }
          triggerSilentRefresh();
        }}
        onDeleted={async (deletedId) => {
          setSelectedIds((prev) => prev.filter((id) => id !== deletedId));
          setActiveAnnotationId(null);
          setActiveAnnotationSnapshot(null);
          triggerSilentRefresh();
        }}
      />

      <ConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={setBatchDeleteOpen}
        title={t('bulk.deleteTitle')}
        description={t('bulk.deleteDescription', { count: selectedIds.length })}
        confirmLabel={t('bulk.deleteConfirm')}
        confirmVariant="destructive"
        pending={batchBusy}
        onConfirm={() => handleBatchAction('delete')}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setDeleteTarget(null);
          }
        }}
        title={t('deleteDialog.title')}
        description={t('deleteDialog.description')}
        confirmLabel={t('deleteDialog.confirm')}
        confirmVariant="destructive"
        pending={Boolean(deleteTarget && rowBusyId === deleteTarget.id)}
        onConfirm={handleConfirmRowDelete}
      />
    </PageShell>
  );
}
