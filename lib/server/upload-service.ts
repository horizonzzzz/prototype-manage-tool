import path from 'node:path';

import fse from 'fs-extra';

import { appConfig } from '@/lib/config';
import { ensureChildPath, ensureUserVersionPathInsideRoot } from '@/lib/domain/path-safety';
import { prisma } from '@/lib/prisma';
import { createBuildJob } from '@/lib/server/build-job-service';
import {
  deleteSourceIndexForVersion,
  deleteSourceIndexesForProduct,
  deleteSourceSnapshotForVersion,
  deleteSourceSnapshotsForProduct,
} from '@/lib/server/source-snapshot-service';

type UploadInput = {
  userId: string;
  productKey: string;
  version: string;
  title?: string;
  remark?: string;
  fileName: string;
  fileSize: number;
  tempArchivePath: string;
};

type VersionDownloadabilityMap = Record<string, boolean>;

type VersionSourceArchive = {
  fileName: string;
  filePath: string;
};

function createDisabledDownloadabilityMap(versions: string[]): VersionDownloadabilityMap {
  return Object.fromEntries(versions.map((version) => [version, false]));
}

async function removeBuildJobDirs(recordIds: number[]) {
  const buildJobsDir = appConfig.buildJobsDir;
  if (!buildJobsDir || recordIds.length === 0) {
    return;
  }

  await Promise.all(
    recordIds.map((recordId) => fse.remove(path.join(buildJobsDir, String(recordId))).catch(() => {})),
  );
}

export async function setDefaultVersion(userId: string, versionId: number) {
  const version = await prisma.productVersion.findFirst({
    where: { id: versionId, product: { ownerId: userId } },
  });
  if (!version) {
    throw new Error('Version not found');
  }

  if (version.status !== 'published') {
    throw new Error('Only published versions can be set as default');
  }

  await prisma.$transaction([
    prisma.productVersion.updateMany({
      where: { productId: version.productId, NOT: { id: version.id } },
      data: { isDefault: false },
    }),
    prisma.productVersion.update({
      where: { id: version.id },
      data: { isDefault: true, status: 'published' },
    }),
  ]);
}

export async function setVersionOffline(userId: string, versionId: number) {
  const version = await prisma.productVersion.findFirst({
    where: { id: versionId, product: { ownerId: userId } },
  });
  if (!version) {
    throw new Error('Version not found');
  }

  if (version.status !== 'published') {
    throw new Error('Only published versions can be taken offline');
  }

  await prisma.$transaction(async (transaction) => {
    await transaction.productVersion.update({
      where: { id: version.id },
      data: { status: 'offline', isDefault: false },
    });

    const nextDefault = await transaction.productVersion.findFirst({
      where: { productId: version.productId, status: 'published' },
      orderBy: { createdAt: 'desc' },
    });

    if (nextDefault) {
      await transaction.productVersion.update({
        where: { id: nextDefault.id },
        data: { isDefault: true },
      });
    }
  });
}

export async function deleteVersion(userId: string, versionId: number) {
  const version = await prisma.productVersion.findFirst({
    where: { id: versionId, product: { ownerId: userId } },
    include: { product: true },
  });

  if (!version) {
    throw new Error('Version not found');
  }

  const relatedJobWhere = {
    OR: [
      { versionId: version.id },
      { userId, productKey: version.product.key, version: version.version },
    ],
  };

  const activeJob = await prisma.uploadRecord.findFirst({
    where: {
      ...relatedJobWhere,
      status: { in: ['queued', 'running'] },
    },
    select: { id: true },
  });
  if (activeJob) {
    throw new Error('Version has an active build job; please wait until it finishes');
  }

  const relatedRecords = await prisma.uploadRecord.findMany({
    where: relatedJobWhere,
    select: { id: true },
  });

  await prisma.$transaction(async (transaction) => {
    await transaction.productVersion.delete({ where: { id: versionId } });

    const nextDefault = await transaction.productVersion.findFirst({
      where: { productId: version.productId, status: 'published' },
      orderBy: { createdAt: 'desc' },
    });

    if (nextDefault) {
      await transaction.productVersion.update({
        where: { id: nextDefault.id },
        data: { isDefault: true },
      });
    }
  });

  const targetDir = ensureUserVersionPathInsideRoot(appConfig.prototypesDir, userId, version.product.key, version.version);
  await fse.remove(targetDir);
  await deleteSourceIndexForVersion(userId, version.product.key, version.version);
  await deleteSourceSnapshotForVersion(userId, version.product.key, version.version);
  await removeBuildJobDirs(relatedRecords.map((record) => record.id));
}

