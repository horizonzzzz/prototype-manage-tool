import { describe, expect, test } from 'vitest';

import {
  buildAnnotationManagementHref,
  buildAnnotationManagementSearchParams,
  buildAnnotationsExportUrl,
  buildLocateInPrototypeHref,
  buildViewPrototypeHref,
  computeResolutionRate,
  DEFAULT_ANNOTATION_MANAGEMENT_QUERY,
  hasActiveAnnotationFilters,
  parseAnnotationManagementQuery,
  parseContentDispositionFilename,
} from '@/lib/ui/annotation-management-client';
import { projectFileExists, readProjectSource } from '@/tests/support/project-source';

const newUiFiles = [
  'app/[locale]/(workspace)/preview/[productKey]/annotations/page.tsx',
  'components/annotations/annotation-management-page.tsx',
  'components/annotations/annotation-management-detail-sheet.tsx',
  'lib/ui/annotation-management-client.ts',
];

function collectLeafKeys(value: unknown, prefix = ''): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return prefix ? [prefix] : [];
  }
  return Object.entries(value as Record<string, unknown>).flatMap(([key, nested]) =>
    collectLeafKeys(nested, prefix ? `${prefix}.${key}` : key),
  );
}

describe('annotation management client helpers', () => {
  test('parses query params with safe defaults and fallbacks', () => {
    expect(parseAnnotationManagementQuery({})).toEqual(DEFAULT_ANNOTATION_MANAGEMENT_QUERY);

    expect(
      parseAnnotationManagementQuery({
        version: 'v1.2.0',
        status: 'open',
        kind: 'owner_note',
        category: 'prd',
        pagePath: '/checkout',
        q: 'button',
        sort: 'most_replied',
        page: '3',
      }),
    ).toEqual({
      v: 'v1.2.0',
      status: 'open',
      kind: 'owner_note',
      category: 'prd',
      pagePath: '/checkout',
      q: 'button',
      sort: 'most_replied',
      page: 3,
    });

    expect(
      parseAnnotationManagementQuery({
        v: ['v2.0', 'v1.0'],
        status: 'invalid',
        kind: 'invalid',
        category: 'invalid',
        pagePath: 'all',
        sort: 'invalid',
        page: '-5',
      }),
    ).toEqual({
      v: 'v2.0',
      status: 'all',
      kind: 'all',
      category: 'all',
      pagePath: '',
      q: '',
      sort: 'newest',
      page: 1,
    });
  });

  test('builds clean route hrefs, locate links, view links, and export URLs', () => {
    const state = {
      v: 'v1.0.0',
      status: 'open' as const,
      kind: 'owner_note' as const,
      category: 'bug' as const,
      pagePath: '/orders?tab=1',
      q: 'spacing',
      sort: 'updated' as const,
      page: 2,
    };

    expect(buildAnnotationManagementHref('demo-app', DEFAULT_ANNOTATION_MANAGEMENT_QUERY)).toBe(
      '/preview/demo-app/annotations',
    );
    expect(buildAnnotationManagementHref('demo-app', state)).toBe(
      '/preview/demo-app/annotations?v=v1.0.0&status=open&kind=owner_note&category=bug&pagePath=%2Forders%3Ftab%3D1&q=spacing&sort=updated&page=2',
    );

    const apiParams = buildAnnotationManagementSearchParams(DEFAULT_ANNOTATION_MANAGEMENT_QUERY, {
      includePageSize: true,
      includeDefaultStatus: true,
    });
    expect(apiParams.get('status')).toBe('all');
    expect(apiParams.get('pageSize')).toBe('20');

    expect(buildLocateInPrototypeHref('demo-app', 'v1.0.0', 'ann_123')).toBe(
      '/preview/demo-app?v=v1.0.0&annotationId=ann_123',
    );
    expect(buildViewPrototypeHref('demo-app', 'v1.0.0')).toBe('/preview/demo-app?v=v1.0.0');

    const exportUrl = buildAnnotationsExportUrl('demo-app', state, 'zh');
    expect(exportUrl).toContain('/api/products/demo-app/annotations/export?');
    expect(exportUrl).toContain('v=v1.0.0');
    expect(exportUrl).toContain('status=open');
    expect(exportUrl).toContain('locale=zh');
    expect(exportUrl).not.toContain('page=2');
    expect(exportUrl).not.toContain('pageSize=');
  });

  test('detects active filters, computes resolution rate, and parses Content-Disposition filenames', () => {
    expect(hasActiveAnnotationFilters(DEFAULT_ANNOTATION_MANAGEMENT_QUERY)).toBe(false);
    expect(hasActiveAnnotationFilters({ ...DEFAULT_ANNOTATION_MANAGEMENT_QUERY, v: 'v1' })).toBe(false);
    expect(hasActiveAnnotationFilters({ ...DEFAULT_ANNOTATION_MANAGEMENT_QUERY, status: 'open' })).toBe(true);
    expect(hasActiveAnnotationFilters({ ...DEFAULT_ANNOTATION_MANAGEMENT_QUERY, q: 'test' })).toBe(true);

    expect(computeResolutionRate(0, 0)).toBe(0);
    expect(computeResolutionRate(3, 4)).toBe(75);
    expect(computeResolutionRate(10, 8)).toBe(100);

    expect(
      parseContentDispositionFilename(
        "attachment; filename=\"fallback.md\"; filename*=UTF-8''demo-%E6%89%B9%E6%B3%A8.md",
        'default.md',
      ),
    ).toBe('demo-批注.md');
    expect(parseContentDispositionFilename('attachment; filename="report.md"', 'default.md')).toBe(
      'report.md',
    );
    expect(parseContentDispositionFilename('attachment; filename=plain.md', 'default.md')).toBe(
      'plain.md',
    );
    expect(parseContentDispositionFilename(null, 'default.md')).toBe('default.md');
  });
});

