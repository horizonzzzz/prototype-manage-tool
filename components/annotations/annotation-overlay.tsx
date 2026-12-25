'use client';

import { ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import type { AnnotationKind } from '@/lib/domain/annotation';
import type { AnnotationItem } from '@/lib/types';
import { cn } from '@/lib/utils';

export type ElementRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type HoverInfo = {
  label: string;
  rect: ElementRect;
};

type AnnotationOverlayProps = {
  containerSize: { width: number; height: number };
  hoverInfo: HoverInfo | null;
  composerRect: ElementRect | null;
  composerKind: AnnotationKind | null;
  pins: { annotation: AnnotationItem; rect: ElementRect }[];
  activeAnnotationId: string | null;
  activeAnnotationKind: AnnotationKind | null;
  activeRect: ElementRect | null;
  activePulse: boolean;
  showPins: boolean;
  onPinClick: (id: string) => void;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

export function AnnotationOverlay({
  containerSize,
  hoverInfo,
  composerRect,
  composerKind,
  pins,
  activeAnnotationId,
  activeAnnotationKind,
  activeRect,
  activePulse,
  showPins,
  onPinClick,
}: AnnotationOverlayProps) {
  const t = useTranslations('annotations');
  const [hoveredPinId, setHoveredPinId] = useState<string | null>(null);

  const hoveredOwnerPin = hoveredPinId
    ? pins.find((pin) => pin.annotation.id === hoveredPinId && pin.annotation.kind === 'owner_note') ?? null
    : null;
  const activeOwnerOutline =
    activeAnnotationKind === 'owner_note' && activeRect
      ? activeRect
      : hoveredOwnerPin?.rect ?? null;

  const hoverLabelTop = hoverInfo
    ? hoverInfo.rect.top > 28
      ? hoverInfo.rect.top - 24
      : hoverInfo.rect.top + 4
    : 0;

  const hasViewport = containerSize.width > 0 && containerSize.height > 0;
  const visiblePins: typeof pins = [];
  const aboveOffscreenPins: typeof pins = [];
  const belowOffscreenPins: typeof pins = [];
  for (const pin of pins) {
    const { rect } = pin;
    const isVisible =
      !hasViewport ||
      (rect.top + rect.height > 0 &&
        rect.top < containerSize.height &&
        rect.left + rect.width > 0 &&
        rect.left < containerSize.width);
    if (isVisible) {
      visiblePins.push(pin);
    } else if (rect.top + rect.height <= 0) {
      aboveOffscreenPins.push(pin);
    } else if (rect.top >= containerSize.height) {
      belowOffscreenPins.push(pin);
    }
  }
  const nearestAbovePin = aboveOffscreenPins.reduce<(typeof pins)[number] | null>(
    (nearest, pin) =>
      !nearest || pin.rect.top + pin.rect.height > nearest.rect.top + nearest.rect.height ? pin : nearest,
    null,
  );
  const nearestBelowPin = belowOffscreenPins.reduce<(typeof pins)[number] | null>(
    (nearest, pin) => (!nearest || pin.rect.top < nearest.rect.top ? pin : nearest),
    null,
  );

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {hoverInfo ? (
        <>
          <div
            className="absolute rounded-md border-2 border-primary bg-primary/5"
            style={{
              left: `${hoverInfo.rect.left}px`,
              top: `${hoverInfo.rect.top}px`,
              width: `${hoverInfo.rect.width}px`,
              height: `${hoverInfo.rect.height}px`,
            }}
          />
          <div
            className="absolute max-w-[240px] truncate rounded-md border border-border bg-background/95 px-1.5 py-0.5 font-mono text-[10px] text-foreground shadow-sm"
            style={{
              left: `${clamp(hoverInfo.rect.left, 4, containerSize.width - 180)}px`,
              top: `${hoverLabelTop}px`,
            }}
          >
            {hoverInfo.label}
          </div>
        </>
      ) : null}

      {composerRect ? (
        <div
          className={cn(
            'absolute rounded-md border-2',
            composerKind === 'owner_note'
              ? 'border-warning bg-warning-muted/30'
              : 'border-primary bg-primary/10',
          )}
          style={{
            left: `${composerRect.left}px`,
            top: `${composerRect.top}px`,
            width: `${composerRect.width}px`,
            height: `${composerRect.height}px`,
          }}
        />
      ) : null}

      {activeRect ? (
        <div
          className={cn(
            'absolute rounded-md',
            activeAnnotationKind === 'owner_note'
              ? 'border-2 border-dashed border-warning/80 bg-warning-muted/20'
              : activePulse
                ? 'border-2 border-primary bg-primary/10 motion-safe:animate-pulse'
                : 'border-2 border-primary/60 bg-primary/5',
          )}
          style={{
            left: `${activeRect.left}px`,
            top: `${activeRect.top}px`,
            width: `${activeRect.width}px`,
            height: `${activeRect.height}px`,
          }}
        />
      ) : activeOwnerOutline ? (
        <div
          className="absolute rounded-md border-2 border-dashed border-warning/80 bg-warning-muted/20"
          style={{
            left: `${activeOwnerOutline.left}px`,
            top: `${activeOwnerOutline.top}px`,
            width: `${activeOwnerOutline.width}px`,
            height: `${activeOwnerOutline.height}px`,
          }}
        />
      ) : null}

      {showPins
        ? visiblePins.map(({ annotation, rect }) => {
            const isActive = activeAnnotationId === annotation.id;
            const isOwnerNote = annotation.kind === 'owner_note';
            const isResolved = annotation.status === 'resolved';
            const left = clamp(rect.left + rect.width - 12, 4, containerSize.width - 36);
            const top = clamp(rect.top - 12, 4, containerSize.height - 24);

            return (
              <button
                key={annotation.id}
                type="button"
                className={cn(
                  'pointer-events-auto absolute flex h-6 min-w-6 items-center justify-center gap-0.5 rounded-full border px-1 text-[11px] font-semibold leading-none shadow-sm transition-transform hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isOwnerNote
                    ? 'border-warning bg-warning text-background ring-2 ring-warning/35'
                    : isResolved
                      ? 'border-success-border bg-success-muted text-success'
                      : 'border-primary/80 bg-primary text-primary-foreground',
                  isActive && !isOwnerNote && 'ring-2 ring-primary/30',
                )}
                style={{ left: `${left}px`, top: `${top}px` }}
                aria-label={t('overlay.pinLabel', { number: annotation.number })}
                title={t('overlay.pinLabel', { number: annotation.number })}
                onClick={(event) => {
                  event.stopPropagation();
                  onPinClick(annotation.id);
                }}
                onMouseEnter={() => setHoveredPinId(annotation.id)}
                onMouseLeave={() => setHoveredPinId((current) => (current === annotation.id ? null : current))}
              >
                {isOwnerNote ? <Sparkles className="size-2.5 shrink-0" aria-hidden="true" /> : null}
                <span className="font-mono tabular-nums">#{annotation.number}</span>
              </button>
            );
          })
        : null}

      {showPins && aboveOffscreenPins.length > 0 && nearestAbovePin ? (
        <button
          type="button"
          className="pointer-events-auto absolute top-2 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-background/95 px-2 py-0.5 text-[11px] font-medium text-foreground shadow-sm transition-colors hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={t('overlay.abovePins', { count: aboveOffscreenPins.length })}
          title={t('overlay.abovePins', { count: aboveOffscreenPins.length })}
          onClick={(event) => {
            event.stopPropagation();
            onPinClick(nearestAbovePin.annotation.id);
          }}
        >
          <ChevronUp className="size-3" aria-hidden="true" />
          <span className="font-mono tabular-nums">{aboveOffscreenPins.length}</span>
        </button>
      ) : null}

      {showPins && belowOffscreenPins.length > 0 && nearestBelowPin ? (
        <button
          type="button"
          className="pointer-events-auto absolute bottom-16 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-background/95 px-2 py-0.5 text-[11px] font-medium text-foreground shadow-sm transition-colors hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={t('overlay.belowPins', { count: belowOffscreenPins.length })}
          title={t('overlay.belowPins', { count: belowOffscreenPins.length })}
          onClick={(event) => {
            event.stopPropagation();
            onPinClick(nearestBelowPin.annotation.id);
          }}
        >
          <ChevronDown className="size-3" aria-hidden="true" />
          <span className="font-mono tabular-nums">{belowOffscreenPins.length}</span>
        </button>
      ) : null}
    </div>
  );
}
