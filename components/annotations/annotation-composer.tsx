'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  ANNOTATION_ROLE_TAGS,
  type AnnotationAnchor,
  type AnnotationCategory,
  type AnnotationKind,
  type AnnotationRoleTag,
} from '@/lib/domain/annotation';
import { readGuestProfile, writeGuestProfile } from '@/lib/ui/annotation-client';
import { cn } from '@/lib/utils';

import type { ElementRect } from './annotation-overlay';

export type ComposerSubmission = {
  kind: AnnotationKind;
  category: AnnotationCategory;
  content: string;
  authorName?: string;
  authorRoleTag?: AnnotationRoleTag | null;
};

type AnnotationComposerProps = {
  anchor: AnnotationAnchor;
  anchorRect: ElementRect;
  elementLabel: string;
  pagePath: string;
  viewport: { width: number; height: number };
  containerSize: { width: number; height: number };
  isAuthenticated: boolean;
  canCreateOwnerNote: boolean;
  allowComments: boolean;
  onSubmit: (input: ComposerSubmission) => Promise<boolean>;
  onKindChange?: (kind: AnnotationKind) => void;
  onCancel: () => void;
};

const OWNER_NOTE_CATEGORIES: AnnotationCategory[] = ['prd', 'change', 'interaction', 'ui', 'copy', 'general'];
const COMMENT_CATEGORIES: AnnotationCategory[] = ['general', 'ui', 'interaction', 'copy', 'bug', 'question'];
const ROLE_NONE = '__none__';

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

