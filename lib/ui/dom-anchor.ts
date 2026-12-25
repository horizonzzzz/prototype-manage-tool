export type DomAnchorDeviceMode = 'desktop' | 'tablet' | 'mobile';

export type DomAnnotationAnchor = {
  pagePath: string;
  stableTestId?: string;
  elementId?: string;
  cssSelector: string;
  xpath: string;
  tagName: string;
  role?: string;
  ariaLabel?: string;
  textSnippet?: string;
  ancestorHints?: string[];
  rectInElement: { xRatio: number; yRatio: number };
  viewport: { width: number; height: number; device: DomAnchorDeviceMode };
  elementRect: { width: number; height: number };
};

export type DomAnchorConfidence = 'exact' | 'high' | 'medium' | 'fuzzy' | 'none';

export type DomAnchorResolution = {
  element: Element | null;
  confidence: DomAnchorConfidence;
  status: 'visible' | 'hidden' | 'orphaned';
};

const HTML_NS_TAGS = new Set([
  'path',
  'circle',
  'rect',
  'line',
  'polygon',
  'polyline',
  'ellipse',
  'g',
  'use',
]);

const VOLATILE_CLASS_PATTERNS = [
  /__[a-zA-Z0-9_-]{4,}/,
  /css-[a-z0-9]{5,}/i,
  /sc-[a-zA-Z]{4,}/,
  /\[[^\]]*\]/,
  /^[a-zA-Z0-9_-]+:/,
  /^-?(?:p|m|px|py|pt|pb|pl|pr|mx|my|mt|mb|ml|mr|w|h|min-w|max-w|min-h|max-h|gap|top|left|right|bottom|inset|text|font|leading|tracking|bg|border|rounded|shadow|opacity|z|flex|grid|col|row|items|justify|self|overflow|cursor)-/,
];

// 裸 Tailwind 工具类没有连字符，正则无法覆盖；按完整 token 精确过滤，避免误伤语义类名。
const VOLATILE_CLASS_TOKENS = new Set([
  'flex',
  'inline-flex',
  'grid',
  'inline-grid',
  'block',
  'inline-block',
  'inline',
  'hidden',
  'relative',
  'absolute',
  'fixed',
  'sticky',
  'static',
  'border',
  'rounded',
  'shadow',
  'truncate',
  'uppercase',
  'lowercase',
  'capitalize',
  'underline',
  'italic',
  'sr-only',
  'not-sr-only',
  'container',
  'contents',
  'visible',
  'invisible',
  'collapse',
  'table',
  'flow-root',
  'isolate',
  'antialiased',
  'subpixel-antialiased',
]);

function getTagName(element: Element): string {
  return (element.tagName || '').toLowerCase();
}

function getClassTokens(element: Element): string[] {
  const raw = element.getAttribute?.('class') ?? '';
  return raw.split(/\s+/).filter(Boolean);
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.min(1, Math.max(0, value));
}

function collapseWhitespace(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

function escapeCssIdent(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    const safe = /[a-zA-Z0-9_-]/.test(ch) && !(i === 0 && /[0-9]/.test(ch));
    out += safe ? ch : `\\${ch}`;
  }
  return out;
}

function escapeAttrValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function safeQueryAll(doc: Document | null | undefined, selector: string): Element[] {
  if (!doc || typeof doc.querySelectorAll !== 'function' || !selector) return [];
  try {
    if (selector.length > 1000) return [];
    return Array.from(doc.querySelectorAll(selector));
  } catch {
    return [];
  }
}

