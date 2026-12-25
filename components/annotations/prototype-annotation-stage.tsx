'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, RotateCw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import {
  buildPrototypeAssetUrl,
  type AnnotationAnchor,
  type AnnotationDeviceMode,
  type AnnotationKind,
  type AnnotationRoleTag,
} from '@/lib/domain/annotation';
import type {
  AnnotationItem,
  AnnotationReplyItem,
  ShareAnnotationsResponse,
  ShareViewerContext,
} from '@/lib/types';
import {
  captureElementAnchor,
  describeElementLabel,
  normalizePrototypePagePath,
  pickInspectableTarget,
  resolveElementAnchor,
  stepInspectTarget,
} from '@/lib/ui/dom-anchor';
import { parseApiErrorMessage, readGuestProfile } from '@/lib/ui/annotation-client';
import { cn } from '@/lib/utils';

import { AnnotationComposer, type ComposerSubmission } from './annotation-composer';
import { AnnotationDrawer } from './annotation-drawer';
import { AnnotationOverlay, type ElementRect, type HoverInfo } from './annotation-overlay';
import { AnnotationToolbar } from './annotation-toolbar';

const REFRESH_INTERVAL_MS = 20000;
const PULSE_DURATION_MS = 1600;

const IFRAME_LOAD_TIMEOUT_MS = 15000;

type IframeLoadState = 'loading' | 'ready' | 'timeout' | 'error';
const DEVICE_SHELL_CLASSES: Record<AnnotationDeviceMode, string> = {
  desktop: 'w-full h-full rounded-none border-0',
  tablet: 'w-[768px] h-[1024px] overflow-hidden rounded-3xl border-8 border-foreground/85 shadow-2xl',
  mobile: 'w-[375px] h-[812px] overflow-hidden rounded-[3rem] border-[12px] border-foreground/85 shadow-2xl',
};

type ComposerState = {
  anchor: AnnotationAnchor;
  anchorRect: ElementRect;
  elementLabel: string;
  pagePath: string;
  viewport: { width: number; height: number };
};

type ResolvedEntry = {
  element: Element | null;
  status: 'visible' | 'hidden' | 'orphaned';
};

type ApiEnvelope<T> = {
  success?: boolean;
  message?: string;
  data?: T;
};

type PrototypeAnnotationStageProps = {
  shareToken: string;
  shareUrl: string;
  assetUrl: string;
  productName: string;
  version: string;
  allowComments: boolean;
  viewer: ShareViewerContext['viewer'];
  device?: AnnotationDeviceMode;
  onDeviceChange?: (device: AnnotationDeviceMode) => void;
  hideDeviceSwitcher?: boolean;
  initialAnnotationId?: string | null;
  managementHref?: string;
  className?: string;
};

function readRelativeRect(element: Element): ElementRect | null {
  const rect = element.getBoundingClientRect?.();
  if (!rect) return null;
  if (![rect.left, rect.top, rect.width, rect.height].every(Number.isFinite)) return null;
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

function rectEqual(a: ElementRect | null, b: ElementRect | null) {
  if (!a || !b) return a === b;
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
}

function rectMapsEqual(a: Record<string, ElementRect>, b: Record<string, ElementRect>) {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (!b[key] || !rectEqual(a[key], b[key])) return false;
  }
  return true;
}

