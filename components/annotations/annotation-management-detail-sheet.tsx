'use client';

import { useEffect, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Link2,
  MapPin,
  MessageSquare,
  Monitor,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Tablet,
  Trash2,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { AnnotationMarkdown } from '@/components/annotations/annotation-markdown';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Link } from '@/i18n/navigation';
import {
  ANNOTATION_CATEGORIES,
  type AnnotationCategory,
  type AnnotationDeviceMode,
} from '@/lib/domain/annotation';
import type { AnnotationItem, AnnotationReplyItem } from '@/lib/types';
import { copyAnnotationLink } from '@/lib/ui/annotation-client';
import {
  buildLocateInPrototypeHref,
  createManagedAnnotationReply,
  deleteManagedAnnotation,
  deleteManagedAnnotationReply,
  updateManagedAnnotation,
  updateManagedAnnotationReply,
} from '@/lib/ui/annotation-management-client';
import { isApiClientError } from '@/lib/ui/api-client';
import { formatDateTime } from '@/lib/ui/format';
import { cn } from '@/lib/utils';

type AnnotationManagementDetailSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productKey: string;
  version: string;
  shareUrl: string | null;
  isReadOnlyArchive: boolean;
  annotation: AnnotationItem | null;
  onChanged: (updated?: AnnotationItem) => Promise<void> | void;
  onDeleted: (annotationId: string) => Promise<void> | void;
};

function getInitial(name: string) {
  const trimmed = name.trim();
  return trimmed ? Array.from(trimmed)[0]!.toUpperCase() : '?';
}

function formatCompactDateTime(value: string): string {
  return formatDateTime(value).replace(/:\d{2}$/, '');
}

function buildAuthorMeta(roleLabel: string | null, identityLabel: string | null): string | null {
  const parts = [roleLabel, identityLabel].filter((item): item is string => Boolean(item));
  return parts.length > 0 ? parts.join(' · ') : null;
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

type ReplyItemRowProps = {
  productKey: string;
  reply: AnnotationReplyItem;
  isReadOnlyArchive: boolean;
  onUpdated: (reply: AnnotationReplyItem) => Promise<void> | void;
  onDeleted: (replyId: string) => Promise<void> | void;
};

function ReplyItemRow({ productKey, reply, isReadOnlyArchive, onUpdated, onDeleted }: ReplyItemRowProps) {
  const t = useTranslations('annotationManagement.detail');
  const tToast = useTranslations('annotationManagement.toast');
  const tRoles = useTranslations('annotations.roles');
  const tTable = useTranslations('annotationManagement.table');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(reply.content);
  const [busy, setBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  useEffect(() => {
    setDraft(reply.content);
    setEditing(false);
  }, [reply.id, reply.content]);

  const handleSave = async () => {
    const trimmed = draft.trim();
    if (!trimmed || busy) return;

    setBusy(true);
    try {
      const updated = await updateManagedAnnotationReply(productKey, reply.id, { content: trimmed });
      toast.success(tToast('replyUpdated'));
      setEditing(false);
      await onUpdated(updated);
    } catch (error) {
      toast.error(isApiClientError(error) ? error.message : tToast('replyUpdateFailed'));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await deleteManagedAnnotationReply(productKey, reply.id);
      toast.success(tToast('replyDeleted'));
      setDeleteOpen(false);
      await onDeleted(reply.id);
    } catch (error) {
      toast.error(isApiClientError(error) ? error.message : tToast('replyDeleteFailed'));
    } finally {
      setBusy(false);
    }
  };

  const replyAuthorMeta = buildAuthorMeta(
    reply.authorRoleTag ? tRoles(reply.authorRoleTag) : null,
    reply.isGuest ? tTable('authorGuest') : reply.isOwner ? tTable('authorOwner') : null,
  );

  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Avatar className="size-5 shrink-0">
            <AvatarImage src={reply.authorAvatar ?? undefined} alt={reply.authorName} />
            <AvatarFallback className="text-[10px]">{getInitial(reply.authorName)}</AvatarFallback>
          </Avatar>
          <span className="truncate text-xs font-medium text-foreground">{reply.authorName}</span>
          {replyAuthorMeta ? (
            <span className="truncate text-[11px] text-muted-foreground">{replyAuthorMeta}</span>
          ) : null}
        </div>
        <span
          className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground"
          title={formatDateTime(reply.createdAt)}
        >
          {formatCompactDateTime(reply.createdAt)}
        </span>
      </div>

      {editing && !isReadOnlyArchive ? (
        <div className="mt-2 space-y-2">
          <textarea
            value={draft}
            rows={3}
            maxLength={5000}
            className="w-full resize-y rounded-lg border border-input bg-background px-2.5 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                void handleSave();
              }
            }}
          />
          <div className="flex items-center justify-end gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setDraft(reply.content);
                setEditing(false);
              }}
            >
              {t('replyCancel')}
            </Button>
            <Button type="button" size="xs" disabled={busy || !draft.trim()} onClick={() => void handleSave()}>
              {t('replySave')}
            </Button>
          </div>
        </div>
      ) : (
        <AnnotationMarkdown content={reply.content} className="mt-2 text-xs" />
      )}

      {!isReadOnlyArchive && !editing && (reply.canEdit || reply.canDelete) ? (
        <div className="mt-2 flex items-center gap-1 border-t border-border/60 pt-2">
          {reply.canEdit ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => {
                setDraft(reply.content);
                setEditing(true);
              }}
            >
              <Pencil className="size-3" aria-hidden="true" />
              {t('replyEdit')}
            </Button>
          ) : null}
          {reply.canDelete ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="text-destructive hover:text-destructive"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 className="size-3" aria-hidden="true" />
              {t('replyDelete')}
            </Button>
          ) : null}
        </div>
      ) : null}

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t('replyDeleteTitle')}
        description={t('replyDeleteDescription')}
        confirmLabel={t('replyDelete')}
        confirmVariant="destructive"
        pending={busy}
        onConfirm={handleDelete}
      />
    </div>
  );
}

