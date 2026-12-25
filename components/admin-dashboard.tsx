'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { BuildHistoryDrawer } from '@/components/admin/dialogs/build-history-drawer';
import { createUploadFormSchema, type UploadFormValues } from '@/components/admin/forms/form-schemas';
import { useActiveBuildJobLog, useHistoryBuildJobLog } from '@/components/admin/hooks/use-build-job-log';
import { useProductDetailState } from '@/components/admin/hooks/use-product-detail';
import { UploadVersionDialog } from '@/components/admin/dialogs/upload-version-dialog';
import { VersionManagementPanel } from '@/components/admin/panels/version-management-panel';
import { PageHeader, PageShell } from '@/components/patterns';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/navigation';
import type { BuildJobItem, BuildJobStepKey, ProductVersionItem } from '@/lib/types';
import { fetchJson, getApiClientErrorFallbackKey, isApiClientError, parseApiResponseText, withScopeUserId } from '@/lib/ui/api-client';
import {
  getBuildJobTerminalSessionKey,
  getBuildJobLogStep,
  resolveBuildJobTerminalContent,
  shouldDisableBuildJobStepSelection,
  shouldUseBuildJobTerminalEmptyText,
} from '@/lib/ui/build-job-log';

const ITEMS_PER_PAGE = 10;

class UploadAbortError extends Error {
  constructor() {
    super('Upload cancelled');
    this.name = 'UploadAbortError';
  }
}
function triggerVersionDownload(versionId: number, scopeUserId?: string): void {
  if (typeof document === 'undefined') {
    return;
  }

  const link = document.createElement('a');
  link.href = withScopeUserId(`/api/versions/${versionId}/download`, scopeUserId);
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
}

interface AdminDashboardProps {
  productKey: string;
  scopeUserId?: string;
  backHref?: string;
}