export function normalizePrototypePagePath(
  locationLike: { pathname: string; search?: string; hash?: string },
  assetBasePrefix?: string,
): string {
  let pathname = locationLike.pathname || '/';

  if (assetBasePrefix) {
    let prefix = assetBasePrefix.startsWith('/') ? assetBasePrefix : `/${assetBasePrefix}`;
    if (prefix.length > 1 && prefix.endsWith('/')) prefix = prefix.slice(0, -1);
    if (prefix !== '/' && (pathname === prefix || pathname.startsWith(`${prefix}/`))) {
      pathname = pathname.slice(prefix.length) || '/';
    }
  } else {
    pathname = pathname.replace(/^\/p\/[^/]+/, '') || '/';
  }

  if (pathname === '' || pathname === '/' || pathname === '/index.html') {
    pathname = '/';
  }
  if (!pathname.startsWith('/')) pathname = `/${pathname}`;

  const rawSearch = (locationLike.search ?? '').replace(/^\?/, '');
  const pairs = rawSearch
    .split('&')
    .map((pair) => pair.trim())
    .filter((pair) => {
      if (!pair) return false;
      const key = pair.split('=')[0];
      return Boolean(key) && !key.startsWith('utm_');
    })
    .sort();

  const search = pairs.length > 0 ? `?${pairs.join('&')}` : '';
  const rawHash = locationLike.hash ?? '';
  // 将空 hash 写法（# / #/）统一归并到根路径，避免 SPA 初始无 hash 与回到首页不一致。
  const strippedHash = rawHash === '#' || rawHash === '#/' ? '' : rawHash;
  const hash = strippedHash ? (strippedHash.startsWith('#') ? strippedHash : `#${strippedHash}`) : '';

  return `${pathname}${search}${hash}`;
}

export function isVolatileClassName(className: string): boolean {
  const tokens = (className ?? '').trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  return tokens.some(
    (token) =>
      VOLATILE_CLASS_TOKENS.has(token) ||
      VOLATILE_CLASS_PATTERNS.some((pattern) => pattern.test(token)),
  );
}

export function isStableElementId(id: string): boolean {
  if (!id) return false;
  if (/^:r[0-9a-z]+:$/i.test(id) || /^:R[0-9a-z]+:$/.test(id)) return false;
  if (/^\d+$/.test(id)) return false;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return false;
  if (/[0-9a-f]{12,}/i.test(id)) return false;
  return true;
}

export function pickInspectableTarget(element: Element | null): Element | null {
  if (!element) return null;
  const tag = getTagName(element);
  if (tag === 'html') return null;

  if (HTML_NS_TAGS.has(tag)) {
    let cursor: Element | null = element.parentElement ?? null;
    while (cursor) {
      if (getTagName(cursor) === 'svg') return cursor;
      cursor = cursor.parentElement ?? null;
    }
    return element;
  }

  return element;
}

export function buildCssSelector(element: Element, doc: Document): string {
  const docRef = doc ?? (element.ownerDocument as Document | undefined) ?? null;

  for (const attr of ['data-testid', 'data-cy', 'data-test']) {
    const value = element.getAttribute?.(attr);
    if (value) {
      const selector = `[${attr}="${escapeAttrValue(value)}"]`;
      if (safeQueryAll(docRef, selector).length === 1) return selector;
    }
  }

  const id = element.getAttribute?.('id');
  if (id && isStableElementId(id)) {
    const selector = `#${escapeCssIdent(id)}`;
    if (safeQueryAll(docRef, selector).length === 1) return selector;
  }

  const parts: string[] = [];
  let cursor: Element | null = element;

  while (cursor) {
    const tag = getTagName(cursor);
    if (!tag || tag === 'html') break;

    let part = tag;

    const classes = getClassTokens(cursor).filter((token) => !isVolatileClassName(token)).slice(0, 2);
    if (classes.length > 0) {
      part += classes.map((token) => `.${escapeCssIdent(token)}`).join('');
    }

    const parent: Element | null = cursor.parentElement ?? null;
    if (parent) {
      const sameTagSiblings = Array.from(parent.children ?? []).filter(
        (sibling) => getTagName(sibling) === tag,
      );
      if (sameTagSiblings.length > 1) {
        const index = sameTagSiblings.indexOf(cursor) + 1;
        if (index > 0) part += `:nth-of-type(${index})`;
      }
    }

    parts.unshift(part);
    const selector = parts.join(' > ');
    if (safeQueryAll(docRef, selector).length === 1) {
      return selector.slice(0, 1000);
    }

    if (tag === 'body' || !parent || getTagName(parent) === 'html') break;
    cursor = parent;
  }

  return parts.join(' > ').slice(0, 1000);
}

