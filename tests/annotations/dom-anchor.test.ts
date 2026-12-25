import { describe, expect, it, vi } from 'vitest';

import {
  buildCssSelector,
  buildXPath,
  captureElementAnchor,
  describeElementLabel,
  isElementVisible,
  isStableElementId,
  isVolatileClassName,
  normalizePrototypePagePath,
  pickInspectableTarget,
  resolveElementAnchor,
  stepInspectTarget,
  type DomAnnotationAnchor,
} from '@/lib/ui/dom-anchor';
import {
  GUEST_PROFILE_STORAGE_KEY,
  buildShareAnnotationDeepLink,
  copyAnnotationLink,
  parseApiErrorMessage,
  readGuestProfile,
  writeGuestProfile,
} from '@/lib/ui/annotation-client';

type MockRect = {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
  x: number;
  y: number;
  toJSON: () => Record<string, unknown>;
};

type MockComputedStyle = { display?: string; visibility?: string; opacity?: string };

type MockElementOptions = {
  id?: string;
  classes?: string;
  attrs?: Record<string, string>;
  text?: string;
  rect?: Partial<MockRect>;
  computedStyle?: MockComputedStyle;
  connected?: boolean;
};

class MockElement {
  tagName: string;
  parentElement: MockElement | null = null;
  children: MockElement[] = [];
  attributes = new Map<string, string>();
  textContent = '';
  ownerDocument: MockDocument;
  nodeType = 1;
  isConnected: boolean;
  computedStyle: MockComputedStyle = {};
  rect: MockRect;

  constructor(tagName: string, doc: MockDocument, options: MockElementOptions = {}) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = doc;
    this.isConnected = options.connected ?? true;
    this.rect = {
      left: 0,
      top: 0,
      width: 100,
      height: 40,
      right: 100,
      bottom: 40,
      x: 0,
      y: 0,
      toJSON: () => ({ ...this.rect }),
      ...options.rect,
    };
    if (options.id) this.setAttribute('id', options.id);
    if (options.classes) this.setAttribute('class', options.classes);
    if (options.attrs) {
      for (const [name, value] of Object.entries(options.attrs)) this.setAttribute(name, value);
    }
    if (options.text) this.textContent = options.text;
    if (options.computedStyle) this.computedStyle = options.computedStyle;
  }

  getAttribute(name: string): string | null {
    const value = this.attributes.get(name);
    return value === undefined ? null : value;
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }

  appendChild(child: MockElement) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  getBoundingClientRect(): MockRect {
    return this.rect;
  }
}

function unescapeCss(value: string): string {
  return value.replace(/\\(.)/g, '$1');
}

type SelectorSegment = { part: string; combinator: ' ' | '>' };

function parseSelector(selector: string): SelectorSegment[] | null {
  if (!selector) return null;
  const segments: SelectorSegment[] = [];
  let current = '';
  let combinator: ' ' | '>' = ' ';
  let bracket = 0;
  let paren = 0;
  let quote: string | null = null;

  const flush = () => {
    const trimmed = current.trim();
    current = '';
    if (!trimmed) return;
    segments.push({ part: trimmed, combinator });
    combinator = ' ';
  };

  for (const ch of selector) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '[') bracket += 1;
    if (ch === ']') bracket -= 1;
    if (ch === '(') paren += 1;
    if (ch === ')') paren -= 1;
    if (bracket === 0 && paren === 0 && (ch === ' ' || ch === '>' || ch === '\t' || ch === '\n')) {
      flush();
      if (ch === '>') combinator = '>';
      continue;
    }
    current += ch;
  }
  flush();
  return segments.length > 0 ? segments : null;
}

