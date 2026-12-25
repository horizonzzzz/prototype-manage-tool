'use client';

import {
  CheckCircle2,
  Link2,
  Lock,
  MapPin,
  MessageSquare,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { AnnotationMarkdown } from '@/components/annotations/annotation-markdown';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { ANNOTATION_ROLE_TAGS, type AnnotationRoleTag } from '@/lib/domain/annotation';
import type { AnnotationItem, AnnotationReplyItem } from '@/lib/types';
import { copyAnnotationLink, readGuestProfile, writeGuestProfile } from '@/lib/ui/annotation-client';
import { formatDateTime } from '@/lib/ui/format';
import { cn } from '@/lib/utils';

export type AnnotationLocationState = 'visible' | 'hidden' | 'orphaned' | 'otherPage';

type KindFilter = 'all' | 'owner_note' | 'comment';
type StatusFilter = 'all' | 'open' | 'resolved';
type ScopeFilter = 'page' | 'all';

type AnnotationDrawerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  annotations: AnnotationItem[];
  loading: boolean;
  loadError: string | null;
  onRetry: () => void;
  productName: string;
  version: string;
  pagePath: string;
  activeAnnotationId: string | null;
  locationStatus: Record<string, 'visible' | 'hidden' | 'orphaned'>;
  onLocate: (annotation: AnnotationItem) => void;
  canCreateOwnerNote: boolean;
  allowComments: boolean;
  isAuthenticated: boolean;
  shareUrl: string;
  managementHref?: string;
  onResolve: (annotation: AnnotationItem, resolved: boolean) => Promise<boolean>;
  onToggleKind: (annotation: AnnotationItem) => Promise<boolean>;
  onEdit: (annotation: AnnotationItem, input: { content: string; authorName?: string }) => Promise<boolean>;
  onDelete: (annotation: AnnotationItem) => Promise<boolean>;
  onCreateReply: (
    annotation: AnnotationItem,
    input: { content: string; authorName?: string; authorRoleTag?: AnnotationRoleTag | null },
  ) => Promise<AnnotationReplyItem | null>;
  onEditReply: (
    annotation: AnnotationItem,
    reply: AnnotationReplyItem,
    input: { content: string; authorName?: string },
  ) => Promise<boolean>;
  onDeleteReply: (annotation: AnnotationItem, reply: AnnotationReplyItem) => Promise<boolean>;
};

const ROLE_NONE = '__none__';

function getInitial(name: string) {
  const trimmed = name.trim();
  return trimmed ? Array.from(trimmed)[0]!.toUpperCase() : '?';
}

function locationLabelKey(location: AnnotationLocationState) {
  switch (location) {
    case 'visible':
      return 'drawer.locationVisible';
    case 'hidden':
      return 'drawer.locationHidden';
    case 'orphaned':
      return 'drawer.locationOrphaned';
    case 'otherPage':
      return 'drawer.locationOtherPage';
  }
}