export function buildXPath(element: Element): string {
  const segments: string[] = [];
  let cursor: Element | null = element;

  while (cursor) {
    const tag = getTagName(cursor);
    if (!tag) break;
    if (tag === 'html') {
      segments.unshift('/html');
      break;
    }

    const parent: Element | null = cursor.parentElement ?? null;
    let index = 1;
    if (parent) {
      const sameTagSiblings = Array.from(parent.children ?? []).filter(
        (sibling) => getTagName(sibling) === tag,
      );
      const found = sameTagSiblings.indexOf(cursor);
      index = found >= 0 ? found + 1 : 1;
    }

    segments.unshift(tag === 'body' ? '/body' : `/${tag}[${index}]`);
    cursor = parent;
  }

  return segments.join('').slice(0, 1000);
}

function buildAncestorDescriptor(element: Element): string {
  const tag = getTagName(element);
  const role = element.getAttribute?.('role') ?? '';
  const aria = element.getAttribute?.('aria-label') ?? '';
  const text = collapseWhitespace(element.textContent).slice(0, 40);
  const parts = [role, aria, text].filter(Boolean);
  const descriptor = parts.length > 0 ? `${tag}[${parts.join('|')}]` : tag;
  return descriptor.slice(0, 160);
}

export function captureElementAnchor(
  element: Element,
  options: {
    pagePath: string;
    device: DomAnchorDeviceMode;
    clientX?: number;
    clientY?: number;
    viewportWidth?: number;
    viewportHeight?: number;
  },
): DomAnnotationAnchor {
  const ownerDoc = (element.ownerDocument ?? (typeof document !== 'undefined' ? document : null)) as Document | null;
  const win = ownerDoc?.defaultView ?? (typeof window !== 'undefined' ? window : null);

  let stableTestId: string | undefined;
  for (const attr of ['data-testid', 'data-cy', 'data-test']) {
    const value = element.getAttribute?.(attr);
    if (value) {
      stableTestId = value;
      break;
    }
  }

  const rawId = element.getAttribute?.('id') ?? '';
  const elementId = rawId && isStableElementId(rawId) ? rawId : undefined;

  const rect = element.getBoundingClientRect?.() ?? {
    left: 0,
    top: 0,
    width: 0,
    height: 0,
  };

  let xRatio = 0.5;
  let yRatio = 0.5;
  if (
    typeof options.clientX === 'number' &&
    typeof options.clientY === 'number' &&
    rect.width > 0 &&
    rect.height > 0
  ) {
    xRatio = clamp01((options.clientX - rect.left) / rect.width);
    yRatio = clamp01((options.clientY - rect.top) / rect.height);
  }

  const ancestorHints: string[] = [];
  let cursor: Element | null = element.parentElement ?? null;
  while (cursor && ancestorHints.length < 3) {
    const tag = getTagName(cursor);
    if (tag === 'html') break;
    ancestorHints.push(buildAncestorDescriptor(cursor));
    cursor = cursor.parentElement ?? null;
  }

  const textSnippet = collapseWhitespace(element.textContent).slice(0, 120) || undefined;
  const role = element.getAttribute?.('role') ?? undefined;
  const ariaLabel = element.getAttribute?.('aria-label') ?? undefined;

  return {
    pagePath: options.pagePath,
    stableTestId,
    elementId,
    cssSelector: buildCssSelector(element, ownerDoc as Document),
    xpath: buildXPath(element),
    tagName: getTagName(element),
    role: role || undefined,
    ariaLabel: ariaLabel || undefined,
    textSnippet,
    ancestorHints,
    rectInElement: { xRatio, yRatio },
    viewport: {
      width: options.viewportWidth ?? win?.innerWidth ?? 0,
      height: options.viewportHeight ?? win?.innerHeight ?? 0,
      device: options.device,
    },
    elementRect: {
      width: rect.width ?? 0,
      height: rect.height ?? 0,
    },
  };
}

