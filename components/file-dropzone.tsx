'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { FileArchive, FolderUp, Loader2, UploadCloud, X } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  collectEntriesFromDirectoryEntry,
  collectEntriesFromFileList,
  DEFAULT_UPLOAD_MAX_BYTES,
  FolderUploadError,
  type FolderZipProgress,
  isZipFileName,
  packageFolderEntriesToZip,
  resolveDropSelection,
} from '@/lib/ui/folder-upload';
import { cn } from '@/lib/utils';

type FolderMetadata = {
  file: File;
  folderName: string;
  fileCount: number;
  skippedCount: number;
};

type FileDropzoneProps = {
  file: File | null;
  onFileChange: (file: File | null) => void;
  accept?: string;
  helperText?: string;
  disabled?: boolean;
  maxBytes?: number;
  onBusyChange?: (busy: boolean) => void;
};

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function FileDropzone({
  file,
  onFileChange,
  accept = '.zip',
  helperText,
  disabled = false,
  maxBytes = DEFAULT_UPLOAD_MAX_BYTES,
  onBusyChange,
}: FileDropzoneProps) {
  const t = useTranslations('fileDropzone');
  const zipInputId = useId();
  const folderInputId = useId();
  const zipInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const operationIdRef = useRef(0);
  const packagingAbortRef = useRef<AbortController | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isPackaging, setIsPackaging] = useState(false);
  const [packagingProgress, setPackagingProgress] = useState<FolderZipProgress | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [folderMeta, setFolderMeta] = useState<FolderMetadata | null>(null);

  const resolvedHelperText = helperText ?? t('helperText');
  const interactionDisabled = disabled || isPackaging;
  const activeFolderMeta = file && folderMeta?.file === file ? folderMeta : null;

  useEffect(() => {
    onBusyChange?.(isPackaging);
  }, [isPackaging, onBusyChange]);

  useEffect(() => {
    return () => {
      operationIdRef.current += 1;
      packagingAbortRef.current?.abort();
      packagingAbortRef.current = null;
    };
  }, []);

  function resolveFolderErrorMessage(error: unknown): string {
    if (error instanceof FolderUploadError) {
      switch (error.code) {
        case 'multiple_items':
          return t('errors.multipleItems');
        case 'unsupported_file':
          return t('errors.unsupportedFile');
        case 'empty_folder':
          return t('errors.emptyFolder');
        case 'no_uploadable_files':
          return t('errors.noUploadableFiles');
        case 'too_many_files':
          return t('errors.tooManyFiles', { maxFiles: error.detail?.maxFiles ?? 10000 });
        case 'max_depth_exceeded':
          return t('errors.maxDepthExceeded', { maxDepth: error.detail?.maxDepth ?? 32 });
        case 'exceeds_max_size':
          return t('errors.exceedsMaxSize', { maxMb: error.detail?.maxMb ?? Math.round(maxBytes / (1024 * 1024)) });
        case 'aborted':
          return t('errors.cancelled');
        case 'read_failed':
          return t('errors.readFailed');
      }
    }

    return t('errors.readFailed');
  }

  function abortPackaging() {
    packagingAbortRef.current?.abort();
    packagingAbortRef.current = null;
  }

  function clearSelection() {
    operationIdRef.current += 1;
    abortPackaging();
    setIsPackaging(false);
    setPackagingProgress(null);
    setLocalError(null);
    setFolderMeta(null);
    onFileChange(null);
  }

  function handleZipSelected(nextFile: File | null) {
    operationIdRef.current += 1;
    abortPackaging();
    setIsPackaging(false);
    setPackagingProgress(null);
    setFolderMeta(null);

    if (!nextFile) {
      setLocalError(null);
      onFileChange(null);
      return;
    }

    if (!isZipFileName(nextFile.name)) {
      setLocalError(t('errors.unsupportedFile'));
      return;
    }

    if (nextFile.size > maxBytes) {
      setLocalError(t('errors.exceedsMaxSize', { maxMb: Math.round(maxBytes / (1024 * 1024)) }));
      return;
    }

    setLocalError(null);
    onFileChange(nextFile);
  }


  async function runFolderPackaging(
    task: () => Promise<{
      entries: ReturnType<typeof collectEntriesFromFileList>;
      folderName?: string;
      initialSkippedCount?: number;
    }>,
  ) {
    const operationId = operationIdRef.current + 1;
    operationIdRef.current = operationId;
    abortPackaging();
    const controller = new AbortController();
    packagingAbortRef.current = controller;
    setLocalError(null);
    setIsPackaging(true);
    setPackagingProgress(null);

    try {
      const { entries, folderName, initialSkippedCount } = await task();
      if (operationIdRef.current !== operationId) {
        return;
      }
      const result = await packageFolderEntriesToZip(entries, {
        folderName,
        maxBytes,
        initialSkippedCount,
        signal: controller.signal,
        onProgress: (progress) => {
          if (operationIdRef.current === operationId) {
            setPackagingProgress(progress);
          }
        },
      });

      if (operationIdRef.current !== operationId) {
        return;
      }

      setFolderMeta({
        file: result.zipFile,
        folderName: result.folderName,
        fileCount: result.fileCount,
        skippedCount: result.skippedCount,
      });
      onFileChange(result.zipFile);
    } catch (error) {
      if (operationIdRef.current !== operationId) {
        return;
      }

      if (error instanceof FolderUploadError && error.code === 'aborted') {
        return;
      }

      setLocalError(resolveFolderErrorMessage(error));
    } finally {
      if (operationIdRef.current === operationId) {
        if (packagingAbortRef.current === controller) {
          packagingAbortRef.current = null;
        }
        setIsPackaging(false);
        setPackagingProgress(null);
      }
    }
  }

  function cancelPackaging() {
    operationIdRef.current += 1;
    abortPackaging();
    setIsPackaging(false);
    setPackagingProgress(null);
    setLocalError(null);
  }

  let packagingStatusText: string | null = null;
  if (packagingProgress?.phase === 'reading') {
    packagingStatusText = t('packagingReading', {
      completed: formatFileSize(packagingProgress.completed),
      total: formatFileSize(packagingProgress.total),
    });
  } else if (packagingProgress?.phase === 'compressing') {
    packagingStatusText = t('packagingCompressing');
  }

  return (
    <div className="space-y-3">
      <div
        className={cn(
          'flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/30 px-6 py-8 text-center transition-colors',
          !interactionDisabled && 'hover:border-foreground/40 hover:bg-muted/50',
          isDragging && 'border-primary bg-muted/60',
          disabled && 'pointer-events-none opacity-60',
          isPackaging && 'opacity-80',
        )}
        onDragEnter={(event) => {
          event.preventDefault();
          if (!interactionDisabled) {
            setIsDragging(true);
          }
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setIsDragging(false);
          }
        }}
        onDragOver={(event) => {
          event.preventDefault();
          if (!interactionDisabled) {
            setIsDragging(true);
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          if (interactionDisabled) {
            return;
          }

          let selection;
          try {
            selection = resolveDropSelection(event.dataTransfer);
          } catch (error) {
            setLocalError(resolveFolderErrorMessage(error));
            return;
          }

          if (selection.kind === 'empty') {
            return;
          }

          if (selection.kind === 'zip') {
            handleZipSelected(selection.file);
            return;
          }

          void runFolderPackaging(async () => {
            const collected = await collectEntriesFromDirectoryEntry(selection.entry);
            return {
              entries: collected.entries,
              folderName: collected.folderName,
              initialSkippedCount: collected.skippedCount,
            };
          });
        }}
      >
        <input
          ref={zipInputRef}
          id={zipInputId}
          type="file"
          accept={accept}
          className="sr-only"
          disabled={interactionDisabled}
          onChange={(event) => {
            const nextFile = event.target.files?.[0] ?? null;
            event.target.value = '';
            handleZipSelected(nextFile);
          }}
        />
        <input
          ref={folderInputRef}
          id={folderInputId}
          type="file"
          multiple
          className="sr-only"
          disabled={interactionDisabled}
          // webkitdirectory 在 React JSX 类型定义中未内置，通过属性展开传递给 DOM。
          {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
          onChange={(event) => {
            const files = event.target.files ? Array.from(event.target.files) : [];
            event.target.value = '';
            if (files.length === 0) {
              return;
            }

            void runFolderPackaging(async () => ({
              entries: collectEntriesFromFileList(files),
            }));
          }}
        />

        <div className="mb-3 inline-flex size-11 items-center justify-center rounded-lg border border-border bg-background text-foreground">
          {isPackaging ? <Loader2 className="size-5 animate-spin" /> : <UploadCloud className="size-5" />}
        </div>
        <div className="text-sm font-medium text-foreground">
          {isPackaging ? t('packaging') : t('prompt')}
        </div>
        <div className="mt-1.5 max-w-xl text-xs leading-5 text-muted-foreground">
          {isPackaging && packagingStatusText ? <span className="tabular-nums">{packagingStatusText}</span> : resolvedHelperText}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {isPackaging ? (
            <Button type="button" variant="outline" size="sm" onClick={cancelPackaging}>
              <X />
              {t('cancelPackaging')}
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={interactionDisabled}
                onClick={() => zipInputRef.current?.click()}
              >
                <FileArchive />
                {t('selectZip')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={interactionDisabled}
                onClick={() => folderInputRef.current?.click()}
              >
                <FolderUp />
                {t('selectFolder')}
              </Button>
            </>
          )}
        </div>
      </div>

      {localError ? (
        <Alert variant="destructive">
          <AlertDescription>{localError}</AlertDescription>
        </Alert>
      ) : null}

      {file ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-foreground">
              <FileArchive className="size-4" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-foreground">
                {activeFolderMeta
                  ? t('folderSummary', {
                      folderName: activeFolderMeta.folderName,
                      fileCount: activeFolderMeta.fileCount,
                      zipName: file.name,
                    })
                  : file.name}
              </div>
              <div className="text-xs text-muted-foreground tabular-nums">
                {formatFileSize(file.size)}
                {activeFolderMeta && activeFolderMeta.skippedCount > 0
                  ? ` · ${t('folderSkippedHint', { skippedCount: activeFolderMeta.skippedCount })}`
                  : null}
              </div>
            </div>
          </div>
          <Button type="button" variant="ghost" size="icon-sm" disabled={interactionDisabled} onClick={clearSelection}>
            <X />
            <span className="sr-only">{t('remove')}</span>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