function stringMapsEqual(a: Record<string, string>, b: Record<string, string>) {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

function buildPageUrl(assetUrl: string, shareToken: string, pagePath: string) {
  const cleanAssetUrl = assetUrl.replace(/[?#].*$/, '');
  const normalizedPath = pagePath.startsWith('/') ? pagePath : `/${pagePath}`;
  if (normalizedPath === '/') return assetUrl;
  // hash 或 query 路由需保留入口 HTML 路径，否则 /p/<token>/#/... 会因缺少 slug 返回 404。
  if (normalizedPath.startsWith('/#') || normalizedPath.startsWith('/?')) {
    return `${cleanAssetUrl || `/p/${shareToken}/index.html`}${normalizedPath.slice(1)}`;
  }
  const withoutIndex = cleanAssetUrl.replace(/\/index\.html$/, '').replace(/\/+$/, '');
  const base = withoutIndex || `/p/${shareToken}`;
  return `${base}${normalizedPath}`;
}

function readPagePathFromWindow(win: Window, shareToken: string) {
  try {
    return normalizePrototypePagePath(win.location, `/p/${shareToken}`);
  } catch {
    return '/';
  }
}

function isIframeDocumentLoaded(iframe: HTMLIFrameElement | null): boolean {
  if (!iframe) return false;
  try {
    const doc = iframe.contentDocument;
    const win = iframe.contentWindow;
    if (!doc || !win || !doc.documentElement) return false;
    if (doc.readyState !== 'complete') return false;
    const href = win.location?.href ?? '';
    return Boolean(href) && href !== 'about:blank';
  } catch {
    return false;
  }
}


function isPlainNotFoundDocument(doc: Document) {
  const bodyText = doc.body?.textContent?.trim();
  return (
    bodyText === 'Not found' &&
    (doc.head?.children.length ?? 0) === 0 &&
    (doc.body?.children.length ?? 0) === 0
  );
}
function isEditableTarget(target: EventTarget | null) {
  if (!target || typeof target !== 'object') return false;
  const element = target as { tagName?: unknown; isContentEditable?: unknown };
  if (typeof element.tagName !== 'string') return false;
  const tag = element.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || element.isContentEditable === true;
}

function isPortalTarget(target: EventTarget | null) {
  if (!target || typeof target !== 'object') return false;
  const element = target as { closest?: (selector: string) => Element | null };
  if (typeof element.closest !== 'function') return false;
  try {
    return Boolean(element.closest('[data-radix-popper-content-wrapper], [role="listbox"], [data-slot="select-content"]'));
  } catch {
    return false;
  }
}

function patchHistoryMethod(win: Window, method: 'pushState' | 'replaceState', onChange: () => void) {
  const history = win.history;
  const original = history[method];
  history[method] = function patched(this: History, ...args: unknown[]) {
    try {
      return (original as (...params: unknown[]) => void).apply(this, args);
    } finally {
      onChange();
    }
  } as History[typeof method];
  return () => {
    history[method] = original;
  };
}

async function requestJson<T>(url: string, init: RequestInit, fallback: string): Promise<T> {
  const headers: HeadersInit = {
    Accept: 'application/json',
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    ...(init.headers ?? {}),
  };
  const response = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...init,
    headers,
  });
  const payload = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;
  if (!response.ok || !payload || payload.success !== true) {
    throw new Error(parseApiErrorMessage(payload, fallback));
  }
  return payload.data as T;
}

export function PrototypeAnnotationStage({
  shareToken,
  shareUrl,
  assetUrl,
  productName,
  version,
  allowComments: initialAllowComments,
  viewer,
  device,
  onDeviceChange,
  hideDeviceSwitcher = false,
  initialAnnotationId = null,
  className,
  managementHref,
}: PrototypeAnnotationStageProps) {
  const t = useTranslations('annotations');
  const normalizedAssetUrl = assetUrl || buildPrototypeAssetUrl(shareToken);

  const [annotations, setAnnotations] = useState<AnnotationItem[]>([]);
  const [allowComments, setAllowComments] = useState(initialAllowComments);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showPins, setShowPins] = useState(true);
  const [inspectorActive, setInspectorActive] = useState(false);
  const [holdInspect, setHoldInspect] = useState(false);
  const [toolbarCollapsed, setToolbarCollapsed] = useState(false);
  const [composer, setComposer] = useState<ComposerState | null>(null);
  const [composerRect, setComposerRect] = useState<ElementRect | null>(null);
  const [composerKind, setComposerKind] = useState<AnnotationKind>('comment');
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [rects, setRects] = useState<Record<string, ElementRect>>({});
  const [locationStatus, setLocationStatus] = useState<Record<string, 'visible' | 'hidden' | 'orphaned'>>({});
  const [internalDevice, setInternalDevice] = useState<AnnotationDeviceMode>(device ?? 'desktop');
  const [pagePath, setPagePath] = useState('/');
  const [iframeSrc, setIframeSrc] = useState(normalizedAssetUrl);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [iframeState, setIframeState] = useState<IframeLoadState>('loading');
  const [iframeError, setIframeError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const [pulseAnnotationId, setPulseAnnotationId] = useState<string | null>(null);

  const resolvedDevice = device ?? internalDevice;

  const canvasRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const annotationsRef = useRef<AnnotationItem[]>([]);
  const allowCommentsRef = useRef(initialAllowComments);
  const pagePathRef = useRef('/');
  const deviceRef = useRef<AnnotationDeviceMode>(resolvedDevice);
  const containerSizeRef = useRef({ width: 0, height: 0 });
  const activeAnnotationIdRef = useRef<string | null>(null);
  const drawerOpenRef = useRef(false);
  const inspectorActiveRef = useRef(false);
  const holdInspectRef = useRef(false);
  const inspectingRef = useRef(false);
  const composerRef = useRef<ComposerState | null>(null);
  const composerElementRef = useRef<Element | null>(null);
  const hoverElementRef = useRef<Element | null>(null);
  const resolvedRef = useRef<Map<string, ResolvedEntry>>(new Map());
  const pendingLocateRef = useRef<{ annotationId: string; scroll: boolean } | null>(null);
  const initialHandledRef = useRef(false);
  const cleanupIframeRef = useRef<(() => void) | null>(null);
  const initialDrawerTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const resolveTimerRef = useRef<number | null>(null);
  const pulseTimerRef = useRef<number | null>(null);
  const updateRectsRef = useRef<() => void>(() => {});
  const fetchAnnotationsRef = useRef<(mode: 'initial' | 'silent' | 'manual') => Promise<boolean>>(
    async () => false,
  );
  const freezeComposerRef = useRef<(element: Element, clientX?: number, clientY?: number) => void>(() => {});
  const locateRef = useRef<(annotation: AnnotationItem, options?: { scroll?: boolean }) => void>(() => {});
  const handlersRef = useRef<{
    keyDown: (event: KeyboardEvent, fromIframe: boolean) => void;
    keyUp: (event: KeyboardEvent) => void;
    resetHold: () => void;
  } | null>(null);

  annotationsRef.current = annotations;
  allowCommentsRef.current = allowComments;
  pagePathRef.current = pagePath;
  deviceRef.current = resolvedDevice;
  containerSizeRef.current = containerSize;
  activeAnnotationIdRef.current = activeAnnotationId;
  drawerOpenRef.current = drawerOpen;
  inspectorActiveRef.current = inspectorActive;
  holdInspectRef.current = holdInspect;
  inspectingRef.current = (inspectorActive || holdInspect) && !composer;
  composerRef.current = composer;
  const effectiveInspecting = (inspectorActive || holdInspect) && !composer;

  const handleDeviceChange = (nextDevice: AnnotationDeviceMode) => {
    setInternalDevice(nextDevice);
    onDeviceChange?.(nextDevice);
  };

  const clearHover = useCallback(() => {
    hoverElementRef.current = null;
    setHoverInfo(null);
  }, []);

  const closeComposer = useCallback(() => {
    composerRef.current = null;
    composerElementRef.current = null;
    setComposer(null);
    setComposerRect(null);
    setComposerKind('comment');
    inspectingRef.current = inspectorActiveRef.current || holdInspectRef.current;
  }, []);

  const triggerPulse = useCallback((annotationId: string) => {
    setPulseAnnotationId(annotationId);
    if (pulseTimerRef.current !== null) {
      window.clearTimeout(pulseTimerRef.current);
    }
    pulseTimerRef.current = window.setTimeout(() => {
      setPulseAnnotationId(null);
      pulseTimerRef.current = null;
    }, PULSE_DURATION_MS);
  }, []);

  const updateRectsNow = useCallback(() => {
    const nextRects: Record<string, ElementRect> = {};
    resolvedRef.current.forEach((entry, id) => {
      if (entry.status !== 'visible' || !entry.element || !entry.element.isConnected) return;
      const rect = readRelativeRect(entry.element);
      if (rect) nextRects[id] = rect;
    });
    setRects((prev) => (rectMapsEqual(prev, nextRects) ? prev : nextRects));

    if (composerRef.current) {
      const element = composerElementRef.current;
      const liveRect = element && element.isConnected ? readRelativeRect(element) : null;
      const nextRect = liveRect ?? composerRef.current.anchorRect;
      setComposerRect((prev) => (prev && rectEqual(prev, nextRect) ? prev : nextRect));
    } else {
      setComposerRect((prev) => (prev === null ? prev : null));
    }

    const hoverElement = hoverElementRef.current;
    if (hoverElement && hoverElement.isConnected) {
      const rect = readRelativeRect(hoverElement);
      if (rect) {
        const label = `${describeElementLabel(hoverElement)} · ${Math.round(rect.width)}×${Math.round(rect.height)}`;
        setHoverInfo((prev) => (prev && prev.label === label && rectEqual(prev.rect, rect) ? prev : { label, rect }));
        return;
      }
    }
    if (hoverElement) {
      hoverElementRef.current = null;
    }
    setHoverInfo((prev) => (prev === null ? prev : null));
  }, []);
  updateRectsRef.current = updateRectsNow;

  const resolveAll = useCallback(() => {
    const iframe = iframeRef.current;
    let doc: Document | null = null;
    let win: Window | null = null;
    try {
      doc = iframe?.contentDocument ?? null;
      win = iframe?.contentWindow ?? null;
    } catch {
      doc = null;
      win = null;
    }

    const map = new Map<string, ResolvedEntry>();
    const statuses: Record<string, 'visible' | 'hidden' | 'orphaned'> = {};
    if (doc) {
      const currentPage = pagePathRef.current;
      for (const annotation of annotationsRef.current) {
        if (annotation.pagePath !== currentPage) continue;
        const resolution = resolveElementAnchor(annotation.anchor, doc, win);
        map.set(annotation.id, { element: resolution.element, status: resolution.status });
        statuses[annotation.id] = resolution.status;
      }
    }
    resolvedRef.current = map;
    setLocationStatus((prev) => (stringMapsEqual(prev, statuses) ? prev : statuses));
  }, []);

  const scheduleRects = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      updateRectsRef.current();
    });
  }, []);

  const commitAnnotations = useCallback(
    (next: AnnotationItem[]) => {
      annotationsRef.current = next;
      setAnnotations(next);
      resolveAll();
      updateRectsNow();
      scheduleRects();
    },
    [resolveAll, scheduleRects, updateRectsNow],
  );

  const fetchAnnotations = useCallback(
    async (mode: 'initial' | 'silent' | 'manual'): Promise<boolean> => {
      if (mode === 'initial') {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const response = await fetch(`/api/shares/${encodeURIComponent(shareToken)}/annotations`, {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        const payload = (await response.json().catch(() => null)) as ApiEnvelope<ShareAnnotationsResponse> | null;
        if (response.status === 404) {
          const message = parseApiErrorMessage(payload, t('stage.shareUnavailable'));
          setIframeState('error');
          setIframeError(t('stage.shareUnavailable'));
          if (mode === 'initial') {
            setLoadError(message);
            toast.error(message);
          } else if (mode === 'manual') {
            toast.error(message);
          }
          return false;
        }
        if (!response.ok || !payload || payload.success !== true || !payload.data) {
          throw new Error(parseApiErrorMessage(payload, t('toast.loadFailed')));
        }
        const data = payload.data;
        annotationsRef.current = data.items;
        setAnnotations(data.items);
        allowCommentsRef.current = data.allowComments;
        setAllowComments(data.allowComments);
        setLoadError(null);
        resolveAll();
        updateRectsNow();
        scheduleRects();
        return true;
      } catch (error) {
        const message = error instanceof Error && error.message ? error.message : t('toast.loadFailed');
        if (mode === 'initial') {
          setLoadError(message);
          toast.error(message);
        } else if (mode === 'manual') {
          toast.error(error instanceof Error && error.message ? error.message : t('toast.refreshFailed'));
        }
        return false;
      } finally {
        if (mode === 'initial') setLoading(false);
      }
    },
    [resolveAll, scheduleRects, shareToken, t, updateRectsNow],
  );
  fetchAnnotationsRef.current = fetchAnnotations;

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const ok = await fetchAnnotations('manual');
      if (ok) toast.success(t('toast.refreshed'));
    } finally {
      setRefreshing(false);
    }
  };

  const handleRetryIframe = () => {
    setIframeError(null);
    setIframeLoaded(false);
    setIframeState('loading');
    setReloadNonce((nonce) => nonce + 1);
    if (loadError) void fetchAnnotationsRef.current('initial');
  };

  const performLocate = (annotation: AnnotationItem, options: { scroll?: boolean } = {}) => {
    const targetPage = pagePathRef.current;
    setActiveAnnotationId(annotation.id);
    activeAnnotationIdRef.current = annotation.id;
    if (annotation.pagePath !== targetPage) {
      const nextUrl = buildPageUrl(normalizedAssetUrl, shareToken, annotation.pagePath);
      pendingLocateRef.current = { annotationId: annotation.id, scroll: options.scroll ?? true };
      const iframe = iframeRef.current;
      let win: Window | null = null;
      try {
        win = iframe?.contentWindow ?? null;
      } catch {
        win = null;
      }

      if (win && win.location && win.location.href !== 'about:blank') {
        try {
          const targetUrl = new URL(nextUrl, win.location.origin);
          if (
            targetUrl.origin === win.location.origin &&
            targetUrl.pathname === win.location.pathname &&
            targetUrl.search === win.location.search &&
            win.location.hash !== targetUrl.hash
          ) {
            // 同文档 hash 切换不重载 iframe，避免丢失 SPA 状态或因 iframeSrc 未变化而不触发跳转。
            win.location.hash = targetUrl.hash;
            return;
          }
          const lastPathSegment = targetUrl.pathname.split('/').filter(Boolean).pop() ?? '';
          const isStaticDocumentPath = lastPathSegment.includes('.');
          if (
            targetUrl.origin === win.location.origin &&
            !isStaticDocumentPath &&
            isIframeDocumentLoaded(iframe)
          ) {
            // 仅无扩展名的 history SPA 路由走 pushState 无刷新跳转，多页静态 HTML 必须触发真实文档导航。
            win.history.pushState(null, '', targetUrl.toString());
            const view = win as Window & typeof globalThis;
            const popEvent =
              typeof view.PopStateEvent === 'function'
                ? new view.PopStateEvent('popstate')
                : new view.Event('popstate');
            view.dispatchEvent(popEvent);
            return;
          }
          if (nextUrl === iframeSrc) {
            win.location.href = targetUrl.toString();
            return;
          }
        } catch {
          // Fall back to updating iframeSrc below.
        }
      }

      setIframeSrc(nextUrl);
      setIframeLoaded(false);
      setIframeState('loading');
      setIframeError(null);
      return;
    }
    const iframe = iframeRef.current;
    let doc: Document | null = null;
    let win: Window | null = null;
    try {
      doc = iframe?.contentDocument ?? null;
      win = iframe?.contentWindow ?? null;
    } catch {
      doc = null;
      win = null;
    }
    const resolution = doc
      ? resolveElementAnchor(annotation.anchor, doc, win)
      : { element: null, status: 'orphaned' as const };
    resolvedRef.current.set(annotation.id, { element: resolution.element, status: resolution.status });
    setLocationStatus((prev) => (prev[annotation.id] === resolution.status ? prev : { ...prev, [annotation.id]: resolution.status }));
    if (resolution.element && resolution.status === 'visible') {
      if (options.scroll && typeof resolution.element.scrollIntoView === 'function') {
        try {
          resolution.element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
        } catch {
          // Ignore scroll failures from prototype documents.
        }
      }
      triggerPulse(annotation.id);
    }
    updateRectsNow();
    scheduleRects();
  };
  locateRef.current = performLocate;

  freezeComposerRef.current = (element, clientX, clientY) => {
    const iframe = iframeRef.current;
    let doc: Document | null = null;
    let win: Window | null = null;
    try {
      doc = iframe?.contentDocument ?? null;
      win = iframe?.contentWindow ?? null;
    } catch {
      doc = null;
      win = null;
    }
    if (!doc || !win) return;
    const rect = readRelativeRect(element);
    if (!rect) return;
    const iframeBounds = iframe?.getBoundingClientRect();
    const viewportWidth = Math.round(
      iframeBounds?.width || containerSizeRef.current.width || window.innerWidth,
    );
    const viewportHeight = Math.round(
      iframeBounds?.height || containerSizeRef.current.height || window.innerHeight,
    );
    const anchor = captureElementAnchor(element, {
      pagePath: pagePathRef.current,
      device: deviceRef.current,
      clientX,
      clientY,
      viewportWidth,
      viewportHeight,
    });
    const nextComposer: ComposerState = {
      anchor,
      anchorRect: rect,
      elementLabel: describeElementLabel(element),
      pagePath: pagePathRef.current,
      viewport: {
        width: anchor.viewport.width || viewportWidth,
        height: anchor.viewport.height || viewportHeight,
      },
    };
    composerRef.current = nextComposer;
    composerElementRef.current = element;
    setComposer(nextComposer);
    setComposerRect(rect);
    setComposerKind(!allowCommentsRef.current && viewer.canCreateOwnerNote ? 'owner_note' : 'comment');
    hoverElementRef.current = null;
    setHoverInfo(null);
    holdInspectRef.current = false;
    setHoldInspect(false);
    inspectingRef.current = false;
  };

  handlersRef.current = {
    keyDown: (event, fromIframe) => {
      if (!fromIframe && isEditableTarget(event.target)) return;

      if (event.altKey && event.shiftKey) {
        if (composerRef.current) return;
        if (!holdInspectRef.current) {
          holdInspectRef.current = true;
          setHoldInspect(true);
          inspectingRef.current = true;
        }
        event.preventDefault();
        return;
      }

      if (event.key === 'Escape') {
        if (!fromIframe && isPortalTarget(event.target)) return;
        if (composerRef.current) {
          event.preventDefault();
          closeComposer();
          return;
        }
        if (inspectorActiveRef.current || holdInspectRef.current) {
          event.preventDefault();
          holdInspectRef.current = false;
          setHoldInspect(false);
          inspectorActiveRef.current = false;
          setInspectorActive(false);
          inspectingRef.current = false;
          clearHover();
        }
        return;
      }

      if (composerRef.current) return;
      if (!inspectorActiveRef.current && !holdInspectRef.current) return;

      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        const current = hoverElementRef.current;
        if (!current || !current.isConnected) return;
        event.preventDefault();
        const next = stepInspectTarget(current, event.key === 'ArrowUp' ? 'up' : 'down');
        if (next) {
          hoverElementRef.current = next;
          const rect = readRelativeRect(next);
          if (rect) {
            setHoverInfo({
              rect,
              label: `${describeElementLabel(next)} · ${Math.round(rect.width)}×${Math.round(rect.height)}`,
            });
          }
        }
        return;
      }

      if (event.key === 'Enter') {
        const current = hoverElementRef.current;
        if (!current || !current.isConnected) return;
        event.preventDefault();
        freezeComposerRef.current(current);
      }
    },
    keyUp: (event) => {
      const released = event.key === 'Alt' || event.key === 'Shift' || !event.altKey || !event.shiftKey;
      if (!released) return;
      if (holdInspectRef.current) {
        holdInspectRef.current = false;
        setHoldInspect(false);
        inspectingRef.current = Boolean(inspectorActiveRef.current) && !composerRef.current;
        if (!inspectorActiveRef.current) clearHover();
      }
    },
    resetHold: () => {
      if (!holdInspectRef.current) return;
      holdInspectRef.current = false;
      setHoldInspect(false);
      inspectingRef.current = Boolean(inspectorActiveRef.current) && !composerRef.current;
      if (!inspectorActiveRef.current) clearHover();
    },
  };

  const handleIframePointerMove = useCallback(
    (event: MouseEvent) => {
      if (composerRef.current) return;
      if (!inspectingRef.current) {
        if (hoverElementRef.current) clearHover();
        return;
      }
      const doc = iframeRef.current?.contentDocument;
      if (!doc) return;
      let raw: Element | null = null;
      try {
        raw = doc.elementFromPoint(event.clientX, event.clientY);
      } catch {
        raw = null;
      }
      const target = pickInspectableTarget(raw);
      if (!target) {
        if (hoverElementRef.current) clearHover();
        return;
      }
      if (hoverElementRef.current === target) return;
      hoverElementRef.current = target;
      const rect = readRelativeRect(target);
      if (!rect) {
        setHoverInfo(null);
        return;
      }
      setHoverInfo({
        rect,
        label: `${describeElementLabel(target)} · ${Math.round(rect.width)}×${Math.round(rect.height)}`,
      });
    },
    [clearHover],
  );

  const handleIframePointerDown = useCallback((event: MouseEvent) => {
    if (composerRef.current) return;
    if (!inspectingRef.current) return;
    const target = pickInspectableTarget(event.target as Element | null);
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === 'function') {
      event.stopImmediatePropagation();
    }
  }, []);

  const handleIframeClick = useCallback((event: MouseEvent) => {
    if (composerRef.current) return;
    if (!inspectingRef.current) return;
    const target = pickInspectableTarget(event.target as Element | null);
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === 'function') {
      event.stopImmediatePropagation();
    }
    freezeComposerRef.current(target, event.clientX, event.clientY);
  }, []);

  const handleIframeLoad = useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    cleanupIframeRef.current?.();
    cleanupIframeRef.current = null;

    let doc: Document | null = null;
    let win: Window | null = null;
    try {
      doc = iframe.contentDocument;
      win = iframe.contentWindow;
    } catch {
      doc = null;
      win = null;
    }
    if (!doc || !win || !doc.documentElement) {
      setIframeLoaded(true);
      setIframeState('error');
      setIframeError(t('stage.error'));
      return;
    }

    if (isPlainNotFoundDocument(doc)) {
      setIframeLoaded(false);
      setIframeState('error');
      setIframeError(t('stage.error'));
      return;
    }

    const nextPagePath = readPagePathFromWindow(win, shareToken);
    pagePathRef.current = nextPagePath;
    setPagePath(nextPagePath);
    closeComposer();
    clearHover();
    setIframeLoaded(true);
    setIframeState('ready');
    setIframeError(null);

    const applyRouteChange = () => {
      const updatedPath = readPagePathFromWindow(win!, shareToken);
      if (updatedPath !== pagePathRef.current) {
        pagePathRef.current = updatedPath;
        setPagePath(updatedPath);
        closeComposer();
        clearHover();
      }
      resolveAll();
      updateRectsNow();
      scheduleRects();

      const pending = pendingLocateRef.current;
      if (pending) {
        const target = annotationsRef.current.find((annotation) => annotation.id === pending.annotationId);
        if (target && target.pagePath === updatedPath) {
          pendingLocateRef.current = null;
          window.setTimeout(() => {
            locateRef.current(target, { scroll: pending.scroll });
          }, 0);
        }
      }
    };

    const onMove = (event: Event) => handleIframePointerMove(event as MouseEvent);
    const onPointerDown = (event: Event) => handleIframePointerDown(event as MouseEvent);
    const onClick = (event: Event) => handleIframeClick(event as MouseEvent);
    const onKeyDown = (event: Event) => handlersRef.current?.keyDown(event as KeyboardEvent, true);
    const onKeyUp = (event: Event) => handlersRef.current?.keyUp(event as KeyboardEvent);
    const onLayoutChange = () => scheduleRects();
    const onDomMutation = () => {
      scheduleRects();
      if (resolveTimerRef.current !== null) return;
      // 动态弹窗、Tab 或条件渲染切换时重新解析锚点，避免图钉停留在旧的 hidden/orphaned 缓存中。
      resolveTimerRef.current = window.setTimeout(() => {
        resolveTimerRef.current = null;
        resolveAll();
        updateRectsNow();
      }, 120);
    };

    doc.addEventListener('pointermove', onMove, true);
    doc.addEventListener('mousemove', onMove, true);
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('mousedown', onPointerDown, true);
    doc.addEventListener('click', onClick, true);
    doc.addEventListener('scroll', onLayoutChange, true);
    win.addEventListener('resize', onLayoutChange);
    win.addEventListener('keydown', onKeyDown, true);
    win.addEventListener('keyup', onKeyUp, true);
    win.addEventListener('popstate', applyRouteChange);
    win.addEventListener('hashchange', applyRouteChange);

    const restorePush = patchHistoryMethod(win, 'pushState', applyRouteChange);
    const restoreReplace = patchHistoryMethod(win, 'replaceState', applyRouteChange);

    let observer: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined' && doc.documentElement) {
      observer = new MutationObserver(onDomMutation);
      observer.observe(doc.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-hidden'],
      });
    }

    cleanupIframeRef.current = () => {
      doc!.removeEventListener('pointermove', onMove, true);
      doc!.removeEventListener('mousemove', onMove, true);
      doc!.removeEventListener('pointerdown', onPointerDown, true);
      doc!.removeEventListener('mousedown', onPointerDown, true);
      doc!.removeEventListener('click', onClick, true);
      doc!.removeEventListener('scroll', onLayoutChange, true);
      win!.removeEventListener('resize', onLayoutChange);
      win!.removeEventListener('keydown', onKeyDown, true);
      win!.removeEventListener('keyup', onKeyUp, true);
      win!.removeEventListener('popstate', applyRouteChange);
      win!.removeEventListener('hashchange', applyRouteChange);
      restorePush();
      restoreReplace();
      observer?.disconnect();
      if (resolveTimerRef.current !== null) {
        window.clearTimeout(resolveTimerRef.current);
        resolveTimerRef.current = null;
      }
    };

    resolveAll();
    updateRectsNow();
    scheduleRects();

    const pending = pendingLocateRef.current;
    if (pending) {
      pendingLocateRef.current = null;
      const target = annotationsRef.current.find((annotation) => annotation.id === pending.annotationId);
      if (target) {
        locateRef.current(target, { scroll: pending.scroll });
      }
    }
  }, [
    clearHover,
    closeComposer,
    handleIframeClick,
    handleIframePointerDown,
    handleIframePointerMove,
    resolveAll,
    scheduleRects,
    shareToken,
    updateRectsNow,
    t,
  ]);

  useEffect(() => {
    cleanupIframeRef.current?.();
    cleanupIframeRef.current = null;
    return () => {
      cleanupIframeRef.current?.();
      cleanupIframeRef.current = null;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
        pulseTimerRef.current = null;
      }
      if (initialDrawerTimerRef.current !== null) {
        window.clearTimeout(initialDrawerTimerRef.current);
        initialDrawerTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => handlersRef.current?.keyDown(event, false);
    const onKeyUp = (event: KeyboardEvent) => handlersRef.current?.keyUp(event);
    const onBlur = () => handlersRef.current?.resetHold();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') handlersRef.current?.resetHold();
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const measure = () => {
      const bounds = canvas.getBoundingClientRect();
      const next = { width: Math.round(bounds.width), height: Math.round(bounds.height) };
      setContainerSize((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    resolveAll();
    updateRectsNow();
    scheduleRects();
  }, [annotations, pagePath, resolvedDevice, resolveAll, scheduleRects, updateRectsNow]);

  useEffect(() => {
    updateRectsNow();
    scheduleRects();
  }, [containerSize, scheduleRects, updateRectsNow]);

  useEffect(() => {
    annotationsRef.current = [];
    setAnnotations([]);
    setActiveAnnotationId(null);
    activeAnnotationIdRef.current = null;
    setDrawerOpen(false);
    closeComposer();
    setLoadError(null);
    initialHandledRef.current = false;
    setIframeSrc(normalizedAssetUrl);
    setIframeLoaded(false);
    setIframeState('loading');
    setIframeError(null);
    pagePathRef.current = '/';
    setPagePath('/');
    void fetchAnnotationsRef.current('initial');
  }, [closeComposer, normalizedAssetUrl, shareToken]);

  useEffect(() => {
    const iframe = iframeRef.current;
    // 直链 SSR 页面中 iframe 可能在水合挂载 onLoad 前已完成加载，补做一次绑定。
    if (isIframeDocumentLoaded(iframe) && !cleanupIframeRef.current) {
      handleIframeLoad();
    }
    return () => {
      cleanupIframeRef.current?.();
      cleanupIframeRef.current = null;
    };
  }, [handleIframeLoad, iframeSrc, reloadNonce]);

  useEffect(() => {
    if (iframeState !== 'loading') return;
    const timer = window.setTimeout(() => {
      setIframeState((prev) => (prev === 'loading' ? 'timeout' : prev));
    }, IFRAME_LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [iframeState, iframeSrc, reloadNonce]);

  useEffect(() => {
    if (iframeState === 'error') {
      return;
    }
    const onFocus = () => {
      if (document.visibilityState === 'visible') void fetchAnnotationsRef.current('silent');
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void fetchAnnotationsRef.current('silent');
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void fetchAnnotationsRef.current('silent');
    }, REFRESH_INTERVAL_MS);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(interval);
    };
  }, [iframeState]);

  useEffect(() => {
    if (initialHandledRef.current) return;
    if (!initialAnnotationId) {
      initialHandledRef.current = true;
      return;
    }
    if (loading || !iframeLoaded) return;
    initialHandledRef.current = true;
    const target = annotations.find((annotation) => annotation.id === initialAnnotationId);
    if (!target) return;
    setActiveAnnotationId(target.id);
    activeAnnotationIdRef.current = target.id;
    locateRef.current(target, { scroll: true });
    // 仅桌面宽屏延迟打开抽屉，避免窄屏全屏抽屉一打开就遮住定位结果。
    if (window.innerWidth >= 1024) {
      initialDrawerTimerRef.current = window.setTimeout(() => {
        initialDrawerTimerRef.current = null;
        setDrawerOpen(true);
      }, 400);
    }
  }, [annotations, iframeLoaded, initialAnnotationId, loading]);

  const replaceAnnotation = (updated: AnnotationItem) => {
    commitAnnotations(annotationsRef.current.map((annotation) => (annotation.id === updated.id ? updated : annotation)));
  };

  const handleLocateFromDrawer = (annotation: AnnotationItem) => {
    locateRef.current(annotation, { scroll: true });
    setDrawerOpen(false);
  };

  const handlePinClick = (annotationId: string) => {
    const annotation = annotationsRef.current.find((item) => item.id === annotationId);
    if (!annotation) return;
    setActiveAnnotationId(annotationId);
    activeAnnotationIdRef.current = annotationId;
    setDrawerOpen(true);
    locateRef.current(annotation, { scroll: true });
  };

  const handleToggleInspector = () => {
    if (composerRef.current) return;
    const next = !inspectorActiveRef.current;
    inspectorActiveRef.current = next;
    setInspectorActive(next);
    if (next) {
      holdInspectRef.current = false;
      setHoldInspect(false);
      inspectingRef.current = true;
    } else {
      holdInspectRef.current = false;
      setHoldInspect(false);
      inspectingRef.current = false;
      clearHover();
    }
  };

  const handleCreate = async (input: ComposerSubmission): Promise<boolean> => {
    const activeComposer = composerRef.current;
    if (!activeComposer) return false;
    try {
      const created = await requestJson<AnnotationItem>(
        `/api/shares/${encodeURIComponent(shareToken)}/annotations`,
        {
          method: 'POST',
          body: JSON.stringify({
            kind: input.kind,
            category: input.category,
            content: input.content,
            anchor: activeComposer.anchor,
            ...(input.authorName ? { authorName: input.authorName } : {}),
            ...(input.authorRoleTag !== undefined ? { authorRoleTag: input.authorRoleTag } : {}),
          }),
        },
        t('toast.createFailed'),
      );
      commitAnnotations([...annotationsRef.current, created]);
      setActiveAnnotationId(created.id);
      activeAnnotationIdRef.current = created.id;
      toast.success(t('toast.created'));
      return true;
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : t('toast.createFailed'));
      return false;
    }
  };

  const handleEdit = async (
    annotation: AnnotationItem,
    input: { content: string; authorName?: string },
  ): Promise<boolean> => {
    try {
      const updated = await requestJson<AnnotationItem>(
        `/api/shares/${encodeURIComponent(shareToken)}/annotations/${encodeURIComponent(annotation.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            content: input.content,
            ...(input.authorName !== undefined ? { authorName: input.authorName } : {}),
          }),
        },
        t('toast.updateFailed'),
      );
      replaceAnnotation(updated);
      toast.success(t('toast.updated'));
      return true;
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : t('toast.updateFailed'));
      return false;
    }
  };

  const handleResolve = async (annotation: AnnotationItem, resolved: boolean): Promise<boolean> => {
    try {
      const guestName = !viewer.isAuthenticated ? readGuestProfile()?.authorName : undefined;
      const updated = await requestJson<AnnotationItem>(
        `/api/shares/${encodeURIComponent(shareToken)}/annotations/${encodeURIComponent(annotation.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status: resolved ? 'resolved' : 'open',
            ...(guestName ? { authorName: guestName } : {}),
          }),
        },
        t('toast.updateFailed'),
      );
      replaceAnnotation(updated);
      toast.success(resolved ? t('toast.resolveSuccess') : t('toast.reopenSuccess'));
      return true;
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : t('toast.updateFailed'));
      return false;
    }
  };

  const handleToggleKind = async (annotation: AnnotationItem): Promise<boolean> => {
    try {
      const updated = await requestJson<AnnotationItem>(
        `/api/shares/${encodeURIComponent(shareToken)}/annotations/${encodeURIComponent(annotation.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ kind: annotation.kind === 'owner_note' ? 'comment' : 'owner_note' }),
        },
        t('toast.updateFailed'),
      );
      replaceAnnotation(updated);
      toast.success(t('toast.updated'));
      return true;
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : t('toast.updateFailed'));
      return false;
    }
  };

  const handleDelete = async (annotation: AnnotationItem): Promise<boolean> => {
    try {
      await requestJson<null>(
        `/api/shares/${encodeURIComponent(shareToken)}/annotations/${encodeURIComponent(annotation.id)}`,
        { method: 'DELETE' },
        t('toast.deleteFailed'),
      );
      commitAnnotations(annotationsRef.current.filter((item) => item.id !== annotation.id));
      if (activeAnnotationIdRef.current === annotation.id) {
        activeAnnotationIdRef.current = null;
        setActiveAnnotationId(null);
      }
      toast.success(t('toast.deleted'));
      return true;
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : t('toast.deleteFailed'));
      return false;
    }
  };

  const handleCreateReply = async (
    annotation: AnnotationItem,
    input: { content: string; authorName?: string; authorRoleTag?: AnnotationRoleTag | null },
  ): Promise<AnnotationReplyItem | null> => {
    try {
      const created = await requestJson<AnnotationReplyItem>(
        `/api/shares/${encodeURIComponent(shareToken)}/annotations/${encodeURIComponent(annotation.id)}/replies`,
        {
          method: 'POST',
          body: JSON.stringify({
            content: input.content,
            ...(input.authorName ? { authorName: input.authorName } : {}),
            ...(input.authorRoleTag !== undefined ? { authorRoleTag: input.authorRoleTag } : {}),
          }),
        },
        t('toast.replyCreateFailed'),
      );
      commitAnnotations(
        annotationsRef.current.map((item) =>
          item.id === annotation.id ? { ...item, replies: [...item.replies, created] } : item,
        ),
      );
      toast.success(t('toast.replyCreated'));
      return created;
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : t('toast.replyCreateFailed'));
      return null;
    }
  };

  const handleEditReply = async (
    annotation: AnnotationItem,
    reply: AnnotationReplyItem,
    input: { content: string; authorName?: string },
  ): Promise<boolean> => {
    try {
      const updated = await requestJson<AnnotationReplyItem>(
        `/api/shares/${encodeURIComponent(shareToken)}/replies/${encodeURIComponent(reply.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            content: input.content,
            ...(input.authorName !== undefined ? { authorName: input.authorName } : {}),
          }),
        },
        t('toast.replyUpdateFailed'),
      );
      commitAnnotations(
        annotationsRef.current.map((item) =>
          item.id === annotation.id
            ? { ...item, replies: item.replies.map((entry) => (entry.id === reply.id ? updated : entry)) }
            : item,
        ),
      );
      toast.success(t('toast.replyUpdated'));
      return true;
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : t('toast.replyUpdateFailed'));
      return false;
    }
  };

  const handleDeleteReply = async (annotation: AnnotationItem, reply: AnnotationReplyItem): Promise<boolean> => {
    try {
      await requestJson<null>(
        `/api/shares/${encodeURIComponent(shareToken)}/replies/${encodeURIComponent(reply.id)}`,
        { method: 'DELETE' },
        t('toast.replyDeleteFailed'),
      );
      commitAnnotations(
        annotationsRef.current.map((item) =>
          item.id === annotation.id
            ? { ...item, replies: item.replies.filter((entry) => entry.id !== reply.id) }
            : item,
        ),
      );
      toast.success(t('toast.replyDeleted'));
      return true;
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : t('toast.replyDeleteFailed'));
      return false;
    }
  };

  const visiblePins = useMemo(
    () =>
      annotations.flatMap((annotation) => {
        if (annotation.pagePath !== pagePath) return [];
        const rect = rects[annotation.id];
        return rect ? [{ annotation, rect }] : [];
      }),
    [annotations, pagePath, rects],
  );

  const activeAnnotation = activeAnnotationId
    ? annotations.find((annotation) => annotation.id === activeAnnotationId) ?? null
    : null;
  const activeRect =
    activeAnnotation && activeAnnotation.pagePath === pagePath ? rects[activeAnnotation.id] ?? null : null;
  const activePulse = Boolean(activeAnnotationId && pulseAnnotationId === activeAnnotationId);

  return (
    <div className={cn('relative shrink-0 overflow-hidden', DEVICE_SHELL_CLASSES[resolvedDevice], className)}>
      <div ref={canvasRef} className="relative size-full overflow-hidden bg-white">
        <iframe
          key={`${iframeSrc}-${reloadNonce}`}
          ref={iframeRef}
          src={iframeSrc}
          title={`${productName} ${version}`}
          className={cn('size-full border-0 bg-white', effectiveInspecting && 'cursor-crosshair')}
          onLoad={handleIframeLoad}
          onMouseLeave={clearHover}
          suppressHydrationWarning
        />

        <AnnotationOverlay
          containerSize={containerSize}
          hoverInfo={composer ? null : hoverInfo}
          composerRect={composer ? composerRect : null}
          composerKind={composer ? composerKind : null}
          pins={visiblePins}
          activeAnnotationId={activeAnnotationId}
          activeAnnotationKind={activeAnnotation?.kind ?? null}
          activeRect={activeRect}
          activePulse={activePulse}
          showPins={showPins}
          onPinClick={handlePinClick}
        />

        {iframeState !== 'ready' ? (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            <div className="flex items-center gap-2 rounded-lg border border-border bg-background/95 px-3 py-2 text-xs text-muted-foreground shadow-sm backdrop-blur">
              {iframeState === 'loading' ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  <span>{t('stage.loading')}</span>
                </>
              ) : (
                <>
                  <span className="text-foreground">
                    {iframeState === 'timeout' ? t('stage.timeout') : iframeError ?? t('stage.error')}
                  </span>
                  <button
                    type="button"
                    className="pointer-events-auto inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground shadow-sm transition-colors hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={handleRetryIframe}
                  >
                    <RotateCw className="size-3" aria-hidden="true" />
                    {iframeState === 'timeout' ? t('stage.retry') : t('stage.reload')}
                  </button>
                </>
              )}
            </div>
          </div>
        ) : null}

        {composer && composerRect ? (
          <AnnotationComposer
            anchor={composer.anchor}
            anchorRect={composerRect}
            elementLabel={composer.elementLabel}
            pagePath={composer.pagePath}
            viewport={composer.viewport}
            containerSize={containerSize}
            isAuthenticated={viewer.isAuthenticated}
            canCreateOwnerNote={viewer.canCreateOwnerNote}
            allowComments={allowComments}
            onSubmit={handleCreate}
            onKindChange={setComposerKind}
            onCancel={closeComposer}
          />
        ) : null}

        <AnnotationToolbar
          inspectorActive={inspectorActive}
          onToggleInspector={handleToggleInspector}
          showPins={showPins}
          onTogglePins={() => setShowPins((prev) => !prev)}
          openCount={annotations.filter((annotation) => annotation.status === 'open').length}
          onOpenDrawer={() => setDrawerOpen(true)}
          device={resolvedDevice}
          onDeviceChange={hideDeviceSwitcher ? undefined : handleDeviceChange}
          onRefresh={handleRefresh}
          refreshing={refreshing}
          shareUrl={shareUrl}
          canCreateOwnerNote={viewer.canCreateOwnerNote}
          allowComments={allowComments}
          collapsed={toolbarCollapsed}
          onToggleCollapsed={() => setToolbarCollapsed((prev) => !prev)}
        />

        <AnnotationDrawer
          open={drawerOpen}
          onOpenChange={setDrawerOpen}
          annotations={annotations}
          loading={loading}
          loadError={loadError}
          onRetry={() => {
            setLoadError(null);
            void fetchAnnotations('initial');
          }}
          productName={productName}
          version={version}
          pagePath={pagePath}
          activeAnnotationId={activeAnnotationId}
          locationStatus={locationStatus}
          onLocate={handleLocateFromDrawer}
          canCreateOwnerNote={viewer.canCreateOwnerNote}
          allowComments={allowComments}
          isAuthenticated={viewer.isAuthenticated}
          shareUrl={shareUrl}
          managementHref={viewer.canManageShare ? managementHref : undefined}
          onResolve={handleResolve}
          onToggleKind={handleToggleKind}
          onEdit={handleEdit}
          onDelete={handleDelete}
          onCreateReply={handleCreateReply}
          onEditReply={handleEditReply}
          onDeleteReply={handleDeleteReply}
        />
      </div>
    </div>
  );
}