function matchCompound(element: MockElement, part: string): boolean {
  const pattern = /([a-zA-Z][\w-]*)|#((?:\\.|[^.#:\[\s])+)|\.((?:\\.|[^.#:\[\s])+)|\[([^\]]+)\]|:nth-of-type\((\d+)\)/gy;
  let index = 0;
  let matchedAny = false;

  while (index < part.length) {
    pattern.lastIndex = index;
    const match = pattern.exec(part);
    if (!match) return false;
    matchedAny = true;
    index = pattern.lastIndex;

    if (match[1]) {
      if (element.tagName.toLowerCase() !== match[1].toLowerCase()) return false;
    } else if (match[2]) {
      if (element.getAttribute('id') !== unescapeCss(match[2])) return false;
    } else if (match[3]) {
      const classes = (element.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
      if (!classes.includes(unescapeCss(match[3]))) return false;
    } else if (match[4]) {
      const attr = match[4];
      const eq = attr.indexOf('=');
      if (eq < 0) {
        if (!element.hasAttribute(attr.trim())) return false;
      } else {
        const name = attr.slice(0, eq).trim();
        let value = attr.slice(eq + 1).trim();
        if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
        if (element.getAttribute(name) !== unescapeCss(value)) return false;
      }
    } else if (match[5]) {
      const position = Number(match[5]);
      const parent = element.parentElement;
      const siblings = parent ? parent.children.filter((child) => child.tagName === element.tagName) : [];
      if (siblings.indexOf(element) + 1 !== position) return false;
    }
  }

  return matchedAny;
}

function matchSelector(element: MockElement, selector: string): boolean {
  const segments = parseSelector(selector);
  if (!segments) return false;

  const matchAt = (current: MockElement | null, index: number): boolean => {
    if (!current || !matchCompound(current, segments[index].part)) return false;
    if (index === 0) return true;
    if (segments[index].combinator === '>') {
      return matchAt(current.parentElement, index - 1);
    }
    let ancestor = current.parentElement;
    while (ancestor) {
      if (matchAt(ancestor, index - 1)) return true;
      ancestor = ancestor.parentElement;
    }
    return false;
  };

  return matchAt(element, segments.length - 1);
}

class MockDocument {
  documentElement: MockElement;
  body: MockElement;
  defaultView: {
    innerWidth: number;
    innerHeight: number;
    getComputedStyle?: (element: MockElement) => MockComputedStyle;
  };

  constructor() {
    this.documentElement = new MockElement('html', this);
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.body);
    this.defaultView = { innerWidth: 1280, innerHeight: 800 };
  }

  all(): MockElement[] {
    const result: MockElement[] = [];
    const walk = (node: MockElement) => {
      result.push(node);
      for (const child of node.children) walk(child);
    };
    walk(this.documentElement);
    return result;
  }

  querySelectorAll(selector: string): MockElement[] {
    return this.all().filter((element) => matchSelector(element, selector));
  }

  querySelector(selector: string): MockElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  evaluate(xpath: string): { singleNodeValue: MockElement | null } {
    const segments = xpath.split('/').filter(Boolean);
    let current: MockElement | null = null;

    for (const segment of segments) {
      const match = /^([a-zA-Z][\w-]*)(?:\[(\d+)\])?$/.exec(segment);
      if (!match) return { singleNodeValue: null };
      const tag = match[1].toLowerCase();
      const position = Number(match[2] ?? '1');

      if (!current) {
        if (tag !== 'html') return { singleNodeValue: null };
        current = this.documentElement;
        continue;
      }

      const candidates: MockElement[] = current.children.filter((child) => child.tagName.toLowerCase() === tag);
      current = candidates[position - 1] ?? null;
      if (!current) return { singleNodeValue: null };
    }

    return { singleNodeValue: current };
  }
}

// SAFETY: MockElement/MockDocument implement the DOM surface used by dom-anchor; casts avoid stubbing the entire DOM lib.
const asElement = (element: MockElement): Element => element as unknown as Element;
// SAFETY: MockDocument exposes querySelectorAll/evaluate/defaultView matching the calls made by dom-anchor.
const asDocument = (doc: MockDocument): Document => doc as unknown as Document;
// SAFETY: The mock defaultView supplies the window fields read by dom-anchor.
const asWindow = (doc: MockDocument): Window => doc.defaultView as unknown as Window;

function createStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

function baseAnchor(overrides: Partial<DomAnnotationAnchor> = {}): DomAnnotationAnchor {
  return {
    pagePath: '/',
    cssSelector: '.missing',
    xpath: '/html/body/missing[1]',
    tagName: 'button',
    rectInElement: { xRatio: 0.5, yRatio: 0.5 },
    viewport: { width: 1280, height: 800, device: 'desktop' },
    elementRect: { width: 100, height: 40 },
    ...overrides,
  };
}

