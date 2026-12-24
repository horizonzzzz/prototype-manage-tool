'use client';

import { useId, useState } from 'react';
import { FileArchive, UploadCloud, X } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type FileDropzoneProps = {
  file: File | null;
  onFileChange: (file: File | null) => void;
  accept?: string;
  helperText?: string;
  disabled?: boolean;
};

export function FileDropzone({
  file,
  onFileChange,
  accept = '.zip',
  helperText,
  disabled = false,
}: FileDropzoneProps) {
  const t = useTranslations('fileDropzone');
  const inputId = useId();
  const [isDragging, setIsDragging] = useState(false);
  const resolvedHelperText = helperText ?? t('helperText');

  return (
    <div className="space-y-3">
      <label
        htmlFor={inputId}
        className={cn(
          'group flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/30 px-6 py-9 text-center transition-colors hover:border-foreground/40 hover:bg-muted/50',
          isDragging && 'border-primary bg-muted/60',
          disabled && 'pointer-events-none opacity-60',
        )}
        onDragEnter={() => setIsDragging(true)}
        onDragLeave={() => setIsDragging(false)}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          const nextFile = event.dataTransfer.files[0] ?? null;
          onFileChange(nextFile);
        }}
      >
        <input
          id={inputId}
          type="file"
          accept={accept}
          className="sr-only"
          disabled={disabled}
          onChange={(event) => {
            onFileChange(event.target.files?.[0] ?? null);
          }}
        />
        <div className="mb-3 inline-flex size-11 items-center justify-center rounded-lg border border-border bg-background text-foreground">
          <UploadCloud className="size-5" />
        </div>
        <div className="text-sm font-medium text-foreground">{t('prompt')}</div>
        <div className="mt-1.5 max-w-xl text-xs leading-5 text-muted-foreground">{resolvedHelperText}</div>
      </label>

      {file ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-foreground">
              <FileArchive className="size-4" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-foreground">{file.name}</div>
              <div className="text-xs text-muted-foreground tabular-nums">{Math.max(1, Math.round(file.size / 1024))} KB</div>
            </div>
          </div>
          <Button type="button" variant="ghost" size="icon-sm" onClick={() => onFileChange(null)}>
            <X />
            <span className="sr-only">{t('remove')}</span>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