export function isElementVisible(element: Element, win?: Window | null): boolean {
  if ('isConnected' in element && typeof (element as { isConnected?: unknown }).isConnected === 'boolean') {
    if ((element as { isConnected: boolean }).isConnected === false) return false;
  }

  if (typeof element.getBoundingClientRect === 'function') {
    const rect = element.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return false;
  }

  if (typeof element.hasAttribute === 'function' && element.hasAttribute('hidden')) return false;
  if (typeof element.hasAttribute !== 'function') {
    const hiddenAttr = element.getAttribute?.('hidden');
    if (hiddenAttr !== null && hiddenAttr !== undefined) return false;
  }

  const ownerDoc = element.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
  const winRef = win ?? ownerDoc?.defaultView ?? (typeof window !== 'undefined' ? window : null);
  if (winRef && typeof winRef.getComputedStyle === 'function') {
    let cursor: Element | null = element;
    while (cursor) {
      let style: CSSStyleDeclaration | null = null;
      try {
        style = winRef.getComputedStyle(cursor);
      } catch {
        style = null;
      }
      if (style) {
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          return false;
        }
      }
      cursor = cursor.parentElement ?? null;
    }
  }

  return true;
}

function ancestorMatchesHint(ancestor: Element, hint: string): boolean {
  const tag = getTagName(ancestor);
  const open = hint.indexOf('[');
  if (open < 0) return hint.toLowerCase() === tag;
  const close = hint.lastIndexOf(']');
  const hintTag = hint.slice(0, open).toLowerCase();
  if (hintTag !== tag) return false;
  const inner = close > open ? hint.slice(open + 1, close) : '';
  const parts = inner.split('|').filter(Boolean);
  if (parts.length === 0) return true;

  const role = ancestor.getAttribute?.('role') ?? '';
  const aria = ancestor.getAttribute?.('aria-label') ?? '';
  const text = collapseWhitespace(ancestor.textContent);

  return parts.every(
    (part) => part === role || part === aria || (text.length > 0 && (text.includes(part) || part.includes(text))),
  );
}

function checkSelectorSemantics(candidate: Element, anchor: DomAnnotationAnchor): boolean {
  if (anchor.role && (candidate.getAttribute?.('role') ?? '') !== anchor.role) return false;
  if (anchor.ariaLabel && (candidate.getAttribute?.('aria-label') ?? '') !== anchor.ariaLabel) return false;

  const snippet = collapseWhitespace(anchor.textSnippet);
  if (snippet) {
    const candidateText = collapseWhitespace(candidate.textContent);
    // 候选元素为空文本时也判定不兼容，避免列表行/按钮被空占位元素误绑。
    if (!candidateText) return false;
    if (!candidateText.includes(snippet) && !snippet.includes(candidateText)) return false;
  }

  return true;
}

function matchesSemantics(candidate: Element, anchor: DomAnnotationAnchor): boolean {
  if (anchor.role && (candidate.getAttribute?.('role') ?? '') !== anchor.role) return false;
  if (anchor.ariaLabel && (candidate.getAttribute?.('aria-label') ?? '') !== anchor.ariaLabel) return false;

  const snippet = collapseWhitespace(anchor.textSnippet);
  if (snippet) {
    const candidateText = collapseWhitespace(candidate.textContent);
    if (!candidateText) return false;
    if (!candidateText.includes(snippet) && !snippet.includes(candidateText)) return false;
  }

  const hints = (anchor.ancestorHints ?? []).filter((hint) => hint.trim());
  if (hints.length > 0) {
    let matched = false;
    let cursor: Element | null = candidate.parentElement ?? null;
    while (cursor) {
      const node: Element = cursor;
      if (hints.some((hint) => ancestorMatchesHint(node, hint))) {
        matched = true;
        break;
      }
      cursor = node.parentElement ?? null;
    }
    if (!matched) return false;
  }

  return true;
}

function resolutionFor(
  element: Element | null,
  confidence: DomAnchorConfidence,
  win?: Window | null,
): DomAnchorResolution {
  if (!element) return { element: null, confidence: 'none', status: 'orphaned' };
  return {
    element,
    confidence,
    status: isElementVisible(element, win) ? 'visible' : 'hidden',
  };
}