describe('normalizePrototypePagePath', () => {
  it('strips /p/<product> and normalizes index.html to /', () => {
    expect(normalizePrototypePagePath({ pathname: '/p/alpha/index.html' })).toBe('/');
    expect(normalizePrototypePagePath({ pathname: '/p/alpha' })).toBe('/');
    expect(normalizePrototypePagePath({ pathname: '/p/alpha/list' })).toBe('/list');
  });

  it('strips a provided asset base prefix', () => {
    expect(normalizePrototypePagePath({ pathname: '/proto/index.html' }, '/proto')).toBe('/');
    expect(normalizePrototypePagePath({ pathname: '/proto/detail' }, 'proto/')).toBe('/detail');
    expect(normalizePrototypePagePath({ pathname: '/other/detail' }, '/proto')).toBe('/other/detail');
  });

  it('sorts query params, drops utm_* keys and keeps hash', () => {
    expect(
      normalizePrototypePagePath({
        pathname: '/p/alpha/list',
        search: '?b=2&utm_source=x&a=1&',
        hash: 'top',
      }),
    ).toBe('/list?a=1&b=2#top');
    expect(normalizePrototypePagePath({ pathname: 'detail' })).toBe('/detail');
  });

  it('normalizes bare hash roots to / while keeping named hash routes', () => {
    expect(normalizePrototypePagePath({ pathname: '/p/alpha/index.html', hash: '#' })).toBe('/');
    expect(normalizePrototypePagePath({ pathname: '/p/alpha/index.html', hash: '#/' })).toBe('/');
    expect(normalizePrototypePagePath({ pathname: '/p/alpha/index.html', hash: '#/overview' })).toBe('/#/overview');
    expect(normalizePrototypePagePath({ pathname: '/p/alpha/index.html', hash: '#top' })).toBe('/#top');
  });
});

describe('isVolatileClassName', () => {
  it('rejects empty strings, hashes, arbitrary values, state prefixes and utilities', () => {
    expect(isVolatileClassName('')).toBe(true);
    expect(isVolatileClassName('button__x9y8z')).toBe(true);
    expect(isVolatileClassName('css-1a2b3')).toBe(true);
    expect(isVolatileClassName('sc-Abcd')).toBe(true);
    expect(isVolatileClassName('[color:red]')).toBe(true);
    expect(isVolatileClassName('hover:bg-red-500')).toBe(true);
    expect(isVolatileClassName('md:flex')).toBe(true);
    expect(isVolatileClassName('w-full')).toBe(true);
    expect(isVolatileClassName('text-sm')).toBe(true);
  });

  it('rejects bare Tailwind utility tokens without hyphen', () => {
    for (const token of [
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
      'container',
      'contents',
      'visible',
      'invisible',
    ]) {
      expect(isVolatileClassName(token)).toBe(true);
    }
    expect(isVolatileClassName('btn flex primary')).toBe(true);
  });

  it('keeps semantic class names', () => {
    expect(isVolatileClassName('btn')).toBe(false);
    expect(isVolatileClassName('card-primary')).toBe(false);
    expect(isVolatileClassName('submit-button')).toBe(false);
    expect(isVolatileClassName('btn primary')).toBe(false);
  });
});

describe('isStableElementId', () => {
  it('rejects generated, numeric, uuid and long hex identifiers', () => {
    expect(isStableElementId('')).toBe(false);
    expect(isStableElementId(':r1a:')).toBe(false);
    expect(isStableElementId(':R2b:')).toBe(false);
    expect(isStableElementId('12345')).toBe(false);
    expect(isStableElementId('123e4567-e89b-12d3-a456-426614174000')).toBe(false);
    expect(isStableElementId('abc123def456789')).toBe(false);
  });

  it('accepts readable identifiers', () => {
    expect(isStableElementId('save-panel')).toBe(true);
    expect(isStableElementId('checkout')).toBe(true);
  });
});

describe('pickInspectableTarget', () => {
  it('returns null for null and html, snaps SVG geometry to the svg ancestor', () => {
    const doc = new MockDocument();
    const svg = new MockElement('svg', doc, { classes: 'icon' });
    const path = new MockElement('path', doc, { classes: 'stroke' });
    const circle = new MockElement('circle', doc, { classes: 'dot' });
    svg.appendChild(path);
    svg.appendChild(circle);
    doc.body.appendChild(svg);

    expect(pickInspectableTarget(null)).toBeNull();
    expect(pickInspectableTarget(asElement(doc.documentElement))).toBeNull();
    expect(pickInspectableTarget(asElement(path))).toBe(asElement(svg));
    expect(pickInspectableTarget(asElement(circle))).toBe(asElement(svg));
    expect(pickInspectableTarget(asElement(svg))).toBe(asElement(svg));
  });
});