function locationVariant(location: AnnotationLocationState) {
  switch (location) {
    case 'visible':
      return 'success' as const;
    case 'orphaned':
      return 'warning' as const;
    case 'otherPage':
      return 'outline' as const;
    case 'hidden':
      return 'secondary' as const;
  }
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className={cn(
        'rounded-md border px-2 py-0.5 text-[11px] transition-colors',
        active
          ? 'border-primary bg-primary/10 text-foreground'
          : 'border-border bg-background text-muted-foreground hover:bg-muted',
      )}
      aria-pressed={active}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

type ReplyComposerProps = {
  isAuthenticated: boolean;
  submitting: boolean;
  content: string;
  onContentChange: (value: string) => void;
  authorName: string;
  onAuthorNameChange: (value: string) => void;
  authorRoleTag: AnnotationRoleTag | null;
  onAuthorRoleTagChange: (value: AnnotationRoleTag | null) => void;
  nameError: string | null;
  onClearNameError: () => void;
  onSubmit: () => void;
};

function ReplyComposer({
  isAuthenticated,
  submitting,
  content,
  onContentChange,
  authorName,
  onAuthorNameChange,
  authorRoleTag,
  onAuthorRoleTagChange,
  nameError,
  onClearNameError,
  onSubmit,
}: ReplyComposerProps) {
  const t = useTranslations('annotations');

  return (
    <div className="mt-3 rounded-xl border border-border bg-background/70 p-2.5">
      {!isAuthenticated ? (
        <div className="mb-2 grid grid-cols-[minmax(0,1fr)_112px] gap-2">
          <div className="min-w-0">
            <label htmlFor="annotation-reply-guest-name" className="mb-1 block text-[11px] font-medium text-muted-foreground">
              {t('guest.name')}
            </label>
            <Input
              id="annotation-reply-guest-name"
              value={authorName}
              maxLength={32}
              className="h-8 text-xs"
              placeholder={t('guest.namePlaceholder')}
              aria-invalid={Boolean(nameError)}
              onChange={(event) => {
                onAuthorNameChange(event.target.value);
                if (nameError) onClearNameError();
              }}
            />
          </div>
          <div className="min-w-0">
            <span className="mb-1 block text-[11px] font-medium text-muted-foreground">{t('guest.role')}</span>
            <Select
              value={authorRoleTag ?? ROLE_NONE}
              onValueChange={(value) => onAuthorRoleTagChange(value === ROLE_NONE ? null : (value as AnnotationRoleTag))}
            >
              <SelectTrigger size="sm" className="h-8 w-full text-xs" aria-label={t('guest.role')}>
                <SelectValue placeholder={t('guest.rolePlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ROLE_NONE}>{t('guest.roleNone')}</SelectItem>
                {ANNOTATION_ROLE_TAGS.map((roleTag) => (
                  <SelectItem key={roleTag} value={roleTag}>
                    {t(`roles.${roleTag}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      ) : null}
      {nameError ? <p className="mb-1.5 text-[11px] text-destructive">{nameError}</p> : null}
      <textarea
        value={content}
        rows={2}
        maxLength={5000}
        placeholder={t('drawer.replies.placeholder')}
        className="min-h-[56px] w-full resize-y rounded-lg border border-input bg-background px-2.5 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
        onChange={(event) => onContentChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            onSubmit();
          }
        }}
      />
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-[10px] text-muted-foreground">Ctrl/⌘ + Enter</span>
        <Button
          type="button"
          size="sm"
          className="h-7 px-2.5 text-xs"
          disabled={submitting || !content.trim()}
          onClick={onSubmit}
        >
          {submitting ? t('drawer.replies.submitting') : t('drawer.replies.submit')}
        </Button>
      </div>
    </div>
  );
}

type ReplyCardProps = {
  reply: AnnotationReplyItem;
  onEdit: (input: { content: string; authorName?: string }) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
};

function ReplyCard({ reply, onEdit, onDelete }: ReplyCardProps) {
  const t = useTranslations('annotations');
  const [editing, setEditing] = useState(false);
  const [editContent, setEditContent] = useState(reply.content);
  const [editAuthorName, setEditAuthorName] = useState(reply.authorName);
  const [busy, setBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const saveEdit = async () => {
    const trimmed = editContent.trim();
    if (!trimmed) return;
    if (reply.isGuest && !editAuthorName.trim()) return;
    setBusy(true);
    try {
      const ok = await onEdit({
        content: trimmed,
        ...(reply.isGuest ? { authorName: editAuthorName.trim() } : {}),
      });
      if (ok) setEditing(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-lg border border-border bg-background/60 p-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Avatar className="size-5">
            <AvatarImage src={reply.authorAvatar ?? undefined} alt={reply.authorName} />
            <AvatarFallback className="text-[9px]">{getInitial(reply.authorName)}</AvatarFallback>
          </Avatar>
          <span className="truncate text-xs font-medium text-foreground">{reply.authorName}</span>
          {reply.authorRoleTag ? (
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
              {t(`roles.${reply.authorRoleTag}`)}
            </Badge>
          ) : null}
          {reply.isGuest ? (
            <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
              {t('drawer.author.guest')}
            </Badge>
          ) : reply.isOwner ? (
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
              {t('drawer.author.owner')}
            </Badge>
          ) : null}
        </div>
        <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
          {formatDateTime(reply.createdAt)}
        </span>
      </div>

      {editing ? (
        <div className="mt-2 space-y-1.5">
          {reply.isGuest ? (
            <Input
              value={editAuthorName}
              maxLength={32}
              className="h-7 text-xs"
              placeholder={t('guest.namePlaceholder')}
              onChange={(event) => setEditAuthorName(event.target.value)}
            />
          ) : null}
          <textarea
            value={editContent}
            rows={2}
            maxLength={5000}
            className="w-full resize-y rounded-lg border border-input bg-background px-2 py-1.5 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onChange={(event) => setEditContent(event.target.value)}
          />
          <div className="flex items-center justify-end gap-1">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setEditContent(reply.content);
                setEditAuthorName(reply.authorName);
                setEditing(false);
              }}
            >
              {t('drawer.replies.cancel')}
            </Button>
            <Button type="button" size="xs" disabled={busy || !editContent.trim()} onClick={() => void saveEdit()}>
              {t('drawer.replies.save')}
            </Button>
          </div>
        </div>
      ) : (
        <AnnotationMarkdown content={reply.content} className="mt-1.5 text-xs" />
      )}

      {!editing ? (
        <div className="mt-1.5 flex items-center gap-1">
          {reply.canEdit ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="h-6 px-1.5 text-[10px]"
              onClick={() => {
                setEditContent(reply.content);
                setEditAuthorName(reply.authorName);
                setEditing(true);
              }}
            >
              <Pencil className="size-2.5" />
              {t('drawer.replies.edit')}
            </Button>
          ) : null}
          {reply.canDelete ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="h-6 px-1.5 text-[10px] text-destructive hover:text-destructive"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 className="size-2.5" />
              {t('drawer.replies.delete')}
            </Button>
          ) : null}
        </div>
      ) : null}

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('drawer.replies.deleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('drawer.replies.deleteDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('composer.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async (event) => {
                event.preventDefault();
                if (busy) return;
                setBusy(true);
                try {
                  const ok = await onDelete();
                  if (ok) setDeleteOpen(false);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t('drawer.replies.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

type AnnotationCardProps = {
  annotation: AnnotationItem;
  active: boolean;
  currentPagePath: string;
  location: AnnotationLocationState;
  canCreateOwnerNote: boolean;
  allowComments: boolean;
  isAuthenticated: boolean;
  shareUrl: string;
  onLocate: () => void;
  onResolve: (resolved: boolean) => Promise<boolean>;
  onToggleKind: () => Promise<boolean>;
  onEdit: (input: { content: string; authorName?: string }) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
  onCreateReply: (input: { content: string; authorName?: string; authorRoleTag?: AnnotationRoleTag | null }) => Promise<AnnotationReplyItem | null>;
  onEditReply: (reply: AnnotationReplyItem, input: { content: string; authorName?: string }) => Promise<boolean>;
  onDeleteReply: (reply: AnnotationReplyItem) => Promise<boolean>;
};

function AnnotationCard({
  annotation,
  active,
  currentPagePath,
  location,
  canCreateOwnerNote,
  allowComments,
  isAuthenticated,
  shareUrl,
  onLocate,
  onResolve,
  onToggleKind,
  onEdit,
  onDelete,
  onCreateReply,
  onEditReply,
  onDeleteReply,
}: AnnotationCardProps) {
  const t = useTranslations('annotations');
  const locale = useLocale();
  const cardRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editContent, setEditContent] = useState(annotation.content);
  const [editAuthorName, setEditAuthorName] = useState(annotation.authorName);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const initialProfile = readGuestProfile();
  const [replyContent, setReplyContent] = useState('');
  const [replyAuthorName, setReplyAuthorName] = useState(initialProfile?.authorName ?? '');
  const [replyAuthorRoleTag, setReplyAuthorRoleTag] = useState<AnnotationRoleTag | null>(
    initialProfile?.authorRoleTag ?? null,
  );
  const [replyNameError, setReplyNameError] = useState<string | null>(null);
  const [replySubmitting, setReplySubmitting] = useState(false);

  useEffect(() => {
    if (active && cardRef.current && typeof cardRef.current.scrollIntoView === 'function') {
      cardRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [active]);

  const isOwnerNote = annotation.kind === 'owner_note';
  const isResolved = annotation.status === 'resolved';
  const canToggleKind =
    annotation.permissions.canToggleKind && (isOwnerNote || canCreateOwnerNote);
  const canReply = allowComments || canCreateOwnerNote;

  const handleSaveEdit = async () => {
    const trimmed = editContent.trim();
    if (!trimmed) return;
    if (annotation.isGuest && !editAuthorName.trim()) return;
    setBusy(true);
    try {
      const ok = await onEdit({
        content: trimmed,
        ...(annotation.isGuest ? { authorName: editAuthorName.trim() } : {}),
      });
      if (ok) setEditing(false);
    } finally {
      setBusy(false);
    }
  };

  const handleResolve = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onResolve(!isResolved);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleKind = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onToggleKind();
    } finally {
      setBusy(false);
    }
  };

  const handleCopyLink = async () => {
    const copied = await copyAnnotationLink(window.location.origin, shareUrl, annotation.id, locale);
    if (copied) {
      toast.success(t('drawer.actions.linkCopied'));
    } else {
      toast.error(t('drawer.actions.copyFailed'));
    }
  };

  const handleCreateReply = async () => {
    if (replySubmitting) return;
    const trimmed = replyContent.trim();
    if (!trimmed) return;

    let guestName: string | undefined;
    let guestRole: AnnotationRoleTag | null | undefined;
    if (!isAuthenticated) {
      guestName = replyAuthorName.trim();
      if (guestName.length < 1 || guestName.length > 32) {
        setReplyNameError(t('guest.nameRequired'));
        return;
      }
      setReplyNameError(null);
      guestRole = replyAuthorRoleTag;
      writeGuestProfile({ authorName: guestName, authorRoleTag: replyAuthorRoleTag ?? undefined });
    }

    setReplySubmitting(true);
    try {
      const created = await onCreateReply({
        content: trimmed,
        ...(guestName ? { authorName: guestName } : {}),
        ...(!isAuthenticated ? { authorRoleTag: guestRole ?? null } : {}),
      });
      if (created) {
        setReplyContent('');
      }
    } finally {
      setReplySubmitting(false);
    }
  };

  return (
    <article
      ref={cardRef}
      id={`annotation-card-${annotation.id}`}
      className={cn(
        'rounded-xl border p-3 transition-shadow',
        isOwnerNote ? 'border-warning-border bg-warning-muted/30' : 'border-border bg-card',
        active && 'ring-2 ring-primary/30',
      )}
      aria-current={active ? 'true' : undefined}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="font-mono text-xs font-semibold tabular-nums text-muted-foreground">
            #{annotation.number}
          </span>
          {isOwnerNote ? (
            <Badge variant="warning" className="gap-1 px-1.5 py-0 text-[10px]">
              <Sparkles className="size-2.5" aria-hidden="true" />
              {t('drawer.ownerNote')}
            </Badge>
          ) : null}
          {isResolved ? (
            <Badge variant="success" className="px-1.5 py-0 text-[10px]">
              {t('drawer.resolved')}
            </Badge>
          ) : null}
        </div>
        <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[10px]">
          {t(`categories.${annotation.category}`)}
        </Badge>
      </div>

      <div className="mt-2 flex min-w-0 items-center gap-1.5">
        <Avatar className="size-6">
          <AvatarImage src={annotation.authorAvatar ?? undefined} alt={annotation.authorName} />
          <AvatarFallback className="text-[10px]">{getInitial(annotation.authorName)}</AvatarFallback>
        </Avatar>
        <span className="truncate text-xs font-medium text-foreground">{annotation.authorName}</span>
        {annotation.authorRoleTag ? (
          <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
            {t(`roles.${annotation.authorRoleTag}`)}
          </Badge>
        ) : null}
        {annotation.isGuest ? (
          <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
            {t('drawer.author.guest')}
          </Badge>
        ) : annotation.isOwner ? (
          <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
            {t('drawer.author.owner')}
          </Badge>
        ) : null}
        <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
          {formatDateTime(annotation.createdAt)}
        </span>
      </div>

      {editing ? (
        <div className="mt-2.5 space-y-1.5">
          {annotation.isGuest ? (
            <Input
              value={editAuthorName}
              maxLength={32}
              className="h-8 text-xs"
              placeholder={t('guest.namePlaceholder')}
              onChange={(event) => setEditAuthorName(event.target.value)}
            />
          ) : null}
          <textarea
            value={editContent}
            rows={3}
            maxLength={5000}
            placeholder={t('drawer.editPlaceholder')}
            className="w-full resize-y rounded-lg border border-input bg-background px-2.5 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            onChange={(event) => setEditContent(event.target.value)}
          />
          <div className="flex items-center justify-end gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              disabled={busy}
              onClick={() => {
                setEditContent(annotation.content);
                setEditAuthorName(annotation.authorName);
                setEditing(false);
              }}
            >
              {t('drawer.actions.cancel')}
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-7 px-2.5 text-xs"
              disabled={busy || !editContent.trim()}
              onClick={() => void handleSaveEdit()}
            >
              {t('drawer.actions.save')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-2">
          <AnnotationMarkdown content={annotation.content} />
          {isOwnerNote && !annotation.permissions.canEdit ? (
            <p className="mt-2 flex items-center gap-1 text-[11px] text-muted-foreground">
              <Lock className="size-3" aria-hidden="true" />
              {t('drawer.ownerLocked')}
            </p>
          ) : null}
        </div>
      )}

      {isResolved ? (
        <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-success-border bg-success-muted/50 px-2 py-1 text-[11px] text-success">
          <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {annotation.resolvedByIsGuest
              ? t('drawer.resolvedBannerGuest', { name: annotation.resolvedByName ?? '—' })
              : t('drawer.resolvedBanner', { name: annotation.resolvedByName ?? '—' })}
          </span>
          {annotation.resolvedAt ? (
            <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums opacity-80">
              {formatDateTime(annotation.resolvedAt)}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
        <span className="max-w-[160px] truncate font-mono">{annotation.pagePath}</span>
        <span aria-hidden="true">·</span>
        <span className="shrink-0 font-mono tabular-nums">
          {annotation.viewportWidth}×{annotation.viewportHeight}
        </span>
        <Badge variant={locationVariant(location)} className="px-1.5 py-0 text-[10px]">
          {t(locationLabelKey(location))}
        </Badge>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="h-6 px-1.5 text-[10px]"
          onClick={onLocate}
        >
          <MapPin className="size-2.5" />
          {annotation.pagePath === currentPagePath ? t('drawer.locate') : t('drawer.jumpPage')}
        </Button>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-border/70 pt-2">
        {annotation.permissions.canResolve ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="h-6 px-1.5 text-[10px]"
            disabled={busy}
            onClick={() => void handleResolve()}
          >
            <CheckCircle2 className="size-2.5" />
            {isResolved ? t('drawer.actions.reopen') : t('drawer.actions.resolve')}
          </Button>
        ) : null}
        {canToggleKind ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-6 px-1.5 text-[10px]"
            disabled={busy}
            onClick={() => void handleToggleKind()}
          >
            <RefreshCw className="size-2.5" />
            {isOwnerNote ? t('drawer.actions.toComment') : t('drawer.actions.toOwnerNote')}
          </Button>
        ) : null}
        {annotation.permissions.canEdit ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-6 px-1.5 text-[10px]"
            disabled={busy}
            onClick={() => {
              setEditContent(annotation.content);
              setEditAuthorName(annotation.authorName);
              setEditing(true);
            }}
          >
            <Pencil className="size-2.5" />
            {t('drawer.actions.edit')}
          </Button>
        ) : null}
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="h-6 px-1.5 text-[10px]"
          onClick={() => void handleCopyLink()}
        >
          <Link2 className="size-2.5" />
          {t('drawer.actions.copyLink')}
        </Button>
        {annotation.permissions.canDelete ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-6 px-1.5 text-[10px] text-destructive hover:text-destructive"
            disabled={busy}
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="size-2.5" />
            {t('drawer.actions.delete')}
          </Button>
        ) : null}
      </div>

      <div className="mt-3 border-t border-border/70 pt-2.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <MessageSquare className="size-3.5 text-muted-foreground" aria-hidden="true" />
          {t('drawer.replies.title', { count: annotation.replies.length })}
        </div>
        {annotation.replies.length === 0 ? (
          <p className="mt-1.5 text-[11px] text-muted-foreground">{t('drawer.replies.empty')}</p>
        ) : (
          <div className="mt-2 space-y-2">
            {annotation.replies.map((reply) => (
              <ReplyCard
                key={reply.id}
                reply={reply}
                onEdit={(input) => onEditReply(reply, input)}
                onDelete={() => onDeleteReply(reply)}
              />
            ))}
          </div>
        )}
        {canReply ? (
          <ReplyComposer
            isAuthenticated={isAuthenticated}
            submitting={replySubmitting}
            content={replyContent}
            onContentChange={setReplyContent}
            authorName={replyAuthorName}
            onAuthorNameChange={setReplyAuthorName}
            authorRoleTag={replyAuthorRoleTag}
            onAuthorRoleTagChange={setReplyAuthorRoleTag}
            nameError={replyNameError}
            onClearNameError={() => setReplyNameError(null)}
            onSubmit={() => void handleCreateReply()}
          />
        ) : null}
      </div>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('drawer.delete.title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('drawer.delete.description')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('drawer.delete.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async (event) => {
                event.preventDefault();
                if (busy) return;
                setBusy(true);
                try {
                  const ok = await onDelete();
                  if (ok) setDeleteOpen(false);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t('drawer.delete.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}

export function AnnotationDrawer({
  open,
  onOpenChange,
  annotations,
  loading,
  loadError,
  onRetry,
  productName,
  version,
  pagePath,
  activeAnnotationId,
  locationStatus,
  onLocate,
  canCreateOwnerNote,
  allowComments,
  isAuthenticated,
  shareUrl,
  managementHref,
  onResolve,
  onToggleKind,
  onEdit,
  onDelete,
  onCreateReply,
  onEditReply,
  onDeleteReply,
}: AnnotationDrawerProps) {
  const t = useTranslations('annotations');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('page');
  const [query, setQuery] = useState('');

  const filtersActive =
    kindFilter !== 'all' || statusFilter !== 'all' || scopeFilter !== 'page' || query.trim().length > 0;

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return annotations
      .filter((annotation) => {
        if (kindFilter !== 'all' && annotation.kind !== kindFilter) return false;
        if (statusFilter !== 'all' && annotation.status !== statusFilter) return false;
        if (scopeFilter === 'page' && annotation.pagePath !== pagePath) return false;
        if (needle) {
          const haystack = `${annotation.content} ${annotation.authorName} ${annotation.elementText ?? ''} ${annotation.pagePath}`.toLowerCase();
          if (!haystack.includes(needle)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'owner_note' ? -1 : 1;
        return a.number - b.number;
      });
  }, [annotations, kindFilter, pagePath, query, scopeFilter, statusFilter]);

  const getLocation = (annotation: AnnotationItem): AnnotationLocationState => {
    if (annotation.pagePath !== pagePath) return 'otherPage';
    return locationStatus[annotation.id] ?? 'visible';
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[440px]"
      >
        <SheetHeader className="gap-0 border-b border-border p-4 text-left">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <SheetTitle className="text-base">{t('drawer.title')}</SheetTitle>
                <Badge variant="secondary" className="px-1.5 py-0 font-mono text-[10px] tabular-nums">
                  {t('drawer.count', { count: filtered.length })}
                  {filtered.length !== annotations.length ? ` / ${annotations.length}` : ''}
                </Badge>
              </div>
              <SheetDescription className="mt-1 truncate text-xs">
                {t('drawer.subtitle', { product: productName, version })}
              </SheetDescription>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {managementHref ? (
                <a
                  href={managementHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-7 items-center rounded-md border border-border bg-background px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {t('drawer.openManagement')}
                </a>
              ) : null}
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t('drawer.close')}
              title={t('drawer.close')}
              onClick={() => onOpenChange(false)}
            >
              <X className="size-4" />
            </Button>
            </div>
          </div>

          <div className="mt-3 space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="w-8 shrink-0 text-[11px] text-muted-foreground">{t('drawer.filterKind')}</span>
              <div className="flex flex-wrap items-center gap-1">
                <FilterChip active={kindFilter === 'all'} onClick={() => setKindFilter('all')}>
                  {t('drawer.all')}
                </FilterChip>
                <FilterChip active={kindFilter === 'owner_note'} onClick={() => setKindFilter('owner_note')}>
                  {t('drawer.ownerNote')}
                </FilterChip>
                <FilterChip active={kindFilter === 'comment'} onClick={() => setKindFilter('comment')}>
                  {t('drawer.comment')}
                </FilterChip>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-8 shrink-0 text-[11px] text-muted-foreground">{t('drawer.filterStatus')}</span>
              <div className="flex flex-wrap items-center gap-1">
                <FilterChip active={statusFilter === 'all'} onClick={() => setStatusFilter('all')}>
                  {t('drawer.all')}
                </FilterChip>
                <FilterChip active={statusFilter === 'open'} onClick={() => setStatusFilter('open')}>
                  {t('drawer.open')}
                </FilterChip>
                <FilterChip active={statusFilter === 'resolved'} onClick={() => setStatusFilter('resolved')}>
                  {t('drawer.resolved')}
                </FilterChip>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-8 shrink-0 text-[11px] text-muted-foreground">{t('drawer.filterScope')}</span>
              <div className="flex flex-wrap items-center gap-1">
                <FilterChip active={scopeFilter === 'page'} onClick={() => setScopeFilter('page')}>
                  {t('drawer.currentPage')}
                </FilterChip>
                <FilterChip active={scopeFilter === 'all'} onClick={() => setScopeFilter('all')}>
                  {t('drawer.allPages')}
                </FilterChip>
              </div>
            </div>
          </div>

          <div className="relative mt-3">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={query}
              placeholder={t('drawer.searchPlaceholder')}
              aria-label={t('drawer.searchPlaceholder')}
              className="h-8 pl-8 text-xs"
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto p-3">
          {loading && annotations.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
              <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
              {t('drawer.loading')}
            </div>
          ) : loadError && annotations.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
              <p className="text-xs text-destructive">{loadError || t('drawer.loadError')}</p>
              <Button type="button" size="sm" variant="outline" onClick={onRetry}>
                {t('drawer.retry')}
              </Button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-xs text-muted-foreground">
              <MessageSquare className="size-5 opacity-60" aria-hidden="true" />
              {filtersActive ? t('drawer.emptyFiltered') : t('drawer.empty')}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filtered.map((annotation) => (
                <AnnotationCard
                  key={annotation.id}
                  annotation={annotation}
                  active={activeAnnotationId === annotation.id}
                  currentPagePath={pagePath}
                  location={getLocation(annotation)}
                  canCreateOwnerNote={canCreateOwnerNote}
                  allowComments={allowComments}
                  isAuthenticated={isAuthenticated}
                  shareUrl={shareUrl}
                  onLocate={() => onLocate(annotation)}
                  onResolve={(resolved) => onResolve(annotation, resolved)}
                  onToggleKind={() => onToggleKind(annotation)}
                  onEdit={(input) => onEdit(annotation, input)}
                  onDelete={() => onDelete(annotation)}
                  onCreateReply={(input) => onCreateReply(annotation, input)}
                  onEditReply={(reply, input) => onEditReply(annotation, reply, input)}
                  onDeleteReply={(reply) => onDeleteReply(annotation, reply)}
                />
              ))}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
