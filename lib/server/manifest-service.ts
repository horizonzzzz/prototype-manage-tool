import { unstable_noStore as noStore } from 'next/cache';

import { buildSharePageUrl } from '@/lib/domain/annotation';
import { pickVersionForPreview } from '@/lib/domain/preview';
import { prisma } from '@/lib/prisma';
import type { VersionAnnotationStats } from '@/lib/types';
import { serializeManifestProduct } from '@/lib/server/serializers';
import { ensureActiveVersionShare, isShareActive } from '@/lib/server/share-service';

export async function getManifest(userId: string, selectedProduct?: string, selectedVersion?: string) {
  noStore();

  const products = await prisma.product.findMany({
    where: { ownerId: userId },
    include: {
      versions: {
        where: { status: 'published' },
        orderBy: { createdAt: 'desc' },
        include: {
          shares: {
            where: { revokedAt: null },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  const shareTokenByVersionId: Record<number, string | null> = {};
  const versionIds = products.flatMap((product) => product.versions.map((version) => version.id));
  const annotationStatsByVersionId: Record<number, VersionAnnotationStats> = {};
  if (versionIds.length > 0 && typeof prisma.prototypeAnnotation?.groupBy === 'function') {
    const grouped = await prisma.prototypeAnnotation.groupBy({
      by: ['versionId', 'status', 'kind'],
      where: { versionId: { in: versionIds } },
      _count: { _all: true },
    });
    for (const row of grouped) {
      const stats = (annotationStatsByVersionId[row.versionId] ??= { total: 0, open: 0, ownerNote: 0 });
      const count = row._count._all;
      stats.total += count;
      if (row.status === 'open') stats.open += count;
      if (row.kind === 'owner_note') stats.ownerNote += count;
    }
  }
  const now = new Date();

  const resolvedProducts = await Promise.all(
    products.map(async (product) => ({
      ...product,
      versions: await Promise.all(
        product.versions.map(async (version) => {
          const shares = (version as { shares?: Array<{ token: string; revokedAt: Date | null; expiresAt: Date | null }> })
            .shares;

          // Fixtures without the relation can fall back to their existing /s/<token> entryUrl.
          if (!Array.isArray(shares)) {
            return version;
          }

          const activeShare = shares.find((share) => isShareActive(share, now));
          if (activeShare) {
            shareTokenByVersionId[version.id] = activeShare.token;
            return version;
          }

          const createdShare = await ensureActiveVersionShare(version.id, userId);
          shareTokenByVersionId[version.id] = createdShare.token;
          return {
            ...version,
            entryUrl: buildSharePageUrl(createdShare.token),
          };
        }),
      ),
    })),
  );

  const manifestProducts = resolvedProducts
    .map((product) =>
      serializeManifestProduct(
        product,
        shareTokenByVersionId,
        Object.keys(annotationStatsByVersionId).length > 0 ? annotationStatsByVersionId : undefined,
      ),
    )
    .filter((item) => item.versions.length > 0);
  const resolvedProduct = manifestProducts.find((item) => item.key === selectedProduct) ?? manifestProducts[0];
  const resolvedVersion = resolvedProduct
    ? pickVersionForPreview(
        resolvedProduct.versions.map((item) => ({
          version: item.version,
          isDefault: item.isDefault,
          createdAt: new Date(item.createdAt),
        })),
        selectedVersion,
      )
    : undefined;

  return {
    products: manifestProducts,
    resolved: {
      productKey: resolvedProduct?.key,
      version: resolvedVersion?.version,
    },
  };
}