export function AdminDashboard({ productKey, scopeUserId, backHref }: AdminDashboardProps) {
  const t = useTranslations('admin.dashboard');
  const tCommon = useTranslations('common');
  const tValidation = useTranslations('admin.validation');
  const router = useRouter();
  const { activeJob, activeJobId, activateJob, jobs, loadError, loading, pollError, productDetail, productMissing, refreshCurrent } =
    useProductDetailState(productKey, t('errors.loadFailed'), scopeUserId);
  const [selectedLogStepKey, setSelectedLogStepKey] = useState<BuildJobStepKey | null>(null);
  const [versionPage, setVersionPage] = useState(1);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [packagingFolder, setPackagingFolder] = useState(false);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [buildProgressDialogOpen, setBuildProgressDialogOpen] = useState(false);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [historyVersion, setHistoryVersion] = useState<ProductVersionItem | null>(null);
  const [historyJobId, setHistoryJobId] = useState<number | null>(null);
  const [historyStepKey, setHistoryStepKey] = useState<BuildJobStepKey | null>(null);
  const [uploadError, setUploadError] = useState<string>();
  const [selectedUploadFile, setSelectedUploadFile] = useState<File | null>(null);
  const [versionToDelete, setVersionToDelete] = useState<ProductVersionItem | null>(null);
  const [confirmingAction, setConfirmingAction] = useState<'version' | null>(null);
  const [pendingVersionAction, setPendingVersionAction] = useState<{
    versionId: number;
    action: 'setDefault' | 'offline' | 'delete';
  } | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const uploadForm = useForm<UploadFormValues>({
    resolver: zodResolver(createUploadFormSchema((key) => tValidation(key))),
    defaultValues: { version: '', title: '', remark: '' },
  });

  function abortActiveUpload(): void {
    const xhr = xhrRef.current;
    if (!xhr) {
      return;
    }
    xhrRef.current = null;
    xhr.abort();
  }

  function resolveApiError(error: unknown, fallback: string): string {
    if (isApiClientError(error)) {
      const fallbackKey = getApiClientErrorFallbackKey(error.code);
      if (fallbackKey) {
        return tCommon(fallbackKey as never);
      }
      return error.message || fallback;
    }
    return error instanceof Error && error.message ? error.message : fallback;
  }

  function resetUploadFormState(): void {
    uploadForm.reset();
    setSelectedUploadFile(null);
    setUploadError(undefined);
    setUploadProgress(0);
    setPackagingFolder(false);
    setUploading(false);
  }

  function cancelUpload(): void {
    const xhr = xhrRef.current;
    if (!xhr) {
      setUploading(false);
      setUploadProgress(0);
      return;
    }
    xhr.abort();
  }
  function closeBuildLogDialog(): void {
    setBuildProgressDialogOpen(false);
    setHistoryDrawerOpen(false);
    setHistoryVersion(null);
    setHistoryJobId(null);
    setHistoryStepKey(null);
  }

  useEffect(() => {
    abortActiveUpload();
    setVersionPage(1);
    setSelectedLogStepKey(null);
    setUploadDialogOpen(false);
    closeBuildLogDialog();
    resetUploadFormState();
  }, [productKey]);


  useEffect(() => {
    return () => {
      abortActiveUpload();
    };
  }, []);
  useEffect(() => {
    if (!activeJob) {
      setSelectedLogStepKey(null);
      return;
    }

    const currentStep = getBuildJobLogStep(activeJob.currentStep);
    if (shouldDisableBuildJobStepSelection(activeJob)) {
      setSelectedLogStepKey(currentStep);
      return;
    }

    if (!selectedLogStepKey || !activeJob.steps.some((step) => step.key === selectedLogStepKey)) {
      setSelectedLogStepKey(currentStep);
    }
  }, [activeJob, selectedLogStepKey]);

  const filteredVersions = useMemo(() => productDetail?.versions ?? [], [productDetail]);
  const totalVersionPages = Math.max(1, Math.ceil(filteredVersions.length / ITEMS_PER_PAGE));

  useEffect(() => {
    setVersionPage((current) => Math.min(current, totalVersionPages));
  }, [totalVersionPages]);

  const currentVersionPage = Math.min(versionPage, totalVersionPages);
  const paginatedVersions = useMemo(() => {
    const startIndex = (currentVersionPage - 1) * ITEMS_PER_PAGE;
    return filteredVersions.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [currentVersionPage, filteredVersions]);

  const historyActiveJob = useMemo(() => {
    if (!historyVersion || historyJobId === null) {
      return null;
    }

    return jobs.find((item) => item.id === historyJobId && item.version === historyVersion.version) ?? null;
  }, [historyJobId, historyVersion, jobs]);

  const historySelectedStep = useMemo(() => {
    if (!historyActiveJob) {
      return null;
    }

    return historyActiveJob.steps.find((step) => step.key === historyStepKey) ?? historyActiveJob.steps[0] ?? null;
  }, [historyActiveJob, historyStepKey]);

  useEffect(() => {
    if (!historyDrawerOpen || !historyActiveJob) {
      return;
    }

    const currentStep = getBuildJobLogStep(historyActiveJob.currentStep);
    if (shouldDisableBuildJobStepSelection(historyActiveJob)) {
      setHistoryStepKey(currentStep);
      return;
    }

    if (!historyStepKey || !historyActiveJob.steps.some((step) => step.key === historyStepKey)) {
      setHistoryStepKey(currentStep);
    }
  }, [historyActiveJob, historyDrawerOpen, historyStepKey]);

  const activeJobLog = useActiveBuildJobLog(activeJobId, activeJob, selectedLogStepKey, scopeUserId);
  const historyJobLog = useHistoryBuildJobLog(historyDrawerOpen, historyActiveJob, historySelectedStep, scopeUserId);

  async function requestAction(
    url: string,
    successText: string,
    options: { versionId: number; action: 'setDefault' | 'offline' | 'delete'; errorText: string },
  ): Promise<boolean> {
    setPendingVersionAction({ versionId: options.versionId, action: options.action });
    try {
      await fetchJson(url, { method: url.includes('/default') || url.includes('/offline') ? 'PATCH' : 'DELETE' });
      toast.success(successText);
      await refreshCurrent();
      return true;
    } catch (error) {
      toast.error(resolveApiError(error, options.errorText));
      return false;
    } finally {
      setPendingVersionAction(null);
    }
  }

  function openBuildHistory(item: ProductVersionItem): void {
    const scopedJobs = jobs.filter((job) => job.version === item.version);
    setHistoryVersion(item);
    setHistoryDrawerOpen(true);

    if (scopedJobs.length) {
      const nextActive = scopedJobs.find((job) => job.id === activeJobId) ?? scopedJobs[0];
      setHistoryJobId(nextActive.id);
      setHistoryStepKey(getBuildJobLogStep(nextActive.currentStep));
      return;
    }

    setHistoryJobId(null);
    setHistoryStepKey(null);
  }

  const uploadVersion = uploadForm.handleSubmit(async (values) => {
    try {
      setUploadError(undefined);
      if (!productKey) {
        setUploadError(t('errors.selectProduct'));
        return;
      }
      if (!selectedUploadFile) {
        setUploadError(t('errors.selectFile'));
        return;
      }

      setUploading(true);
      setUploadProgress(0);
      const formData = new FormData();
      formData.set('productKey', productKey);
      formData.set('version', values.version);
      formData.set('title', values.title ?? '');
      formData.set('remark', values.remark ?? '');
      formData.set('file', selectedUploadFile);
      if (scopeUserId) {
        formData.set('asUserId', scopeUserId);
      }

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhrRef.current = xhr;
        xhr.open('POST', withScopeUserId('/api/versions/upload', scopeUserId));
        xhr.timeout = 10 * 60 * 1000;
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable && event.total > 0) {
            setUploadProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
          }
        };
        xhr.onload = () => {
          try {
            const data = parseApiResponseText<BuildJobItem>(xhr.responseText, xhr.status);
            if (!data) {
              throw new Error(t('errors.uploadFailed'));
            }
            toast.success(t('uploadStarted'));
            activateJob(data);
            setSelectedLogStepKey(getBuildJobLogStep(data.currentStep));
            setUploadDialogOpen(false);
            setBuildProgressDialogOpen(true);
            resetUploadFormState();
            void refreshCurrent().catch(() => toast.error(t('errors.refreshFailed')));
            resolve();
          } catch (error) {
            reject(error);
          }
        };
        xhr.onerror = () => reject(new Error(t('errors.uploadFailed')));
        xhr.onabort = () => reject(new UploadAbortError());
        xhr.ontimeout = () => reject(new Error(t('errors.uploadTimeout')));
        xhr.send(formData);
      });
    } catch (error) {
      if (error instanceof UploadAbortError) {
        setUploadError(undefined);
        return;
      }
      const message = resolveApiError(error, t('errors.uploadFailed'));
      setUploadError(message);
      toast.error(message);
    } finally {
      xhrRef.current = null;
      setUploading(false);
      setUploadProgress(0);
    }
  });

  const selectedStep = activeJob?.steps.find((step) => step.key === selectedLogStepKey) ?? null;
  const terminalContent = resolveBuildJobTerminalContent(activeJob, selectedStep, activeJobLog);
  const historyTerminalContent = resolveBuildJobTerminalContent(historyActiveJob, historySelectedStep, historyJobLog);
  const buildLogDialogOpen = buildProgressDialogOpen || historyDrawerOpen;
  const isActiveBuildLogDialog = buildProgressDialogOpen;
  const buildLogJob = isActiveBuildLogDialog ? activeJob : historyActiveJob;
  const buildLogVersionLabel = isActiveBuildLogDialog ? activeJob?.version ?? null : historyVersion?.version ?? null;
  const buildLogSelectedStepKey = isActiveBuildLogDialog ? selectedLogStepKey : historyStepKey;
  const buildLogSelectedStep = isActiveBuildLogDialog ? selectedStep : historySelectedStep;
  const buildLogTerminalContent = isActiveBuildLogDialog ? terminalContent : historyTerminalContent;
  const buildLogTerminalShowEmptyText = isActiveBuildLogDialog
    ? shouldUseBuildJobTerminalEmptyText(activeJob, selectedStep, activeJobLog)
    : shouldUseBuildJobTerminalEmptyText(historyActiveJob, historySelectedStep, historyJobLog);
  const buildLogStepSelectionInteractive = !shouldDisableBuildJobStepSelection(buildLogJob);
  const buildLogTerminalBadge = isActiveBuildLogDialog
    ? buildLogSelectedStep?.key ?? selectedLogStepKey ?? activeJob?.currentStep ?? 'status'
    : buildLogSelectedStep?.key ?? historyStepKey ?? historyActiveJob?.currentStep ?? 'status';
  const isStaleProductDetail = Boolean(productDetail && productDetail.key !== productKey);
  if (productMissing && !loading) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
        <h2 className="text-2xl font-bold">{t('missingTitle')}</h2>
        <Button type="button" variant="link" onClick={() => router.push(backHref ?? '/admin')}>
          {t('backToList')}
        </Button>
      </div>
    );
  }

  return (
    <>
      <PageShell>
        <PageHeader
          title={productDetail?.name ?? productKey}
          description={<span className="font-mono text-xs">Key: {productDetail?.key ?? productKey}</span>}
          onBack={() => router.push(backHref ?? '/admin')}
          backLabel={t('backToList')}
        />

        {loadError ? (
          <Alert variant="destructive">
            <AlertTitle>{t('loadFailed')}</AlertTitle>
            <AlertDescription className="flex items-center justify-between gap-4">
              <span>{loadError}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loading}
                onClick={() => void refreshCurrent().catch(() => toast.error(t('errors.refreshFailed')))}
              >
                {t('retry')}
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}

        {pollError ? (
          <Alert variant="warning">
            <AlertTitle>{t('pollFailed')}</AlertTitle>
            <AlertDescription className="flex items-center justify-between gap-4">
              <span>{pollError}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loading}
                onClick={() => void refreshCurrent().catch(() => toast.error(t('errors.refreshFailed')))}
              >
                {t('retry')}
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}

        <VersionManagementPanel
          currentPage={currentVersionPage}
          loading={loading}
          showLoadingState={loading && (!productDetail || productDetail.key !== productKey)}
          totalPages={totalVersionPages}
          totalVersions={filteredVersions.length}
          versions={paginatedVersions}
          pendingVersionId={pendingVersionAction?.versionId ?? null}
          actionsDisabled={isStaleProductDetail}
          onDelete={setVersionToDelete}
          onDownload={(item) => triggerVersionDownload(item.id, scopeUserId)}
          onHistory={openBuildHistory}
          onNextPage={() => setVersionPage((current) => Math.min(totalVersionPages, current + 1))}
          onOffline={(item) =>
            void requestAction(withScopeUserId(`/api/versions/${item.id}/offline`, scopeUserId), t('offlineSuccess'), {
              versionId: item.id,
              action: 'offline',
              errorText: t('errors.offlineFailed'),
            })
          }
          onPreviousPage={() => setVersionPage((current) => Math.max(1, current - 1))}
          onSetDefault={(item) =>
            void requestAction(withScopeUserId(`/api/versions/${item.id}/default`, scopeUserId), t('defaultUpdated'), {
              versionId: item.id,
              action: 'setDefault',
              errorText: t('errors.defaultFailed'),
            })
          }
          onUploadVersion={() => setUploadDialogOpen(true)}
        />
      </PageShell>

      <UploadVersionDialog
        open={uploadDialogOpen}
        onOpenChange={(open) => {
          if (!open && (uploading || packagingFolder)) {
            return;
          }
          setUploadDialogOpen(open);
          if (!open) {
            resetUploadFormState();
          }
        }}
        form={uploadForm}
        selectedUploadFile={selectedUploadFile}
        uploadError={uploadError}
        uploading={uploading}
        uploadProgress={uploadProgress}
        packagingFolder={packagingFolder}
        onPackagingChange={setPackagingFolder}
        onCancelUpload={cancelUpload}
        onCancel={() => {
          if (!uploading && !packagingFolder) {
            setUploadDialogOpen(false);
            resetUploadFormState();
          }
        }}
        onFileChange={(file) => {
          setSelectedUploadFile(file);
          if (uploadError) {
            setUploadError(undefined);
          }
        }}
        onSubmit={uploadVersion}
      />

      <BuildHistoryDrawer
        open={buildLogDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            closeBuildLogDialog();
          }
        }}
        versionLabel={buildLogVersionLabel}
        activeJob={buildLogJob}
        stepSelectionInteractive={buildLogStepSelectionInteractive}
        selectedLogStepKey={buildLogSelectedStepKey}
        terminalBadge={buildLogTerminalBadge}
        terminalContent={buildLogTerminalContent}
        terminalSessionKey={getBuildJobTerminalSessionKey(buildLogJob?.id, buildLogSelectedStepKey)}
        terminalShowEmptyText={buildLogTerminalShowEmptyText}
        onSelectStep={(stepKey) => {
          if (isActiveBuildLogDialog) {
            if (activeJob && shouldDisableBuildJobStepSelection(activeJob)) {
              return;
            }
            setSelectedLogStepKey(stepKey);
            return;
          }

          if (historyActiveJob && shouldDisableBuildJobStepSelection(historyActiveJob)) {
            return;
          }
          setHistoryStepKey(stepKey);
        }}
      />

      <ConfirmDialog
        open={Boolean(versionToDelete)}
        onOpenChange={(open) => !open && setVersionToDelete(null)}
        title={versionToDelete ? t('deleteVersionTitleWithName', { version: versionToDelete.version }) : t('deleteVersionTitle')}
        description={t('deleteVersionDescription')}
        confirmLabel={t('deleteConfirm')}
        confirmVariant="destructive"
        pending={confirmingAction === 'version' || pendingVersionAction?.action === 'delete'}
        onConfirm={async () => {
          if (!versionToDelete) {
            return;
          }

          setConfirmingAction('version');
          try {
            const succeeded = await requestAction(
              withScopeUserId(`/api/versions/${versionToDelete.id}`, scopeUserId),
              t('deleteSuccess'),
              { versionId: versionToDelete.id, action: 'delete', errorText: t('errors.deleteFailed') },
            );
            if (succeeded) {
              setVersionToDelete(null);
            }
          } finally {
            setConfirmingAction(null);
          }
        }}
      />
    </>
  );
}