describe('buildCssSelector', () => {
  it('prefers stable test ids and escapes attribute values', () => {
    const doc = new MockDocument();
    const button = new MockElement('button', doc, {
      id: 'save-panel',
      attrs: { 'data-testid': 'save"btn' },
    });
    doc.body.appendChild(button);

    expect(buildCssSelector(asElement(button), asDocument(doc))).toBe('[data-testid="save\\"btn"]');
  });

  it('falls back to stable ids', () => {
    const doc = new MockDocument();
    const panel = new MockElement('div', doc, { id: 'save-panel', classes: 'card' });
    doc.body.appendChild(panel);

    expect(buildCssSelector(asElement(panel), asDocument(doc))).toBe('#save-panel');
  });

  it('builds a path with stable classes and nth-of-type, skipping volatile classes', () => {
    const doc = new MockDocument();
    const wrapper = new MockElement('div', doc, { classes: 'wrapper' });
    doc.body.appendChild(wrapper);

    const first = new MockElement('div', doc, { classes: 'card hover:bg-red-500' });
    const second = new MockElement('div', doc, { classes: 'card active-panel text-sm' });
    wrapper.appendChild(first);
    wrapper.appendChild(second);

    const buttonA = new MockElement('button', doc, { classes: 'hover:bg-red-500 btn-dash' });
    const buttonB = new MockElement('button', doc, { classes: 'md:p-2 action-btn' });
    const buttonC = new MockElement('button', doc, { classes: 'plain-btn' });
    first.appendChild(buttonA);
    second.appendChild(buttonB);
    second.appendChild(buttonC);

    const selectorB = buildCssSelector(asElement(buttonB), asDocument(doc));
    expect(selectorB).toContain('.action-btn');
    expect(selectorB).not.toContain('md:p-2');
    expect(selectorB).toContain(':nth-of-type(1)');

    const selectorC = buildCssSelector(asElement(buttonC), asDocument(doc));
    expect(selectorC).toContain(':nth-of-type(2)');
    expect(doc.querySelectorAll(selectorC)).toHaveLength(1);
  });

  it('skips bare utility classes when building a path', () => {
    const doc = new MockDocument();
    const wrapper = new MockElement('div', doc, { classes: 'card' });
    doc.body.appendChild(wrapper);
    const target = new MockElement('button', doc, { classes: 'action-btn flex hidden' });
    wrapper.appendChild(target);

    const selector = buildCssSelector(asElement(target), asDocument(doc));
    expect(selector).toContain('.action-btn');
    expect(selector).not.toContain('.flex');
    expect(selector).not.toContain('.hidden');
  });
});

describe('buildXPath', () => {
  it('produces deterministic indexed segments', () => {
    const doc = new MockDocument();
    const wrapper = new MockElement('div', doc);
    const second = new MockElement('div', doc);
    const first = new MockElement('div', doc);
    wrapper.appendChild(first);
    wrapper.appendChild(second);
    const button = new MockElement('button', doc);
    second.appendChild(button);
    doc.body.appendChild(wrapper);

    expect(buildXPath(asElement(button))).toBe('/html/body/div[1]/div[2]/button[1]');
  });
});

