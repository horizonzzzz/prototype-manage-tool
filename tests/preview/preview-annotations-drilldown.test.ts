import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, test } from 'vitest';

import { serializeManifestProduct } from '@/lib/server/serializers';
import { buildPreviewAnnotationsHref } from '@/lib/ui/navigation';

function readSource(path: string) {
  return readFileSync(join(process.cwd(), path), 'utf8');
}

function createManifestProductFixture() {
  return {
    id: 1,
    key: 'crm',
    name: 'CRM',
    description: null,
    ownerId: 'user-1',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    versions: [
      {
        id: 10,
        productId: 1,
        version: 'v1.0.0',
        title: null,
        remark: null,
        entryUrl: '/s/token-crm',
        status: 'published',
        isDefault: true,
        createdAt: new Date('2026-01-02T00:00:00.000Z'),
        shares: [{ token: 'token-crm', revokedAt: null, expiresAt: null }],
      },
    ],
  } as never;
}

describe('preview annotation drill-down', () => {
  test('builds preview annotation management href with and without version', () => {
    expect(buildPreviewAnnotationsHref('crm')).toBe('/preview/crm/annotations');
    expect(buildPreviewAnnotationsHref('crm', 'v1.2.0-beta_1')).toBe(
      '/preview/crm/annotations?v=v1.2.0-beta_1',
    );
    expect(buildPreviewAnnotationsHref('crm', 'v1 2/3')).toBe('/preview/crm/annotations?v=v1%202%2F3');
  });

  test('attaches annotation stats to serialized manifest versions', () => {
    const manifest = serializeManifestProduct(createManifestProductFixture(), {}, {
      10: { total: 3, open: 2, ownerNote: 1 },
    });

    expect(manifest.versions[0]?.annotationStats).toEqual({ total: 3, open: 2, ownerNote: 1 });
  });

  test('defaults annotation stats when version has no persisted annotations', () => {
    const manifest = serializeManifestProduct(createManifestProductFixture(), {}, undefined);

    expect(manifest.versions[0]?.annotationStats).toEqual({ total: 0, open: 0, ownerNote: 0 });
  });

  test('wires drill-down entry points through preview surfaces', () => {
    const listSource = readSource('components/preview/preview-product-list.tsx');
    const cardSource = readSource('components/preview/preview-product-card.tsx');
    const viewerSource = readSource('components/preview/preview-viewer-dialog.tsx');

    expect(listSource).toContain('buildPreviewAnnotationsHref');
    expect(listSource).toContain('selectedAnnotationId');
    expect(listSource).toContain('openAnnotations');
    expect(listSource).toMatch(/<PreviewViewerDialog[\s\S]*initialAnnotationId=\{selectedAnnotationId \?\? null\}[\s\S]*onOpenAnnotations=\{[\s\S]*?\/>/);

    expect(cardSource).toContain('onOpenAnnotations');
    expect(cardSource).toContain('annotationStats');
    expect(cardSource).toContain("t('manageAnnotations')");

    expect(viewerSource).toContain('initialAnnotationId');
    expect(viewerSource).toContain('onOpenAnnotations');
    expect(viewerSource).toContain("t('manageAnnotations')");
  });

  test('limits share drawer management shortcut to owners', () => {
    const sharePageSource = readSource('app/[locale]/(preview)/s/[token]/page.tsx');
    const stageSource = readSource('components/annotations/prototype-annotation-stage.tsx');
    const drawerSource = readSource('components/annotations/annotation-drawer.tsx');

    expect(sharePageSource).toContain('context.viewer.isOwner');
    expect(sharePageSource).toContain('context.viewer.canManageShare');
    expect(sharePageSource).toContain('buildPreviewAnnotationsHref(context.productKey');
    expect(stageSource).toContain('viewer.canManageShare ? managementHref : undefined');
    expect(drawerSource).toContain('managementHref');
    expect(drawerSource).toContain('drawer.openManagement');
    expect(drawerSource).toContain('target="_blank"');
  });

  test('aggregates annotation stats with a guarded groupBy in manifest service', () => {
    const manifestServiceSource = readSource('lib/server/manifest-service.ts');

    expect(manifestServiceSource).toContain('prisma.prototypeAnnotation?.groupBy');
    expect(manifestServiceSource).toContain('annotationStatsByVersionId');
  });
});