export async function deleteProduct(userId: string, productKey: string) {
  const product = await prisma.product.findFirst({
    where: { key: productKey, ownerId: userId },
    include: { versions: true },
  });

  if (!product) {
    throw new Error('Product not found');
  }

  const activeJob = await prisma.uploadRecord.findFirst({
    where: {
      userId,
      productKey,
      status: { in: ['queued', 'running'] },
    },
    select: { id: true },
  });
  if (activeJob) {
    throw new Error('Product has an active build job; please wait until it finishes');
  }

  const relatedRecords = await prisma.uploadRecord.findMany({
    where: { userId, productKey },
    select: { id: true },
  });

  await prisma.$transaction(async (transaction) => {
    await transaction.uploadRecord.deleteMany({
      where: { userId, productKey },
    });

    await transaction.product.delete({
      where: { id: product.id },
    });
  });

  const targetDir = ensureChildPath(appConfig.prototypesDir, userId, productKey);
  await fse.remove(targetDir);
  await deleteSourceIndexesForProduct(userId, productKey);
  await deleteSourceSnapshotsForProduct(userId, productKey);
  await removeBuildJobDirs(relatedRecords.map((record) => record.id));
}

export async function processPrototypeUpload(input: UploadInput) {
  return await createBuildJob(input);
}

export async function getVersionDownloadabilityMap(userId: string, productKey: string, versions: string[]) {
  if (!versions.length) {
    return {};
  }

  const downloadabilityMap = createDisabledDownloadabilityMap(versions);

  const records = await prisma.uploadRecord.findMany({
    where: {
      userId,
      productKey,
      version: { in: versions },
      status: 'success',
    },
    orderBy: { createdAt: 'desc' },
    select: {
      version: true,
      sourceArchivePath: true,
    },
  });

  const latestArchivePathByVersion = new Map<string, string | null>();
  for (const record of records) {
    if (!latestArchivePathByVersion.has(record.version)) {
      latestArchivePathByVersion.set(record.version, record.sourceArchivePath);
    }
  }

  await Promise.all(
    versions.map(async (version) => {
      const sourceArchivePath = latestArchivePathByVersion.get(version);
      if (!sourceArchivePath) {
        return;
      }

      downloadabilityMap[version] = await fse.pathExists(sourceArchivePath);
    }),
  );

  return downloadabilityMap;
}

export async function getVersionSourceArchive(userId: string, versionId: number): Promise<VersionSourceArchive | null> {
  const version = await prisma.productVersion.findFirst({
    where: { id: versionId, product: { ownerId: userId } },
    include: {
      product: {
        select: { key: true },
      },
    },
  });

  if (!version) {
    throw new Error('Version not found');
  }

  const record: { fileName: string; sourceArchivePath: string | null } | null = await prisma.uploadRecord.findFirst({
    where: {
      userId,
      productKey: version.product.key,
      version: version.version,
      status: 'success',
    },
    orderBy: { createdAt: 'desc' },
    select: {
      fileName: true,
      sourceArchivePath: true,
    },
  });

  if (!record?.sourceArchivePath) {
    return null;
  }

  if (!(await fse.pathExists(record.sourceArchivePath))) {
    return null;
  }

  return {
    fileName: record.fileName,
    filePath: record.sourceArchivePath,
  };
}