describe('captureElementAnchor', () => {
  it('captures metadata, ratios, viewport and ancestor hints', () => {
    const doc = new MockDocument();
    const main = new MockElement('main', doc, {
      attrs: { role: 'main', 'aria-label': 'Main content' },
      text: 'Main content',
    });
    const form = new MockElement('form', doc, { classes: 'checkout-form' });
    const button = new MockElement('button', doc, {
      id: 'save-btn',
      classes: 'primary hover:bg-blue-500',
      attrs: {
        'data-testid': 'submit-button',
        role: 'button',
        'aria-label': 'Submit order',
      },
      text: '  Submit\n  order  ',
      rect: { left: 100, top: 50, width: 200, height: 100 },
    });
    doc.body.appendChild(main);
    main.appendChild(form);
    form.appendChild(button);

    const anchor = captureElementAnchor(asElement(button), {
      pagePath: '/checkout',
      device: 'desktop',
      clientX: 150,
      clientY: 75,
    });

    expect(anchor).toMatchObject({
      pagePath: '/checkout',
      stableTestId: 'submit-button',
      elementId: 'save-btn',
      cssSelector: '[data-testid="submit-button"]',
      xpath: '/html/body/main[1]/form[1]/button[1]',
      tagName: 'button',
      role: 'button',
      ariaLabel: 'Submit order',
      textSnippet: 'Submit order',
      rectInElement: { xRatio: 0.25, yRatio: 0.25 },
      viewport: { width: 1280, height: 800, device: 'desktop' },
      elementRect: { width: 200, height: 100 },
    });
    expect(anchor.ancestorHints?.length).toBeLessThanOrEqual(3);
    expect(anchor.ancestorHints?.[0]).toBe('form');
    expect(anchor.ancestorHints?.some((hint) => hint.includes('main[main|Main content'))).toBe(true);
    for (const hint of anchor.ancestorHints ?? []) {
      expect(hint.length).toBeLessThanOrEqual(160);
    }
    expect(anchor.textSnippet?.length).toBeLessThanOrEqual(120);
  });

  it('clamps ratios and defaults to the center without click coordinates', () => {
    const doc = new MockDocument();
    const button = new MockElement('button', doc, { rect: { left: 10, top: 10, width: 100, height: 50 } });
    doc.body.appendChild(button);

    const clamped = captureElementAnchor(asElement(button), {
      pagePath: '/',
      device: 'mobile',
      clientX: 9999,
      clientY: -50,
      viewportWidth: 390,
      viewportHeight: 844,
    });
    expect(clamped.rectInElement).toEqual({ xRatio: 1, yRatio: 0 });
    expect(clamped.viewport).toEqual({ width: 390, height: 844, device: 'mobile' });
    expect(clamped.elementId).toBeUndefined();

    const centered = captureElementAnchor(asElement(button), { pagePath: '/', device: 'tablet' });
    expect(centered.rectInElement).toEqual({ xRatio: 0.5, yRatio: 0.5 });
  });
});

describe('isElementVisible', () => {
  it('requires a connected element with a non-zero rect and no hidden attribute', () => {
    const doc = new MockDocument();
    const visible = new MockElement('div', doc);
    const zeroSize = new MockElement('div', doc, { rect: { width: 0, height: 0 } });
    const hidden = new MockElement('div', doc);
    hidden.setAttribute('hidden', '');
    const disconnected = new MockElement('div', doc, { connected: false });

    expect(isElementVisible(asElement(visible), asWindow(doc))).toBe(true);
    expect(isElementVisible(asElement(zeroSize), asWindow(doc))).toBe(false);
    expect(isElementVisible(asElement(hidden), asWindow(doc))).toBe(false);
    expect(isElementVisible(asElement(disconnected), asWindow(doc))).toBe(false);
  });

  it('checks computed styles on the element and its ancestors', () => {
    const doc = new MockDocument();
    doc.defaultView.getComputedStyle = (element) => element.computedStyle;
    const parent = new MockElement('div', doc, { computedStyle: { display: 'none' } });
    const child = new MockElement('span', doc);
    parent.appendChild(child);
    doc.body.appendChild(parent);

    expect(isElementVisible(asElement(child), asWindow(doc))).toBe(false);
    parent.computedStyle = { display: 'block', visibility: 'visible', opacity: '1' };
    expect(isElementVisible(asElement(child), asWindow(doc))).toBe(true);
    child.computedStyle = { opacity: '0' };
    expect(isElementVisible(asElement(child), asWindow(doc))).toBe(false);
    child.computedStyle = { visibility: 'hidden' };
    expect(isElementVisible(asElement(child), asWindow(doc))).toBe(false);
  });
});

