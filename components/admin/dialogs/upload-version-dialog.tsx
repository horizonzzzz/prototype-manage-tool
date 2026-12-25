'use client';

import type { FormEventHandler } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslations } from 'next-intl';

import { UploadVersionForm } from '@/components/admin/forms/upload-version-form';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { UploadFormValues } from '@/components/admin/forms/form-schemas';

type UploadVersionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: UseFormReturn<UploadFormValues>;
  selectedUploadFile: File | null;
  uploadError?: string;
  uploading: boolean;
  uploadProgress: number;
  packagingFolder: boolean;
  onPackagingChange: (busy: boolean) => void;
  onCancelUpload: () => void;
  onCancel: () => void;
  onFileChange: (file: File | null) => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
};

export function UploadVersionDialog({
  open,
  onOpenChange,
  form,
  selectedUploadFile,
  uploadError,
  uploading,
  uploadProgress,
  packagingFolder,
  onPackagingChange,
  onCancelUpload,
  onCancel,
  onFileChange,
  onSubmit,
}: UploadVersionDialogProps) {
  const t = useTranslations('admin.uploadVersionDialog');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onInteractOutside={(event) => (uploading || packagingFolder) && event.preventDefault()} onEscapeKeyDown={(event) => (uploading || packagingFolder) && event.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto pr-1">
          <UploadVersionForm
            form={form}
            selectedUploadFile={selectedUploadFile}
            uploadError={uploadError}
            uploading={uploading}
            uploadProgress={uploadProgress}
            packagingFolder={packagingFolder}
            onPackagingChange={onPackagingChange}
            onCancelUpload={onCancelUpload}
            onCancel={onCancel}
            onFileChange={onFileChange}
            onSubmit={onSubmit}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
