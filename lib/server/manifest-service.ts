import { unstable_noStore as noStore } from 'next/cache';

import { buildSharePageUrl } from '@/lib/domain/annotation';
import { pickVersionForPreview } from '@/lib/domain/preview';
import { prisma } from '@/lib/prisma';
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
    .map((product) => serializeManifestProduct(product, shareTokenByVersionId))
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