describe('resolveElementAnchor', () => {
  it('resolves by unique test id, stable id, css selector and xpath in order', () => {
    const doc = new MockDocument();
    const button = new MockElement('button', doc, {
      id: 'save-btn',
      attrs: { 'data-testid': 'save-button', role: 'button', 'aria-label': 'Save' },
      text: 'Save',
    });
    doc.body.appendChild(button);
    const captured = captureElementAnchor(asElement(button), { pagePath: '/', device: 'desktop' });

    const byTestId = resolveElementAnchor(captured, asDocument(doc));
    expect(byTestId.element).toBe(asElement(button));
    expect(byTestId.confidence).toBe('exact');
    expect(byTestId.status).toBe('visible');

    const byId = resolveElementAnchor(
      { ...captured, stableTestId: undefined, cssSelector: '.missing' },
      asDocument(doc),
    );
    expect(byId.confidence).toBe('exact');
    expect(byId.element).toBe(asElement(button));

    const byCss = resolveElementAnchor(
      { ...captured, stableTestId: undefined, elementId: undefined, xpath: '/html/body/none[1]' },
      asDocument(doc),
    );
    expect(byCss.confidence).toBe('exact');

    const highConfidence = resolveElementAnchor(
      {
        ...captured,
        stableTestId: undefined,
        elementId: undefined,
        textSnippet: 'Save changes',
      },
      asDocument(doc),
    );
    expect(highConfidence.confidence).toBe('high');
    expect(highConfidence.element).toBe(asElement(button));

    const byXPath = resolveElementAnchor(
      {
        ...captured,
        stableTestId: undefined,
        elementId: undefined,
        cssSelector: '.missing',
      },
      asDocument(doc),
    );
    expect(byXPath.confidence).toBe('medium');
    expect(byXPath.element).toBe(asElement(button));
  });

  it('reports hidden when the matched element is not visible', () => {
    const doc = new MockDocument();
    doc.defaultView.getComputedStyle = (element) => element.computedStyle;
    const wrapper = new MockElement('div', doc, { computedStyle: { display: 'none' } });
    const button = new MockElement('button', doc, { attrs: { 'data-testid': 'hidden-action' } });
    wrapper.appendChild(button);
    doc.body.appendChild(wrapper);

    const result = resolveElementAnchor(
      baseAnchor({ stableTestId: 'hidden-action', tagName: 'button' }),
      asDocument(doc),
    );
    expect(result.status).toBe('hidden');
    expect(result.confidence).toBe('exact');
  });

  it('uses a unique semantic match as fuzzy and rejects ambiguous matches', () => {
    const doc = new MockDocument();
    const save = new MockElement('button', doc, {
      attrs: { role: 'button', 'aria-label': 'Save' },
      text: 'Save',
    });
    const cancel = new MockElement('button', doc, {
      attrs: { role: 'button', 'aria-label': 'Cancel' },
      text: 'Cancel',
    });
    doc.body.appendChild(save);
    doc.body.appendChild(cancel);

    const anchor = baseAnchor({
      tagName: 'button',
      role: 'button',
      ariaLabel: 'Save',
      textSnippet: 'Save',
    });

    const unique = resolveElementAnchor(anchor, asDocument(doc));
    expect(unique.confidence).toBe('fuzzy');
    expect(unique.element).toBe(asElement(save));

    const duplicate = new MockElement('button', doc, {
      attrs: { role: 'button', 'aria-label': 'Save' },
      text: 'Save',
    });
    doc.body.appendChild(duplicate);

    const ambiguous = resolveElementAnchor(anchor, asDocument(doc));
    expect(ambiguous).toEqual({ element: null, confidence: 'none', status: 'orphaned' });
  });

  it('returns orphaned when nothing matches', () => {
    const doc = new MockDocument();
    const result = resolveElementAnchor(baseAnchor({ cssSelector: '.ghost' }), asDocument(doc));
    expect(result).toEqual({ element: null, confidence: 'none', status: 'orphaned' });
  });

  it('rejects CSS unique hits with conflicting text, role or aria-label', () => {
    const doc = new MockDocument();
    const deleteButton = new MockElement('button', doc, {
      classes: 'delete-btn',
      attrs: { role: 'button', 'aria-label': 'Delete' },
      text: '删除',
    });
    doc.body.appendChild(deleteButton);

    const textConflict = resolveElementAnchor(
      baseAnchor({
        cssSelector: '.delete-btn',
        textSnippet: '保存',
      }),
      asDocument(doc),
    );
    expect(textConflict).toEqual({ element: null, confidence: 'none', status: 'orphaned' });

    const roleConflict = resolveElementAnchor(
      baseAnchor({
        cssSelector: '.delete-btn',
        role: 'link',
      }),
      asDocument(doc),
    );
    expect(roleConflict).toEqual({ element: null, confidence: 'none', status: 'orphaned' });

    const ariaConflict = resolveElementAnchor(
      baseAnchor({
        cssSelector: '.delete-btn',
        ariaLabel: 'Save',
      }),
      asDocument(doc),
    );
    expect(ariaConflict).toEqual({ element: null, confidence: 'none', status: 'orphaned' });
  });

  it('falls through from a conflicting CSS hit to the semantically correct element', () => {
    const doc = new MockDocument();
    const deleteButton = new MockElement('button', doc, {
      classes: 'delete-btn',
      attrs: { role: 'button' },
      text: '删除',
    });
    const saveButton = new MockElement('button', doc, {
      attrs: { role: 'button' },
      text: '保存',
    });
    doc.body.appendChild(deleteButton);
    doc.body.appendChild(saveButton);

    const result = resolveElementAnchor(
      baseAnchor({
        cssSelector: '.delete-btn',
        role: 'button',
        textSnippet: '保存',
      }),
      asDocument(doc),
    );
    expect(result.confidence).toBe('fuzzy');
    expect(result.element).toBe(asElement(saveButton));
  });

  it('still matches when the text only expands as a substring', () => {
    const doc = new MockDocument();
    const button = new MockElement('button', doc, {
      classes: 'save-btn',
      attrs: { role: 'button' },
      text: '保存草稿',
    });
    doc.body.appendChild(button);

    const result = resolveElementAnchor(
      baseAnchor({
        cssSelector: '.save-btn',
        role: 'button',
        textSnippet: '保存',
      }),
      asDocument(doc),
    );
    expect(result.confidence).toBe('high');
    expect(result.element).toBe(asElement(button));
  });

  it('rejects XPath hits with conflicting semantics and falls through to fuzzy', () => {
    const doc = new MockDocument();
    const deleteButton = new MockElement('button', doc, {
      attrs: { role: 'button' },
      text: '删除',
    });
    doc.body.appendChild(deleteButton);

    const textConflict = resolveElementAnchor(
      baseAnchor({
        xpath: buildXPath(asElement(deleteButton)),
        role: 'button',
        textSnippet: '保存',
      }),
      asDocument(doc),
    );
    expect(textConflict).toEqual({ element: null, confidence: 'none', status: 'orphaned' });

    const roleConflict = resolveElementAnchor(
      baseAnchor({
        xpath: buildXPath(asElement(deleteButton)),
        role: 'link',
        textSnippet: '删除',
      }),
      asDocument(doc),
    );
    expect(roleConflict).toEqual({ element: null, confidence: 'none', status: 'orphaned' });

    const saveButton = new MockElement('button', doc, {
      attrs: { role: 'button' },
      text: '保存',
    });
    doc.body.appendChild(saveButton);

    const resolved = resolveElementAnchor(
      baseAnchor({
        xpath: buildXPath(asElement(deleteButton)),
        role: 'button',
        textSnippet: '保存',
      }),
      asDocument(doc),
    );
    expect(resolved.confidence).toBe('fuzzy');
    expect(resolved.element).toBe(asElement(saveButton));
  });
});