function queryUniqueByTestId(anchor: DomAnnotationAnchor, doc: Document): Element | null {
  if (!anchor.stableTestId) return null;
  const value = escapeAttrValue(anchor.stableTestId);
  const seen = new Set<Element>();
  for (const attr of ['data-testid', 'data-cy', 'data-test']) {
    for (const match of safeQueryAll(doc, `[${attr}="${value}"]`)) seen.add(match);
  }
  return seen.size === 1 ? Array.from(seen)[0] : null;
}

function queryXPathMatch(anchor: DomAnnotationAnchor, doc: Document): Element | null {
  if (typeof doc.evaluate !== 'function' || !anchor.xpath) return null;
  try {
    const result = doc.evaluate(anchor.xpath, doc, null, 9, null);
    let node: Node | null = null;
    if (result && 'singleNodeValue' in result) {
      node = (result as { singleNodeValue: Node | null }).singleNodeValue;
    }
    if (!node && result && typeof (result as { snapshotLength?: number }).snapshotLength === 'number') {
      const snapshot = result as { snapshotLength: number; snapshotItem: (i: number) => Node | null };
      if (snapshot.snapshotLength === 1) node = snapshot.snapshotItem(0);
    }
    if (!node || (node as Node).nodeType !== 1) return null;
    // SAFETY: nodeType === 1 guarantees a DOM Element; TypeScript does not narrow Node by nodeType.
    const el = node as unknown as Element;
    return getTagName(el) === anchor.tagName.toLowerCase() ? el : null;
  } catch {
    return null;
  }
}

export function resolveElementAnchor(
  anchor: DomAnnotationAnchor,
  doc: Document,
  win?: Window | null,
): DomAnchorResolution {
  if (!anchor || !doc) return { element: null, confidence: 'none', status: 'orphaned' };

  const byTestId = queryUniqueByTestId(anchor, doc);
  if (byTestId) return resolutionFor(byTestId, 'exact', win);

  if (anchor.elementId && isStableElementId(anchor.elementId)) {
    const matches = safeQueryAll(doc, `#${escapeCssIdent(anchor.elementId)}`);
    if (matches.length === 1) return resolutionFor(matches[0], 'exact', win);
  }

  if (anchor.cssSelector) {
    const matches = safeQueryAll(doc, anchor.cssSelector);
    if (
      matches.length === 1 &&
      getTagName(matches[0]) === anchor.tagName.toLowerCase() &&
      checkSelectorSemantics(matches[0], anchor)
    ) {
      let confidence: DomAnchorConfidence = 'exact';
      if (anchor.textSnippet) {
        const candidateText = collapseWhitespace(matches[0].textContent);
        const expected = collapseWhitespace(anchor.textSnippet);
        if (candidateText && expected && candidateText !== expected) confidence = 'high';
      }
      return resolutionFor(matches[0], confidence, win);
    }
  }

  const byXPath = queryXPathMatch(anchor, doc);
  if (byXPath && checkSelectorSemantics(byXPath, anchor)) {
    return resolutionFor(byXPath, 'medium', win);
  }


  const tag = anchor.tagName.toLowerCase();
  const candidates = safeQueryAll(doc, tag);
  const semanticMatches = candidates.filter((candidate) => matchesSemantics(candidate, anchor));
  if (semanticMatches.length === 1) return resolutionFor(semanticMatches[0], 'fuzzy', win);

  return { element: null, confidence: 'none', status: 'orphaned' };
}

export function describeElementLabel(element: Element): string {
  const tag = getTagName(element);
  const firstClass = getClassTokens(element)[0];
  return firstClass ? `${tag}.${firstClass}` : tag;
}

export function stepInspectTarget(current: Element, direction: 'up' | 'down'): Element | null {
  if (direction === 'up') {
    const parent: Element | null = current.parentElement ?? null;
    if (!parent) return null;
    if (getTagName(parent) === 'html') return null;
    return parent;
  }

  const children = Array.from(current.children ?? []);
  if (children.length === 0) return null;

  for (const child of children) {
    if (typeof child.getBoundingClientRect !== 'function') return children[0];
    const rect = child.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return child;
  }

  return null;
}
