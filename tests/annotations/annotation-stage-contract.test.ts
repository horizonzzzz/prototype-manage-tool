import { projectFileExists, readProjectSource } from '@/tests/support/project-source';
import { describe, expect, test } from 'vitest';

const annotationComponentFiles = [
  'components/annotations/annotation-markdown.tsx',
  'components/annotations/annotation-toolbar.tsx',
  'components/annotations/annotation-overlay.tsx',
  'components/annotations/annotation-composer.tsx',
  'components/annotations/annotation-drawer.tsx',
  'components/annotations/prototype-annotation-stage.tsx',
];

const sharePagePath = 'app/[locale]/(preview)/s/[token]/page.tsx';

function collectLeafKeys(value: unknown, prefix = ''): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return prefix ? [prefix] : [];
  }
  return Object.entries(value as Record<string, unknown>).flatMap(([key, nested]) =>
    collectLeafKeys(nested, prefix ? `${prefix}.${key}` : key),
  );
}

describe('annotation UI source contracts', () => {
  test('ships the annotation components and standalone share page', () => {
    for (const file of [...annotationComponentFiles, sharePagePath]) {
      expect(projectFileExists(file), file).toBe(true);
    }
  });

  test('annotation components use semantic design tokens instead of hardcoded Tailwind palettes', () => {
    const palettePattern =
      /(?:bg|text|border|ring|from|to|via)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]/;
    for (const file of annotationComponentFiles) {
      expect(readProjectSource(file), file).not.toMatch(palettePattern);
    }
  });

  test('share page is public, noindex, and resolves viewer context without requiring a page login', () => {
    const source = readProjectSource(sharePagePath);
    expect(source).not.toContain('requirePageUser');
    expect(source).toContain('getShareViewerContext');
    expect(source).toContain('generateMetadata');
    expect(source).toContain('robots: { index: false, follow: false }');
    expect(source).toContain('PrototypeAnnotationStage');
    expect(source).toContain("t('metaTitle', { product: context.productName, version: context.version })");
  });

  test('annotation stage handles already-loaded SSR iframes and extension-injected iframe attributes', () => {
    const source = readProjectSource('components/annotations/prototype-annotation-stage.tsx');
    expect(source).toContain("doc.readyState !== 'complete'");
    expect(source).toContain("href !== 'about:blank'");
    expect(source).toContain('suppressHydrationWarning');
  });

  test('annotation stage preserves entry html for hash/query routes and supports in-document hash jumps', () => {
    const source = readProjectSource('components/annotations/prototype-annotation-stage.tsx');
    expect(source).toContain("normalizedPath.startsWith('/#') || normalizedPath.startsWith('/?')");
    expect(source).toContain('win.location.hash = targetUrl.hash');
    expect(source).toContain('nextUrl === iframeSrc');
  });

  test('markdown rendering avoids raw HTML and unsafe injection', () => {
    const source = readProjectSource('components/annotations/annotation-markdown.tsx');
    expect(source).toContain('ReactMarkdown');
    expect(source).not.toContain('rehype-raw');
    expect(source).not.toContain('dangerouslySetInnerHTML');
  });

  test('composer gates owner notes on canCreateOwnerNote and forces read-only shares to owner notes when allowed', () => {
    const source = readProjectSource('components/annotations/annotation-composer.tsx');
    expect(source).toContain('canCreateOwnerNote');
    expect(source).toContain("!allowComments && canCreateOwnerNote ? 'owner_note' : kind");
    expect(source).toContain("effectiveKind === 'owner_note' ? OWNER_NOTE_CATEGORIES : COMMENT_CATEGORIES");
    expect(source).toContain('canToggleKind = canCreateOwnerNote && allowComments');
  });

  test('preview viewer dialog mounts the annotation stage when share assets are available', () => {
    const source = readProjectSource('components/preview/preview-viewer-dialog.tsx');
    expect(source).toContain('PrototypeAnnotationStage');
    expect(source).toContain('version?.shareToken && version?.assetUrl');
    expect(source).toContain('useSession');
    expect(source).toContain('hideDeviceSwitcher');
  });

  test('zh and en message catalogs share identical annotations and sharePage key structures', () => {
    const zh = JSON.parse(readProjectSource('messages/zh.json')) as Record<string, unknown>;
    const en = JSON.parse(readProjectSource('messages/en.json')) as Record<string, unknown>;

    for (const namespace of ['annotations', 'sharePage']) {
      const zhKeys = collectLeafKeys(zh[namespace], namespace).sort();
      const enKeys = collectLeafKeys(en[namespace], namespace).sort();
      expect(zhKeys.length, `${namespace} zh keys`).toBeGreaterThan(0);
      expect(enKeys, `${namespace} key parity`).toEqual(zhKeys);
    }
  });
});