describe('annotation management UI contracts', () => {
  test('ships all annotation management route and component files', () => {
    for (const file of newUiFiles) {
      expect(projectFileExists(file), file).toBe(true);
    }
  });

  test('follows DESIGN.md semantic tokens without hardcoded palette colors or arbitrary radii', () => {
    const palettePattern =
      /(?:bg|text|border|ring|from|to|via)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]/;

    for (const file of newUiFiles.slice(0, 3)) {
      const source = readProjectSource(file);
      expect(source, file).not.toMatch(palettePattern);
      expect(source, file).not.toMatch(/\bbg-white(?:\/\d+)?\b/);
      expect(source, file).not.toContain('rounded-[16px]');
      expect(source, file).not.toContain('shadow-sm');
      expect(source, file).not.toContain('shadow-md');
    }

    const pageSource = readProjectSource('components/annotations/annotation-management-page.tsx');
    expect(pageSource).toContain("from '@/components/patterns'");
    expect(pageSource).toContain('tabular-nums');
    expect(pageSource).toContain('font-mono');
    expect(pageSource).toContain('ConfirmDialog');
    expect(pageSource).toContain('confirmVariant="destructive"');

    const sheetSource = readProjectSource('components/annotations/annotation-management-detail-sheet.tsx');
    expect(sheetSource).toContain('AnnotationMarkdown');
    expect(sheetSource).toContain('ConfirmDialog');
    expect(sheetSource).toContain('copyAnnotationLink');
    expect(sheetSource).toContain('tabular-nums');
    expect(sheetSource).toContain('font-mono');
  });

  test('enforces server auth guard, offline archive read-only gates, and Markdown-only export', () => {
    const routeSource = readProjectSource(
      'app/[locale]/(workspace)/preview/[productKey]/annotations/page.tsx',
    );
    expect(routeSource).toContain('requirePageUser(locale)');
    expect(routeSource).toContain('isSafeRouteSegment(productKey)');
    expect(routeSource).toContain('prisma.product.findUnique');
    expect(routeSource).toContain('preview.missingProduct');

    const pageSource = readProjectSource('components/annotations/annotation-management-page.tsx');
    expect(pageSource).toContain('isReadOnlyArchive');
    expect(pageSource).toContain('<Alert variant="warning"');
    expect(pageSource).toContain('role="switch"');
    expect(pageSource).toContain('handleBatchAction(\'resolve\')');
    expect(pageSource).toContain('handleBatchAction(\'reopen\')');
    expect(pageSource).toContain('handleBatchAction(\'delete\')');
    expect(pageSource).toContain('exportProductAnnotationsMarkdown');
    expect(pageSource).toContain('copyAnnotationLink');
    expect(pageSource).not.toContain('format=csv');

    const sheetSource = readProjectSource('components/annotations/annotation-management-detail-sheet.tsx');
    expect(sheetSource).toContain('isReadOnlyArchive');
    expect(sheetSource).toContain('buildLocateInPrototypeHref');
  });

  test('keeps zh and en annotationManagement translation keys in full parity', () => {
    const zh = JSON.parse(readProjectSource('messages/zh.json')) as Record<string, unknown>;
    const en = JSON.parse(readProjectSource('messages/en.json')) as Record<string, unknown>;

    const zhKeys = collectLeafKeys(zh.annotationManagement, 'annotationManagement').sort();
    const enKeys = collectLeafKeys(en.annotationManagement, 'annotationManagement').sort();

    expect(zhKeys.length).toBeGreaterThan(0);
    expect(enKeys).toEqual(zhKeys);
  });
});