export function AnnotationManagementDetailSheet({
  open,
  onOpenChange,
  productKey,
  version,
  shareUrl,
  isReadOnlyArchive,
  annotation,
  onChanged,
  onDeleted,
}: AnnotationManagementDetailSheetProps) {
  const t = useTranslations('annotationManagement.detail');
  const tTable = useTranslations('annotationManagement.table');
  const tDevices = useTranslations('annotationManagement.devices');
  const tDelete = useTranslations('annotationManagement.deleteDialog');
  const tToast = useTranslations('annotationManagement.toast');
  const tCategories = useTranslations('annotations.categories');
  const tRoles = useTranslations('annotations.roles');
  const locale = useLocale();

  const [editing, setEditing] = useState(false);
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<AnnotationCategory>('general');
  const [busy, setBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [replyDraft, setReplyDraft] = useState('');
  const [replySubmitting, setReplySubmitting] = useState(false);

  useEffect(() => {
    setEditing(false);
    setDeleteOpen(false);
    setReplyDraft('');
    if (annotation) {
      setEditContent(annotation.content);
      setEditCategory(annotation.category);
    }
  }, [annotation?.id]);

  const isOwnerNote = annotation?.kind === 'owner_note';
  const isResolved = annotation?.status === 'resolved';
  const annotationAuthorMeta = annotation
    ? buildAuthorMeta(
        annotation.authorRoleTag ? tRoles(annotation.authorRoleTag) : null,
        annotation.isGuest ? tTable('authorGuest') : annotation.isOwner ? tTable('authorOwner') : null,
      )
    : null;
  const hasSecondaryActions = Boolean(
    annotation &&
      ((!isReadOnlyArchive && annotation.permissions.canEdit && !editing) ||
        (!isReadOnlyArchive && annotation.permissions.canToggleKind) ||
        shareUrl ||
        (!isReadOnlyArchive && annotation.permissions.canDelete)),
  );

  const handleSaveEdit = async () => {
    if (!annotation || busy || isReadOnlyArchive) return;
    const trimmed = editContent.trim();
    if (!trimmed) return;

    setBusy(true);
    try {
      const updated = await updateManagedAnnotation(productKey, annotation.id, {
        content: trimmed,
        category: editCategory,
      });
      toast.success(tToast('updated'));
      setEditing(false);
      await onChanged(updated);
    } catch (error) {
      toast.error(isApiClientError(error) ? error.message : tToast('updateFailed'));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!annotation || busy || isReadOnlyArchive) return;
    const nextStatus = isResolved ? 'open' : 'resolved';

    setBusy(true);
    try {
      const updated = await updateManagedAnnotation(productKey, annotation.id, { status: nextStatus });
      toast.success(nextStatus === 'resolved' ? tToast('resolved') : tToast('reopened'));
      await onChanged(updated);
    } catch (error) {
      toast.error(isApiClientError(error) ? error.message : tToast('updateFailed'));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleKind = async () => {
    if (!annotation || busy || isReadOnlyArchive) return;
    const nextKind = isOwnerNote ? 'comment' : 'owner_note';

    setBusy(true);
    try {
      const updated = await updateManagedAnnotation(productKey, annotation.id, { kind: nextKind });
      toast.success(tToast('updated'));
      await onChanged(updated);
    } catch (error) {
      toast.error(isApiClientError(error) ? error.message : tToast('updateFailed'));
    } finally {
      setBusy(false);
    }
  };

  const handleCopyLink = async () => {
    if (!annotation || !shareUrl) return;
    const copied = await copyAnnotationLink(window.location.origin, shareUrl, annotation.id, locale);
    if (copied) {
      toast.success(tToast('linkCopied'));
    } else {
      toast.error(tToast('copyFailed'));
    }
  };

  const handleDelete = async () => {
    if (!annotation || busy || isReadOnlyArchive) return;

    setBusy(true);
    try {
      await deleteManagedAnnotation(productKey, annotation.id);
      toast.success(tToast('deleted'));
      setDeleteOpen(false);
      onOpenChange(false);
      await onDeleted(annotation.id);
    } catch (error) {
      toast.error(isApiClientError(error) ? error.message : tToast('deleteFailed'));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateReply = async () => {
    if (!annotation || replySubmitting || isReadOnlyArchive) return;
    const trimmed = replyDraft.trim();
    if (!trimmed) return;

    setReplySubmitting(true);
    try {
      const created = await createManagedAnnotationReply(productKey, annotation.id, { content: trimmed });
      setReplyDraft('');
      toast.success(tToast('replyCreated'));
      await onChanged({
        ...annotation,
        replies: [...annotation.replies, created],
      });
    } catch (error) {
      toast.error(isApiClientError(error) ? error.message : tToast('replyCreateFailed'));
    } finally {
      setReplySubmitting(false);
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"
        >
          {annotation ? (
            <>
              <SheetHeader className="border-b border-border px-5 py-4 pr-12">
                <div className="flex flex-wrap items-center gap-2">
                  <SheetTitle className="font-mono text-base font-semibold tabular-nums text-foreground">
                    #{annotation.number}
                  </SheetTitle>
                  <Badge variant={isResolved ? 'success' : 'info'}>
                    {isResolved ? tTable('statusResolved') : tTable('statusOpen')}
                  </Badge>
                  {isOwnerNote ? <Badge variant="warning">{tTable('kindOwnerNote')}</Badge> : null}
                  <span className="text-xs text-muted-foreground">
                    {tCategories(annotation.category)}
                  </span>
                </div>
                <SheetDescription className="sr-only">{t('description')}</SheetDescription>

                <div className="mt-2 flex items-center gap-2">
                  <Avatar className="size-5 shrink-0">
                    <AvatarImage src={annotation.authorAvatar ?? undefined} alt={annotation.authorName} />
                    <AvatarFallback className="text-[10px]">{getInitial(annotation.authorName)}</AvatarFallback>
                  </Avatar>
                  <span className="truncate text-xs font-medium text-foreground">{annotation.authorName}</span>
                  {annotationAuthorMeta ? (
                    <span className="truncate text-xs text-muted-foreground">{annotationAuthorMeta}</span>
                  ) : null}
                  <span
                    className="ml-auto shrink-0 font-mono text-xs tabular-nums text-muted-foreground"
                    title={formatDateTime(annotation.createdAt)}
                  >
                    {formatCompactDateTime(annotation.createdAt)}
                  </span>
                </div>
              </SheetHeader>

              <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
                {isReadOnlyArchive ? (
                  <Alert variant="warning" className="flex items-start gap-2.5 px-3.5 py-2.5">
                    <Archive className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <AlertDescription className="mt-0 text-xs">{t('readOnlyNotice')}</AlertDescription>
                  </Alert>
                ) : null}

                {(!isReadOnlyArchive && (version || annotation.permissions.canResolve)) ||
                hasSecondaryActions ? (
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {!isReadOnlyArchive && annotation.permissions.canResolve ? (
                        <Button
                          type="button"
                          variant={isResolved ? 'outline' : 'default'}
                          size="sm"
                          disabled={busy}
                          onClick={() => void handleToggleStatus()}
                        >
                          {isResolved ? (
                            <RotateCcw className="size-3.5" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="size-3.5" aria-hidden="true" />
                          )}
                          {isResolved ? t('reopen') : t('resolve')}
                        </Button>
                      ) : null}

                      {!isReadOnlyArchive && version ? (
                        <Button asChild variant="outline" size="sm">
                          <Link href={buildLocateInPrototypeHref(productKey, version, annotation.id)}>
                            <MapPin className="size-3.5" aria-hidden="true" />
                            {t('locateInPrototype')}
                          </Link>
                        </Button>
                      ) : null}
                    </div>

                    {hasSecondaryActions ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-sm"
                            disabled={busy}
                            aria-label={tTable('moreActions')}
                          >
                            <MoreHorizontal className="size-4" aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {!isReadOnlyArchive && annotation.permissions.canEdit && !editing ? (
                            <DropdownMenuItem
                              onSelect={() => {
                                setEditContent(annotation.content);
                                setEditCategory(annotation.category);
                                setEditing(true);
                              }}
                            >
                              <Pencil className="mr-2 size-3.5" aria-hidden="true" />
                              {t('edit')}
                            </DropdownMenuItem>
                          ) : null}

                          {!isReadOnlyArchive && annotation.permissions.canToggleKind ? (
                            <DropdownMenuItem onSelect={() => void handleToggleKind()}>
                              <RefreshCw className="mr-2 size-3.5" aria-hidden="true" />
                              {isOwnerNote ? t('toComment') : t('toOwnerNote')}
                            </DropdownMenuItem>
                          ) : null}

                          {shareUrl ? (
                            <DropdownMenuItem onSelect={() => void handleCopyLink()}>
                              <Link2 className="mr-2 size-3.5" aria-hidden="true" />
                              {t('copyLink')}
                            </DropdownMenuItem>
                          ) : null}

                          {!isReadOnlyArchive && annotation.permissions.canDelete ? (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onSelect={() => setDeleteOpen(true)}
                              >
                                <Trash2 className="mr-2 size-3.5" aria-hidden="true" />
                                {t('delete')}
                              </DropdownMenuItem>
                            </>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                  </div>
                ) : null}

                <section
                  className={cn(
                    'rounded-xl border p-4',
                    isOwnerNote ? 'border-warning-border bg-warning-muted/25' : 'border-border bg-card',
                  )}
                >
                  {editing && !isReadOnlyArchive ? (
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-muted-foreground">{t('categoryLabel')}</label>
                        <Select
                          value={editCategory}
                          onValueChange={(value) => setEditCategory(value as AnnotationCategory)}
                        >
                          <SelectTrigger className="w-full sm:w-48">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {ANNOTATION_CATEGORIES.map((cat) => (
                              <SelectItem key={cat} value={cat}>
                                {tCategories(cat)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-muted-foreground">{t('contentLabel')}</label>
                        <textarea
                          value={editContent}
                          rows={5}
                          maxLength={5000}
                          placeholder={t('contentPlaceholder')}
                          className="w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                          onChange={(event) => setEditContent(event.target.value)}
                        />
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => {
                            setEditContent(annotation.content);
                            setEditCategory(annotation.category);
                            setEditing(false);
                          }}
                        >
                          {t('cancel')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={busy || !editContent.trim()}
                          onClick={() => void handleSaveEdit()}
                        >
                          {busy ? t('saving') : t('save')}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <AnnotationMarkdown content={annotation.content} />
                  )}

                  {isResolved ? (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-lg border border-success-border bg-success-muted/60 px-2.5 py-1.5 text-xs text-success">
                      <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {annotation.resolvedByIsGuest
                          ? t('resolvedBannerGuest', { name: annotation.resolvedByName ?? '—' })
                          : t('resolvedBanner', { name: annotation.resolvedByName ?? '—' })}
                      </span>
                      {annotation.resolvedAt ? (
                        <span
                          className="ml-auto font-mono text-[11px] tabular-nums opacity-85"
                          title={formatDateTime(annotation.resolvedAt)}
                        >
                          {formatCompactDateTime(annotation.resolvedAt)}
                        </span>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border/70 pt-3 text-xs text-muted-foreground">
                    <span className="break-all font-mono text-foreground/80">{annotation.pagePath}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <DeviceIcon device={annotation.deviceMode} className="size-3" />
                      <span>{tDevices(annotation.deviceMode)}</span>
                      <span className="font-mono tabular-nums">
                        {annotation.viewportWidth}×{annotation.viewportHeight}
                      </span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className="inline-flex min-w-0 max-w-full items-center gap-1"
                      title={annotation.elementText ?? undefined}
                    >
                      <span className="shrink-0 font-mono text-[11px] text-foreground/80">
                        &lt;{annotation.elementTag}&gt;
                      </span>
                      {annotation.elementText ? (
                        <span className="truncate">{annotation.elementText}</span>
                      ) : null}
                    </span>
                  </div>
                </section>

                <section className="space-y-3">
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <MessageSquare className="size-4 text-muted-foreground" aria-hidden="true" />
                    <span className="tabular-nums">{t('repliesTitle', { count: annotation.replies.length })}</span>
                  </div>

                  {annotation.replies.length > 0 ? (
                    <div className="space-y-2.5">
                      {annotation.replies.map((reply) => (
                        <ReplyItemRow
                          key={reply.id}
                          productKey={productKey}
                          reply={reply}
                          isReadOnlyArchive={isReadOnlyArchive}
                          onUpdated={(updatedReply) =>
                            onChanged({
                              ...annotation,
                              replies: annotation.replies.map((item) =>
                                item.id === updatedReply.id ? updatedReply : item,
                              ),
                            })
                          }
                          onDeleted={(deletedReplyId) =>
                            onChanged({
                              ...annotation,
                              replies: annotation.replies.filter((item) => item.id !== deletedReplyId),
                            })
                          }
                        />
                      ))}
                    </div>
                  ) : isReadOnlyArchive ? (
                    <p className="text-xs text-muted-foreground">{t('repliesEmpty')}</p>
                  ) : null}

                  {!isReadOnlyArchive ? (
                    <div className="rounded-xl border border-border bg-muted/20 p-3">
                      <textarea
                        value={replyDraft}
                        rows={3}
                        maxLength={5000}
                        placeholder={t('replyPlaceholder')}
                        className="w-full resize-y rounded-lg border border-input bg-background px-2.5 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                        onChange={(event) => setReplyDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                            event.preventDefault();
                            void handleCreateReply();
                          }
                        }}
                      />
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-muted-foreground">{t('replyShortcut')}</span>
                        <Button
                          type="button"
                          size="sm"
                          disabled={replySubmitting || !replyDraft.trim()}
                          onClick={() => void handleCreateReply()}
                        >
                          {replySubmitting ? t('replySubmitting') : t('replySubmit')}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </section>
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={tDelete('title')}
        description={tDelete('description')}
        confirmLabel={tDelete('confirm')}
        confirmVariant="destructive"
        pending={busy}
        onConfirm={handleDelete}
      />
    </>
  );
}
