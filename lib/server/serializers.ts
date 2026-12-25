import type { Product, ProductVersion, UploadRecord } from '@/generated/prisma/client';

import { buildPrototypeAssetUrl, buildSharePageUrl } from '@/lib/domain/annotation';
import { getCurrentJobStep, getJobProgressPercent, parseJobSteps } from '@/lib/domain/build-job';
import type {
  ManifestProduct,
  ProductDetail,
  ProductListItem,
  ProductVersionItem,
  UploadRecordItem,
  VersionAnnotationStats,
} from '@/lib/types';

type VersionDownloadabilityMap = Record<string, boolean>;

type VersionShareLike = {
  token: string;
  revokedAt: Date | null;
  expiresAt: Date | null;
};

type VersionWithShare = ProductVersion & {
  shares?: VersionShareLike[];
  activeShareToken?: string | null;
};

export function resolveVersionShareToken(
  version: VersionWithShare,
  explicitToken?: string | null,
): string | null {
  if (explicitToken !== undefined) {
    return explicitToken;
  }

  if (version.activeShareToken !== undefined) {
    return version.activeShareToken;
  }

  const now = new Date();
  const activeShare = version.shares?.find(
    (share) => share.revokedAt === null && (share.expiresAt === null || share.expiresAt > now),
  );
  if (activeShare) {
    return activeShare.token;
  }

  const match = /^\/s\/([^/?#]+)/.exec(version.entryUrl ?? '');
  return match?.[1] ?? null;
}

export function serializeVersion(
  version: VersionWithShare,
  latestVersionValue?: string,
  downloadabilityMap: VersionDownloadabilityMap = {},
  shareToken?: string | null,
): ProductVersionItem {
  const token = resolveVersionShareToken(version, shareToken);

  return {
    id: version.id,
    version: version.version,
    title: version.title,
    remark: version.remark,
    entryUrl: token ? buildSharePageUrl(token) : version.entryUrl,
    shareToken: token,
    assetUrl: token ? buildPrototypeAssetUrl(token) : null,
    status: version.status,
    isDefault: version.isDefault,
    isLatest: version.version === latestVersionValue,
    downloadable: downloadabilityMap[version.version] ?? false,
    createdAt: version.createdAt.toISOString(),
  };
}

export function serializeProductListItem(product: Product & { versions: ProductVersion[] }): ProductListItem {
  return {
    id: product.id,
    key: product.key,
    name: product.name,
    description: product.description,
    createdAt: product.createdAt.toISOString(),
    publishedCount: product.versions.filter((item) => item.status === 'published').length,
  };
}

export function serializeProductDetail(
  product: Product & { versions: VersionWithShare[] },
  downloadabilityMap: VersionDownloadabilityMap = {},
): ProductDetail {
  const latestVersionValue = [...product.versions].sort(
    (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
  )[0]?.version;

  return {
    ...serializeProductListItem(product),
    versions: [...product.versions]
      .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
      .map((version) => serializeVersion(version, latestVersionValue, downloadabilityMap)),
  };
}

export function serializeUploadRecord(record: UploadRecord): UploadRecordItem {
  const steps = parseJobSteps(record.stepsJson);
  const currentStep = getCurrentJobStep(steps);

  return {
    id: record.id,
    productKey: record.productKey,
    version: record.version,
    fileName: record.fileName,
    fileSize: record.fileSize,
    status: record.status,
    currentStep: record.currentStep ?? currentStep?.key ?? null,
    progressPercent: getJobProgressPercent(steps),
    logSummary: record.logSummary,
    errorMessage: record.errorMessage,
    createdAt: record.createdAt.toISOString(),
    startedAt: record.startedAt?.toISOString() ?? null,
    completedAt: record.completedAt?.toISOString() ?? null,
    steps,
  };
}

export function serializeManifestProduct(
  product: Product & { versions: VersionWithShare[] },
  shareTokenByVersionId?: Record<number, string | null>,
  annotationStatsByVersionId?: Record<number, VersionAnnotationStats>,
): ManifestProduct {
  const publishedVersions = product.versions
    .filter((item) => item.status === 'published')
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
  const latestVersion = publishedVersions[0]?.version;

  return {
    key: product.key,
    name: product.name,
    description: product.description,
    defaultVersion: publishedVersions.find((item) => item.isDefault)?.version ?? latestVersion ?? null,
    createdAt: product.createdAt.toISOString(),
    versions: publishedVersions.map((item) => {
      const token = resolveVersionShareToken(item, shareTokenByVersionId?.[item.id]);
      return {
        version: item.version,
        title: item.title,
        remark: item.remark,
        entryUrl: token ? buildSharePageUrl(token) : item.entryUrl,
        shareToken: token,
        assetUrl: token ? buildPrototypeAssetUrl(token) : null,
        createdAt: item.createdAt.toISOString(),
        isDefault: item.isDefault,
        isLatest: item.version === latestVersion,
        annotationStats: annotationStatsByVersionId?.[item.id] ?? { total: 0, open: 0, ownerNote: 0 },
      };
    }),
  };
}
