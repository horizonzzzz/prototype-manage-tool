import crypto from 'node:crypto';

import type { Prisma, Product, ProductVersion, PrototypeShare } from '@/generated/prisma/client';
import {
  buildPrototypeAssetUrl,
  buildSharePageUrl,
  canCreateAnnotationKind,
  canManageShare,
  type AnnotationActor,
} from '@/lib/domain/annotation';
import { isAdminRole } from '@/lib/domain/roles';
import { prisma } from '@/lib/prisma';
import type { PrototypeShareInfo, ShareViewerContext } from '@/lib/types';

export class ShareServiceError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'ShareServiceError';
    this.status = status;
  }
}

export type ShareWriter = Prisma.TransactionClient | typeof prisma;

export type ShareViewerUser = {
  id?: string | null;
  name?: string | null;
  email?: string | null;
  image?: string | null;
  role?: string | null;
} | null;

export type ActiveShareRecord = {
  share: PrototypeShare;
  version: ProductVersion;
  product: Product;
};

export function generateShareToken() {
  return crypto.randomBytes(16).toString('base64url');
}

export function isShareActive(share: { revokedAt: Date | null; expiresAt: Date | null }, now = new Date()) {
  return share.revokedAt === null && (share.expiresAt === null || share.expiresAt > now);
}

function toShareInfo(share: PrototypeShare): PrototypeShareInfo {
  return {
    token: share.token,
    shareUrl: buildSharePageUrl(share.token),
    assetUrl: buildPrototypeAssetUrl(share.token),
    allowComments: share.allowComments,
    expiresAt: share.expiresAt?.toISOString() ?? null,
    revokedAt: share.revokedAt?.toISOString() ?? null,
  };
}

async function findOwnedPublishedVersion(userId: string, versionId: number) {
  const version = await prisma.productVersion.findFirst({
    where: { id: versionId, product: { ownerId: userId } },
    select: { id: true, status: true },
  });

  if (!version) {
    throw new ShareServiceError('Version not found', 404);
  }

  if (version.status !== 'published') {
    throw new ShareServiceError('Only published versions can be shared', 400);
  }

  return version;
}

export async function ensureActiveVersionShare(
  versionId: number,
  createdById: string | null = null,
  tx: ShareWriter = prisma,
): Promise<PrototypeShare> {
  const now = new Date();
  const existing = await tx.prototypeShare.findFirst({
    where: { versionId, revokedAt: null },
    orderBy: { createdAt: 'desc' },
  });

  if (existing && isShareActive(existing, now)) {
    await tx.productVersion.update({
      where: { id: versionId },
      data: { entryUrl: buildSharePageUrl(existing.token) },
    });
    return existing;
  }

  if (existing) {
    await tx.prototypeShare.updateMany({
      where: { versionId, revokedAt: null },
      data: { revokedAt: now },
    });
  }

  const share = await tx.prototypeShare.create({
    data: {
      versionId,
      token: generateShareToken(),
      allowComments: true,
      createdById,
    },
  });

  await tx.productVersion.update({
    where: { id: versionId },
    data: { entryUrl: buildSharePageUrl(share.token) },
  });

  return share;
}

export async function getVersionShareInfo(userId: string, versionId: number) {
  const version = await findOwnedPublishedVersion(userId, versionId);
  const share = await ensureActiveVersionShare(version.id, userId);
  return toShareInfo(share);
}

export async function rotateVersionShare(userId: string, versionId: number) {
  const version = await findOwnedPublishedVersion(userId, versionId);

  return prisma.$transaction(async (tx) => {
    const now = new Date();
    await tx.prototypeShare.updateMany({
      where: { versionId: version.id, revokedAt: null },
      data: { revokedAt: now },
    });

    const share = await tx.prototypeShare.create({
      data: {
        versionId: version.id,
        token: generateShareToken(),
        allowComments: true,
        createdById: userId,
      },
    });

    await tx.productVersion.update({
      where: { id: version.id },
      data: { entryUrl: buildSharePageUrl(share.token) },
    });

    return toShareInfo(share);
  });
}

export async function updateVersionShareSettings(
  userId: string,
  versionId: number,
  input: { allowComments?: boolean; expiresAt?: string | null },
) {
  const version = await findOwnedPublishedVersion(userId, versionId);
  const share = await ensureActiveVersionShare(version.id, userId);

  const data: Prisma.PrototypeShareUpdateInput = {};
  if (input.allowComments !== undefined) {
    data.allowComments = input.allowComments;
  }

  if (input.expiresAt !== undefined) {
    if (input.expiresAt === null) {
      data.expiresAt = null;
    } else {
      const parsedDate = new Date(input.expiresAt);
      if (Number.isNaN(parsedDate.getTime())) {
        throw new ShareServiceError('Invalid expiration date', 400);
      }
      data.expiresAt = parsedDate;
    }
  }

  const updated = await prisma.prototypeShare.update({
    where: { id: share.id },
    data,
  });

  return toShareInfo(updated);
}

export async function resolveActiveShareByToken(token: string): Promise<ActiveShareRecord | null> {
  if (!token || token.length > 200) {
    return null;
  }

  const share = await prisma.prototypeShare.findUnique({
    where: { token },
    include: {
      version: {
        include: {
          product: true,
        },
      },
    },
  });

  if (!share || !isShareActive(share) || share.version.status !== 'published') {
    return null;
  }

  const { version } = share;
  return {
    share,
    version,
    product: version.product,
  };
}

export async function getShareViewerContext(
  token: string,
  user: ShareViewerUser,
): Promise<ShareViewerContext | null> {
  const resolved = await resolveActiveShareByToken(token);
  if (!resolved) {
    return null;
  }

  const { share, version, product } = resolved;
  const userId = user?.id ?? null;
  const actor: AnnotationActor = {
    userId,
    isOwner: Boolean(userId && userId === product.ownerId),
    isAdmin: isAdminRole(user?.role),
    guestTokenHash: null,
  };

  return {
    token: share.token,
    shareUrl: buildSharePageUrl(share.token),
    assetUrl: buildPrototypeAssetUrl(share.token),
    productName: product.name,
    version: version.version,
    versionTitle: version.title,
    versionRemark: version.remark,
    allowComments: share.allowComments,
    viewer: {
      isAuthenticated: Boolean(userId),
      isOwner: actor.isOwner,
      isAdmin: actor.isAdmin,
      canManageShare: canManageShare(actor),
      canCreateOwnerNote: canCreateAnnotationKind(actor, 'owner_note'),
      displayName: userId ? user?.name?.trim() || user?.email || null : null,
      avatar: userId ? user?.image ?? null : null,
    },
  };
}