describe('describeElementLabel', () => {
  it('returns tag.class or tag and reads class via getAttribute for SVG elements', () => {
    const doc = new MockDocument();
    const card = new MockElement('div', doc, { classes: 'card shadow' });
    const plain = new MockElement('span', doc);
    const svg = new MockElement('svg', doc, { classes: 'icon-lg' });
    // SVG elements expose className as an SVGAnimatedString object; capture must read the class attribute.
    Object.defineProperty(svg, 'className', {
      get: () => ({ baseVal: 'wrong', animVal: 'wrong' }),
    });

    expect(describeElementLabel(asElement(card))).toBe('div.card');
    expect(describeElementLabel(asElement(plain))).toBe('span');
    expect(describeElementLabel(asElement(svg))).toBe('svg.icon-lg');
  });
});

describe('stepInspectTarget', () => {
  it('steps up but stops before html', () => {
    const doc = new MockDocument();
    const child = new MockElement('span', doc);
    doc.body.appendChild(child);

    expect(stepInspectTarget(asElement(child), 'up')).toBe(asElement(doc.body));
    expect(stepInspectTarget(asElement(doc.body), 'up')).toBeNull();
  });

  it('steps down to the first child with a non-zero rect or falls back when rect API is missing', () => {
    const doc = new MockDocument();
    const container = new MockElement('div', doc);
    const zero = new MockElement('div', doc, { rect: { width: 0, height: 0 } });
    const visible = new MockElement('span', doc, { rect: { width: 20, height: 10 } });
    container.appendChild(zero);
    container.appendChild(visible);
    doc.body.appendChild(container);

    expect(stepInspectTarget(asElement(container), 'down')).toBe(asElement(visible));

    const noRectContainer = new MockElement('section', doc);
    const noRectChild = new MockElement('p', doc);
    Object.defineProperty(noRectChild, 'getBoundingClientRect', {
      value: undefined,
      configurable: true,
    });
    noRectContainer.appendChild(noRectChild);

    expect(stepInspectTarget(asElement(noRectContainer), 'down')).toBe(asElement(noRectChild));

    const empty = new MockElement('div', doc);
    expect(stepInspectTarget(asElement(empty), 'down')).toBeNull();
  });
});