export function AnnotationComposer({
  anchor,
  anchorRect,
  elementLabel,
  pagePath,
  viewport,
  containerSize,
  isAuthenticated,
  canCreateOwnerNote,
  allowComments,
  onSubmit,
  onCancel,
  onKindChange,
}: AnnotationComposerProps) {
  const t = useTranslations('annotations');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const initialProfile = readGuestProfile();

  const [kind, setKind] = useState<AnnotationKind>(
    !allowComments && canCreateOwnerNote ? 'owner_note' : 'comment',
  );
  const [category, setCategory] = useState<AnnotationCategory>(
    !allowComments && canCreateOwnerNote ? 'prd' : 'general',
  );
  const [content, setContent] = useState('');
  const [authorName, setAuthorName] = useState(initialProfile?.authorName ?? '');
  const [authorRoleTag, setAuthorRoleTag] = useState<AnnotationRoleTag | null>(
    initialProfile?.authorRoleTag ?? null,
  );
  const [nameError, setNameError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cardHeight, setCardHeight] = useState(360);

  const effectiveKind: AnnotationKind =
    !allowComments && canCreateOwnerNote ? 'owner_note' : kind;
  const isReadOnly = !allowComments && !canCreateOwnerNote;
  const canToggleKind = canCreateOwnerNote && allowComments;
  const categoryOptions = effectiveKind === 'owner_note' ? OWNER_NOTE_CATEGORIES : COMMENT_CATEGORIES;

  useEffect(() => {
    onKindChange?.(effectiveKind);
  }, [effectiveKind, onKindChange]);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    setCardHeight(el.offsetHeight);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      setCardHeight(el.offsetHeight);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const cardWidth = Math.min(340, Math.max(240, containerSize.width - 16));
  const gap = 12;
  let left = anchorRect.left + anchorRect.width + gap;
  if (left + cardWidth > containerSize.width - 8) {
    left = anchorRect.left - cardWidth - gap;
  }
  if (left < 8) {
    left = clamp(anchorRect.left, 8, Math.max(8, containerSize.width - cardWidth - 8));
  }
  left = clamp(left, 8, Math.max(8, containerSize.width - cardWidth - 8));

  let top = anchorRect.top;
  if (top + cardHeight > containerSize.height - 8) {
    top = containerSize.height - cardHeight - 8;
  }
  top = clamp(top, 8, Math.max(8, containerSize.height - cardHeight - 8));

  const handleKindChange = (nextKind: AnnotationKind) => {
    setKind(nextKind);
    setCategory(nextKind === 'owner_note' ? 'prd' : 'general');
  };

  const handleSubmit = async () => {
    if (isReadOnly || submitting) return;
    const trimmedContent = content.trim();
    if (!trimmedContent) return;

    let guestName: string | undefined;
    let guestRole: AnnotationRoleTag | null | undefined;
    if (!isAuthenticated) {
      guestName = authorName.trim();
      if (guestName.length < 1 || guestName.length > 32) {
        setNameError(t('guest.nameRequired'));
        return;
      }
      setNameError(null);
      guestRole = authorRoleTag;
      writeGuestProfile({ authorName: guestName, authorRoleTag: authorRoleTag ?? undefined });
    }

    setSubmitting(true);
    try {
      const ok = await onSubmit({
        kind: effectiveKind,
        category,
        content: trimmedContent,
        ...(guestName ? { authorName: guestName } : {}),
        ...(!isAuthenticated ? { authorRoleTag: guestRole ?? null } : {}),
      });
      if (ok) {
        setContent('');
        onCancel();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      ref={cardRef}
      className={cn(
        'pointer-events-auto absolute z-30 w-[340px] max-w-[calc(100vw-24px)] rounded-xl border p-3.5 text-popover-foreground shadow-lg',
        effectiveKind === 'owner_note'
          ? 'border-warning-border bg-warning-muted/40'
          : 'border-border bg-popover',
      )}
      style={{ left: `${left}px`, top: `${top}px`, width: `${cardWidth}px` }}
      data-anchor-tag={anchor.tagName}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
          return;
        }
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          void handleSubmit();
        }
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">{t('composer.title')}</span>
        <Badge variant="outline" className="max-w-[160px] truncate font-mono text-[10px]">
          {elementLabel}
        </Badge>
      </div>

      <div className="mt-1 flex min-w-0 items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
        <span className="truncate">{pagePath}</span>
        <span aria-hidden="true">·</span>
        <span className="shrink-0 tabular-nums">
          {viewport.width}×{viewport.height}
        </span>
      </div>

      {canCreateOwnerNote ? (
        <div className="mt-2.5">
          <div className="flex items-center gap-1 rounded-lg border border-border bg-background/70 p-0.5">
            <Button
              type="button"
              size="sm"
              variant={effectiveKind === 'comment' ? 'secondary' : 'ghost'}
              className="h-7 flex-1 text-xs"
              disabled={!canToggleKind}
              onClick={() => handleKindChange('comment')}
            >
              {t('composer.kindComment')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={effectiveKind === 'owner_note' ? 'secondary' : 'ghost'}
              className={cn(
                'h-7 flex-1 text-xs',
                effectiveKind === 'owner_note' && 'border border-warning-border text-foreground',
              )}
              disabled={!canToggleKind}
              onClick={() => handleKindChange('owner_note')}
            >
              {t('composer.kindOwnerNote')}
            </Button>
          </div>
          {effectiveKind === 'owner_note' ? (
            <p className="mt-1.5 text-[11px] text-muted-foreground">{t('composer.ownerNoteHint')}</p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-2.5">
        <div className="mb-1 text-[11px] font-medium text-muted-foreground">{t('composer.category')}</div>
        <div className="flex flex-wrap gap-1">
          {categoryOptions.map((option) => (
            <button
              key={option}
              type="button"
              className={cn(
                'rounded-md border px-2 py-0.5 text-[11px] transition-colors',
                category === option
                  ? 'border-primary bg-primary/10 text-foreground'
                  : 'border-border bg-background/60 text-muted-foreground hover:bg-muted',
              )}
              aria-pressed={category === option}
              onClick={() => setCategory(option)}
            >
              {t(`categories.${option}`)}
            </button>
          ))}
        </div>
      </div>

      {!isAuthenticated ? (
        <div className="mt-2.5 grid grid-cols-[minmax(0,1fr)_112px] gap-2">
          <div className="min-w-0">
            <label htmlFor="annotation-guest-name" className="mb-1 block text-[11px] font-medium text-muted-foreground">
              {t('guest.name')}
            </label>
            <Input
              id="annotation-guest-name"
              value={authorName}
              maxLength={32}
              className="h-8 text-xs"
              placeholder={t('guest.namePlaceholder')}
              aria-invalid={Boolean(nameError)}
              onChange={(event) => {
                setAuthorName(event.target.value);
                if (nameError) setNameError(null);
              }}
            />
          </div>
          <div className="min-w-0">
            <span className="mb-1 block text-[11px] font-medium text-muted-foreground">{t('guest.role')}</span>
            <Select
              value={authorRoleTag ?? ROLE_NONE}
              onValueChange={(value) => setAuthorRoleTag(value === ROLE_NONE ? null : (value as AnnotationRoleTag))}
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

      {nameError ? <p className="mt-1 text-[11px] text-destructive">{nameError}</p> : null}

      <div className="mt-2.5">
        <label htmlFor="annotation-composer-body" className="mb-1 block text-[11px] font-medium text-muted-foreground">
          {t('composer.bodyLabel')}
        </label>
        <textarea
          ref={textareaRef}
          id="annotation-composer-body"
          value={content}
          rows={4}
          maxLength={5000}
          disabled={isReadOnly}
          placeholder={t('composer.placeholder')}
          className="min-h-[88px] w-full resize-y rounded-lg border border-input bg-background px-2.5 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
          onChange={(event) => setContent(event.target.value)}
        />
      </div>

      {isReadOnly ? (
        <p className="mt-2 rounded-lg border border-border bg-background/70 px-2 py-1.5 text-[11px] text-muted-foreground">
          {t('composer.commentsDisabled')}
        </p>
      ) : null}

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <span className="truncate text-[10px] text-muted-foreground">{t('composer.hint')}</span>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onCancel}>
            {t('composer.cancel')}
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-7 px-2.5 text-xs"
            disabled={isReadOnly || submitting || !content.trim()}
            onClick={() => void handleSubmit()}
          >
            {submitting ? t('composer.submitting') : t('composer.submit')}
          </Button>
        </div>
      </div>
    </div>
  );
}