describe('guest profile storage helpers', () => {
  it('writes, reads and validates guest profiles', () => {
    const storage = createStorage();
    expect(GUEST_PROFILE_STORAGE_KEY).toBe('pmt.annotation.guestProfile');
    expect(readGuestProfile(storage)).toBeNull();

    expect(writeGuestProfile({ authorName: '  Alice  ', authorRoleTag: 'pm' }, storage)).toBe(true);
    expect(readGuestProfile(storage)).toEqual({ authorName: 'Alice', authorRoleTag: 'pm' });
    expect(JSON.parse(storage.data.get(GUEST_PROFILE_STORAGE_KEY) ?? '{}')).toEqual({
      authorName: 'Alice',
      authorRoleTag: 'pm',
    });

    expect(writeGuestProfile({ authorName: 'Bob' }, storage)).toBe(true);
    expect(readGuestProfile(storage)).toEqual({ authorName: 'Bob' });
    expect(writeGuestProfile({ authorName: '   ' }, storage)).toBe(false);
  });

  it('drops invalid role tags, handles malformed data and storage failures', () => {
    const storage = createStorage({
      [GUEST_PROFILE_STORAGE_KEY]: JSON.stringify({ authorName: 'Cara', authorRoleTag: 'admin' }),
    });
    expect(readGuestProfile(storage)).toEqual({ authorName: 'Cara' });

    storage.data.set(GUEST_PROFILE_STORAGE_KEY, 'not-json');
    expect(readGuestProfile(storage)).toBeNull();
    storage.data.set(GUEST_PROFILE_STORAGE_KEY, JSON.stringify({ authorName: '' }));
    expect(readGuestProfile(storage)).toBeNull();

    expect(readGuestProfile({ getItem: () => { throw new Error('blocked'); } })).toBeNull();
    expect(writeGuestProfile({ authorName: 'Dana' }, { setItem: () => { throw new Error('full'); } })).toBe(false);
    expect(readGuestProfile(null)).toBeNull();
    expect(writeGuestProfile({ authorName: 'Dana' }, null)).toBe(false);
  });
});

describe('annotation client helpers', () => {
  it('parses API error messages with a fallback', () => {
    expect(parseApiErrorMessage({ message: 'Upload failed' }, 'Fallback')).toBe('Upload failed');
    expect(parseApiErrorMessage({ message: '   ' }, 'Fallback')).toBe('Fallback');
    expect(parseApiErrorMessage({ message: 42 }, 'Fallback')).toBe('Fallback');
    expect(parseApiErrorMessage(null, 'Fallback')).toBe('Fallback');
    expect(parseApiErrorMessage('oops', 'Fallback')).toBe('Fallback');
  });

  it('builds deep links with locale prefixes and annotationId', () => {
    const origin = 'https://pmt.example.com';
    expect(buildShareAnnotationDeepLink(origin, '/s/abc', 'a1')).toBe(
      'https://pmt.example.com/s/abc?annotationId=a1',
    );
    expect(buildShareAnnotationDeepLink(origin, '/s/abc', 'a1', 'en')).toBe(
      'https://pmt.example.com/en/s/abc?annotationId=a1',
    );
    expect(buildShareAnnotationDeepLink(origin, '/zh/s/abc', 'a1', 'en')).toBe(
      'https://pmt.example.com/en/s/abc?annotationId=a1',
    );
    expect(buildShareAnnotationDeepLink(origin, '/zh/s/abc', 'a1', 'zh')).toBe(
      'https://pmt.example.com/zh/s/abc?annotationId=a1',
    );
    expect(buildShareAnnotationDeepLink(origin, '/en', 'a1', 'zh')).toBe(
      'https://pmt.example.com/zh?annotationId=a1',
    );
    expect(buildShareAnnotationDeepLink(origin, '/s/abc?foo=1&bar=2', 'a1', 'en')).toBe(
      'https://pmt.example.com/en/s/abc?foo=1&bar=2&annotationId=a1',
    );
    expect(buildShareAnnotationDeepLink(origin, 'https://other.example.com/s/abc', 'a1', 'zh')).toBe(
      'https://other.example.com/zh/s/abc?annotationId=a1',
    );
  });

  it('copies the deep link through the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    try {
      const ok = await copyAnnotationLink('https://pmt.example.com', '/s/abc', 'a1', 'en');
      expect(ok).toBe(true);
      expect(writeText).toHaveBeenCalledWith('https://pmt.example.com/en/s/abc?annotationId=a1');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
