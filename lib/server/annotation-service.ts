import crypto from 'node:crypto';

import type { NextResponse } from 'next/server';

import type {
  Prisma,
  PrototypeAnnotation,
  PrototypeAnnotationReply,
} from '@/generated/prisma/client';
import {
  ANNOTATION_CATEGORIES,
  ANNOTATION_KINDS,
  ANNOTATION_MANAGEMENT_SORTS,
  ANNOTATION_STATUSES,
  GUEST_TOKEN_COOKIE_NAME,
  batchAnnotationActionSchema,
  buildSharePageUrl,
  canCreateAnnotationKind,
  computeAnnotationPermissions,
  computeReplyPermissions,
  createAnnotationReplySchema,
  createAnnotationSchema,
  updateAnnotationReplySchema,
  updateAnnotationSchema,
  updateShareSettingsSchema,
  workspaceCreateReplySchema,
  workspaceUpdateAnnotationSchema,
  workspaceUpdateReplySchema,
  type AnnotationActor,
  type AnnotationAnchor,
  type AnnotationCategory,
  type AnnotationDeviceMode,
  type AnnotationKind,
  type AnnotationRoleTag,
  type AnnotationStatus,
} from '@/lib/domain/annotation';
import { isAdminRole } from '@/lib/domain/roles';
import { prisma } from '@/lib/prisma';
import {
  ensureActiveVersionShare,
  isShareActive,
  resolveActiveShareByToken,
  type ActiveShareRecord,
  type ShareViewerUser,
} from '@/lib/server/share-service';
import type {
  AnnotationItem,
  AnnotationManagementPagePathOption,
  AnnotationManagementSort,
  AnnotationManagementStats,
  AnnotationManagementVersionOption,
  AnnotationReplyItem,
  BatchAnnotationActionResponse,
  ProductAnnotationsManagementResponse,
  ShareAnnotationsResponse,
  UpdateVersionShareSettingsResponse,
} from '@/lib/types';

export class AnnotationServiceError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'AnnotationServiceError';
    this.status = status;
  }
}

export type ListAnnotationsFilters = {
  status?: string | null;
  kind?: string | null;
  pagePath?: string | null;
  q?: string | null;
};

type AnnotationWithRelations = PrototypeAnnotation & {
  author?: { image: string | null } | null;
  replies?: Array<
    PrototypeAnnotationReply & {
      author?: { image: string | null } | null;
    }
  >;
};

type ReplyWithRelations = PrototypeAnnotationReply & {
  author?: { image: string | null } | null;
};

export function createGuestToken() {
  return crypto.randomBytes(24).toString('base64url');
}

export function hashGuestToken(rawToken: string) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function readGuestTokenFromRequest(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) {
    return null;
  }

  for (const part of cookieHeader.split(';')) {
    const separatorIndex = part.indexOf('=');
    if (separatorIndex <= 0) {
      continue;
    }

    const name = part.slice(0, separatorIndex).trim();
    if (name !== GUEST_TOKEN_COOKIE_NAME) {
      continue;
    }

    const rawValue = part.slice(separatorIndex + 1).trim();
    if (!rawValue) {
      return null;
    }

    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }

  return null;
}

export function attachGuestTokenCookie<T extends NextResponse>(response: T, rawToken: string, request: Request): T {
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const secure = forwardedProto === 'https' || request.url.startsWith('https:');

  response.cookies.set({
    name: GUEST_TOKEN_COOKIE_NAME,
    value: rawToken,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    secure,
  });

  return response;
}

export function buildAnnotationActor(
  user: ShareViewerUser,
  request: Request,
  ownerId: string,
  guestTokenOverride?: string | null,
): AnnotationActor {
  const rawGuestToken = guestTokenOverride ?? readGuestTokenFromRequest(request);
  const userId = user?.id ?? null;

  return {
    userId,
    isOwner: Boolean(userId && userId === ownerId),
    isAdmin: isAdminRole(user?.role),
    guestTokenHash: rawGuestToken ? hashGuestToken(rawGuestToken) : null,
  };
}

export function buildWorkspaceAnnotationActor(
  user: ShareViewerUser,
  ownerId: string,
): AnnotationActor {
  const userId = user?.id ?? null;

  return {
    userId,
    isOwner: Boolean(userId && userId === ownerId),
    isAdmin: isAdminRole(user?.role),
    guestTokenHash: null,
  };
}

export async function resolveAnnotationAccess(
  token: string,
  user: ShareViewerUser,
  request: Request,
  guestTokenOverride?: string | null,
): Promise<(ActiveShareRecord & { actor: AnnotationActor }) | null> {
  const resolved = await resolveActiveShareByToken(token);
  if (!resolved) {
    return null;
  }

  return {
    ...resolved,
    actor: buildAnnotationActor(user, request, resolved.product.ownerId, guestTokenOverride),
  };
}

async function requireActiveShare(token: string): Promise<ActiveShareRecord> {
  const resolved = await resolveActiveShareByToken(token);
  if (!resolved) {
    throw new AnnotationServiceError('Share not found', 404);
  }

  return resolved;
}

type AuthorIdentity = {
  authorId: string | null;
  authorName: string;
  authorRoleTag: AnnotationRoleTag | null;
  isGuest: boolean;
  guestTokenHash: string | null;
};

async function resolveAuthorIdentity(
  actor: AnnotationActor,
  input: { authorName?: string; authorRoleTag?: AnnotationRoleTag | null },
): Promise<AuthorIdentity> {
  if (actor.userId) {
    const user = await prisma.user.findUnique({
      where: { id: actor.userId },
      select: { id: true, name: true, email: true },
    });

    if (!user) {
      throw new AnnotationServiceError('Unauthorized', 401);
    }

    return {
      authorId: user.id,
      authorName: user.name?.trim() || user.email,
      authorRoleTag: null,
      isGuest: false,
      guestTokenHash: null,
    };
  }

  const authorName = input.authorName?.trim();
  if (!authorName) {
    throw new AnnotationServiceError('Author name is required', 400);
  }

  if (!actor.guestTokenHash) {
    throw new AnnotationServiceError('Guest token is required', 400);
  }

  return {
    authorId: null,
    authorName,
    authorRoleTag: input.authorRoleTag ?? null,
    isGuest: true,
    guestTokenHash: actor.guestTokenHash,
  };
}

async function resolveActorDisplayName(actor: AnnotationActor, fallbackAuthorName?: string) {
  if (actor.userId) {
    const user = await prisma.user.findUnique({
      where: { id: actor.userId },
      select: { id: true, name: true, email: true },
    });

    if (!user) {
      throw new AnnotationServiceError('Unauthorized', 401);
    }

    return {
      id: user.id,
      name: user.name?.trim() || user.email,
      isGuest: false,
    };
  }

  return {
    id: null as string | null,
    name: fallbackAuthorName?.trim() || 'Guest',
    isGuest: true,
  };
}

function parseAnnotationAnchor(annotation: PrototypeAnnotation): AnnotationAnchor {
  try {
    return JSON.parse(annotation.anchorJson) as AnnotationAnchor;
  } catch {
    return {
      pagePath: annotation.pagePath,
      cssSelector: annotation.elementTag,
      xpath: annotation.elementTag,
      tagName: annotation.elementTag,
      textSnippet: annotation.elementText ?? undefined,
      rectInElement: { xRatio: 0, yRatio: 0 },
      viewport: {
        width: annotation.viewportWidth,
        height: annotation.viewportHeight,
        device: annotation.deviceMode as AnnotationDeviceMode,
      },
      elementRect: { width: 0, height: 0 },
    };
  }
}

function serializeReply(
  reply: ReplyWithRelations,
  actor: AnnotationActor,
  ownerId: string,
  isReadOnlyArchive = false,
): AnnotationReplyItem {
  const permissions = isReadOnlyArchive
    ? { canEdit: false, canDelete: false }
    : computeReplyPermissions(actor, {
        authorId: reply.authorId,
        isGuest: reply.isGuest,
        guestTokenHash: reply.guestTokenHash,
      });

  return {
    id: reply.id,
    annotationId: reply.annotationId,
    content: reply.content,
    authorName: reply.authorName,
    authorAvatar: reply.author?.image ?? null,
    authorRoleTag: (reply.authorRoleTag as AnnotationRoleTag | null) ?? null,
    isGuest: reply.isGuest,
    isOwner: Boolean(reply.authorId && reply.authorId === ownerId),
    createdAt: reply.createdAt.toISOString(),
    updatedAt: reply.updatedAt.toISOString(),
    canEdit: permissions.canEdit,
    canDelete: permissions.canDelete,
  };
}

function serializeAnnotation(
  annotation: AnnotationWithRelations,
  actor: AnnotationActor,
  ownerId: string,
  allowComments: boolean,
  isReadOnlyArchive = false,
): AnnotationItem {
  const permissions = isReadOnlyArchive
    ? { canEdit: false, canDelete: false, canResolve: false, canToggleKind: false }
    : computeAnnotationPermissions(actor, annotation, allowComments);
  const replies = [...(annotation.replies ?? [])].sort(
    (left, right) => left.createdAt.getTime() - right.createdAt.getTime(),
  );

  return {
    id: annotation.id,
    number: annotation.number,
    kind: annotation.kind as AnnotationKind,
    category: annotation.category as AnnotationCategory,
    status: annotation.status as AnnotationStatus,
    content: annotation.content,
    pagePath: annotation.pagePath,
    elementTag: annotation.elementTag,
    elementText: annotation.elementText,
    anchor: parseAnnotationAnchor(annotation),
    viewportWidth: annotation.viewportWidth,
    viewportHeight: annotation.viewportHeight,
    deviceMode: annotation.deviceMode as AnnotationDeviceMode,
    authorName: annotation.authorName,
    authorAvatar: annotation.author?.image ?? null,
    authorRoleTag: (annotation.authorRoleTag as AnnotationRoleTag | null) ?? null,
    isGuest: annotation.isGuest,
    isOwner: Boolean(annotation.authorId && annotation.authorId === ownerId),
    resolvedByName: annotation.resolvedByName,
    resolvedByIsGuest: annotation.resolvedByIsGuest ?? null,
    resolvedAt: annotation.resolvedAt?.toISOString() ?? null,
    createdAt: annotation.createdAt.toISOString(),
    updatedAt: annotation.updatedAt.toISOString(),
    replies: replies.map((reply) => serializeReply(reply, actor, ownerId, isReadOnlyArchive)),
    permissions,
  };
}

export async function listShareAnnotations(
  token: string,
  actor: AnnotationActor,
  filters: ListAnnotationsFilters = {},
): Promise<ShareAnnotationsResponse> {
  const { share, version, product } = await requireActiveShare(token);

  const status = filters.status?.trim() || undefined;
  if (status && !ANNOTATION_STATUSES.includes(status as AnnotationStatus)) {
    throw new AnnotationServiceError('Invalid annotation status', 400);
  }

  const kind = filters.kind?.trim() || undefined;
  if (kind && !ANNOTATION_KINDS.includes(kind as AnnotationKind)) {
    throw new AnnotationServiceError('Invalid annotation kind', 400);
  }

  const pagePath = filters.pagePath?.trim() || undefined;
  const q = filters.q?.trim() || undefined;

  const where: Prisma.PrototypeAnnotationWhereInput = { versionId: version.id };
  if (status) {
    where.status = status;
  }
  if (kind) {
    where.kind = kind;
  }
  if (pagePath) {
    where.pagePath = pagePath;
  }
  if (q) {
    where.OR = [
      { content: { contains: q } },
      { authorName: { contains: q } },
      { elementText: { contains: q } },
      { replies: { some: { content: { contains: q } } } },
    ];
  }

  const annotations = await prisma.prototypeAnnotation.findMany({
    where,
    include: {
      author: { select: { image: true } },
      replies: {
        orderBy: { createdAt: 'asc' },
        include: { author: { select: { image: true } } },
      },
    },
    orderBy: { number: 'asc' },
  });

  return {
    items: annotations.map((annotation) => serializeAnnotation(annotation, actor, product.ownerId, share.allowComments)),
    allowComments: share.allowComments,
  };
}

export async function createShareAnnotation(
  token: string,
  actor: AnnotationActor,
  input: unknown,
): Promise<AnnotationItem> {
  const parsed = createAnnotationSchema.safeParse(input);
  if (!parsed.success) {
    throw new AnnotationServiceError(parsed.error.issues[0]?.message ?? 'Invalid annotation', 400);
  }

  const { share, version, product } = await requireActiveShare(token);
  const kind = parsed.data.kind;

  if (!canCreateAnnotationKind(actor, kind)) {
    throw new AnnotationServiceError('Owner notes can only be created by the prototype owner or an admin', 403);
  }

  const isModerator = actor.isOwner || actor.isAdmin;
  if (!share.allowComments && !isModerator) {
    throw new AnnotationServiceError('Comments are disabled for this share', 403);
  }

  const identity = await resolveAuthorIdentity(actor, parsed.data);
  const anchor = parsed.data.anchor;

  const created = await prisma.$transaction(async (tx) => {
    const updatedVersion = await tx.productVersion.update({
      where: { id: version.id },
      data: { annotationSeq: { increment: 1 } },
      select: { annotationSeq: true },
    });

    return tx.prototypeAnnotation.create({
      data: {
        versionId: version.id,
        number: updatedVersion.annotationSeq,
        kind,
        category: parsed.data.category,
        status: 'open',
        content: parsed.data.content,
        pagePath: anchor.pagePath,
        elementTag: anchor.tagName,
        elementText: anchor.textSnippet ?? null,
        anchorJson: JSON.stringify(anchor),
        viewportWidth: anchor.viewport.width,
        viewportHeight: anchor.viewport.height,
        deviceMode: anchor.viewport.device,
        authorId: identity.authorId,
        authorName: identity.authorName,
        authorRoleTag: identity.authorRoleTag,
        isGuest: identity.isGuest,
        guestTokenHash: identity.guestTokenHash,
      },
      include: {
        author: { select: { image: true } },
        replies: { include: { author: { select: { image: true } } } },
      },
    });
  });

  return serializeAnnotation(created, actor, product.ownerId, share.allowComments);
}

export async function updateShareAnnotation(
  token: string,
  actor: AnnotationActor,
  annotationId: string,
  input: unknown,
): Promise<AnnotationItem> {
  const parsed = updateAnnotationSchema.safeParse(input);
  if (!parsed.success) {
    throw new AnnotationServiceError(parsed.error.issues[0]?.message ?? 'Invalid annotation update', 400);
  }

  const { share, version, product } = await requireActiveShare(token);

  const annotation = await prisma.prototypeAnnotation.findUnique({
    where: { id: annotationId },
    include: {
      author: { select: { image: true } },
      replies: {
        orderBy: { createdAt: 'asc' },
        include: { author: { select: { image: true } } },
      },
    },
  });

  if (!annotation || annotation.versionId !== version.id) {
    throw new AnnotationServiceError('Annotation not found', 404);
  }

  const isModerator = actor.isOwner || actor.isAdmin;
  if (annotation.kind === 'owner_note' && !isModerator) {
    throw new AnnotationServiceError('Owner notes can only be modified by the prototype owner or an admin', 403);
  }

  const permissions = computeAnnotationPermissions(actor, annotation, share.allowComments);
  const changesContent = parsed.data.content !== undefined || parsed.data.category !== undefined;

  if (changesContent && !permissions.canEdit) {
    throw new AnnotationServiceError('Forbidden', 403);
  }
  if (parsed.data.status !== undefined && !permissions.canResolve) {
    throw new AnnotationServiceError('Forbidden', 403);
  }
  if (parsed.data.kind !== undefined && parsed.data.kind !== annotation.kind && !permissions.canToggleKind) {
    throw new AnnotationServiceError('Forbidden', 403);
  }

  const data: Prisma.PrototypeAnnotationUncheckedUpdateInput = {};
  if (parsed.data.content !== undefined) {
    data.content = parsed.data.content;
  }
  if (parsed.data.category !== undefined) {
    data.category = parsed.data.category;
  }
  if (parsed.data.kind !== undefined) {
    data.kind = parsed.data.kind;
  }
  if (parsed.data.status !== undefined) {
    data.status = parsed.data.status;
    if (parsed.data.status === 'resolved') {
      const resolver = await resolveActorDisplayName(actor, parsed.data.authorName);
      data.resolvedById = resolver.id;
      data.resolvedByName = resolver.name;
      data.resolvedByIsGuest = resolver.isGuest;
      data.resolvedAt = new Date();
    } else {
      data.resolvedById = null;
      data.resolvedByName = null;
      data.resolvedByIsGuest = null;
      data.resolvedAt = null;
    }
  }

  const updated = await prisma.prototypeAnnotation.update({
    where: { id: annotation.id },
    data,
    include: {
      author: { select: { image: true } },
      replies: {
        orderBy: { createdAt: 'asc' },
        include: { author: { select: { image: true } } },
      },
    },
  });

  return serializeAnnotation(updated, actor, product.ownerId, share.allowComments);
}

export async function deleteShareAnnotation(
  token: string,
  actor: AnnotationActor,
  annotationId: string,
): Promise<void> {
  const { share, version } = await requireActiveShare(token);

  const annotation = await prisma.prototypeAnnotation.findUnique({
    where: { id: annotationId },
  });

  if (!annotation || annotation.versionId !== version.id) {
    throw new AnnotationServiceError('Annotation not found', 404);
  }

  const permissions = computeAnnotationPermissions(actor, annotation, share.allowComments);
  if (!permissions.canDelete) {
    throw new AnnotationServiceError('Forbidden', 403);
  }

  await prisma.prototypeAnnotation.delete({ where: { id: annotation.id } });
}

export async function createShareAnnotationReply(
  token: string,
  actor: AnnotationActor,
  annotationId: string,
  input: unknown,
): Promise<AnnotationReplyItem> {
  const parsed = createAnnotationReplySchema.safeParse(input);
  if (!parsed.success) {
    throw new AnnotationServiceError(parsed.error.issues[0]?.message ?? 'Invalid reply', 400);
  }

  const { share, version, product } = await requireActiveShare(token);

  const annotation = await prisma.prototypeAnnotation.findUnique({
    where: { id: annotationId },
    select: { id: true, versionId: true },
  });

  if (!annotation || annotation.versionId !== version.id) {
    throw new AnnotationServiceError('Annotation not found', 404);
  }

  const isModerator = actor.isOwner || actor.isAdmin;
  if (!share.allowComments && !isModerator) {
    throw new AnnotationServiceError('Comments are disabled for this share', 403);
  }

  const identity = await resolveAuthorIdentity(actor, parsed.data);

  const reply = await prisma.prototypeAnnotationReply.create({
    data: {
      annotationId: annotation.id,
      content: parsed.data.content,
      authorId: identity.authorId,
      authorName: identity.authorName,
      authorRoleTag: identity.authorRoleTag,
      isGuest: identity.isGuest,
      guestTokenHash: identity.guestTokenHash,
    },
    include: { author: { select: { image: true } } },
  });

  return serializeReply(reply, actor, product.ownerId);
}

export async function updateShareReply(
  token: string,
  actor: AnnotationActor,
  replyId: string,
  input: unknown,
): Promise<AnnotationReplyItem> {
  const parsed = updateAnnotationReplySchema.safeParse(input);
  if (!parsed.success) {
    throw new AnnotationServiceError(parsed.error.issues[0]?.message ?? 'Invalid reply update', 400);
  }

  const { version, product } = await requireActiveShare(token);

  const reply = await prisma.prototypeAnnotationReply.findUnique({
    where: { id: replyId },
    include: {
      annotation: { select: { versionId: true } },
      author: { select: { image: true } },
    },
  });

  if (!reply || reply.annotation.versionId !== version.id) {
    throw new AnnotationServiceError('Reply not found', 404);
  }

  const permissions = computeReplyPermissions(actor, reply);
  if (!permissions.canEdit) {
    throw new AnnotationServiceError('Forbidden', 403);
  }

  const updated = await prisma.prototypeAnnotationReply.update({
    where: { id: reply.id },
    data: { content: parsed.data.content },
    include: { author: { select: { image: true } } },
  });

  return serializeReply(updated, actor, product.ownerId);
}

export async function deleteShareReply(
  token: string,
  actor: AnnotationActor,
  replyId: string,
): Promise<void> {
  const { version } = await requireActiveShare(token);

  const reply = await prisma.prototypeAnnotationReply.findUnique({
    where: { id: replyId },
    include: { annotation: { select: { versionId: true } } },
  });

  if (!reply || reply.annotation.versionId !== version.id) {
    throw new AnnotationServiceError('Reply not found', 404);
  }

  const permissions = computeReplyPermissions(actor, reply);
  if (!permissions.canDelete) {
    throw new AnnotationServiceError('Forbidden', 403);
  }

  await prisma.prototypeAnnotationReply.delete({ where: { id: reply.id } });
}

const SELECTABLE_VERSION_STATUSES = ['published', 'offline'] as const;
const OFFLINE_READ_ONLY_MESSAGE = 'Offline versions are read-only';

export type ListProductAnnotationsFilters = {
  version?: string | null;
  status?: string | null;
  kind?: string | null;
  category?: string | null;
  pagePath?: string | null;
  q?: string | null;
  sort?: string | null;
  page?: number | string | null;
  pageSize?: number | string | null;
};

export type ExportProductAnnotationsFilters = Omit<ListProductAnnotationsFilters, 'page' | 'pageSize'> & {
  locale?: string | null;
};

function parsePositiveInt(value: number | string | null | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.floor(value);
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) {
      return Math.floor(parsed);
    }
  }
  return fallback;
}

function normalizeManagementFilters(filters: ListProductAnnotationsFilters) {
  const rawStatus = filters.status?.trim() || 'all';
  if (rawStatus !== 'all' && !ANNOTATION_STATUSES.includes(rawStatus as AnnotationStatus)) {
    throw new AnnotationServiceError('Invalid annotation status', 400);
  }

  const rawKind = filters.kind?.trim() || 'all';
  if (rawKind !== 'all' && !ANNOTATION_KINDS.includes(rawKind as AnnotationKind)) {
    throw new AnnotationServiceError('Invalid annotation kind', 400);
  }

  const rawCategory = filters.category?.trim() || 'all';
  if (rawCategory !== 'all' && !ANNOTATION_CATEGORIES.includes(rawCategory as AnnotationCategory)) {
    throw new AnnotationServiceError('Invalid annotation category', 400);
  }

  const rawSort = filters.sort?.trim() || 'newest';
  if (!ANNOTATION_MANAGEMENT_SORTS.includes(rawSort as AnnotationManagementSort)) {
    throw new AnnotationServiceError('Invalid annotation sort', 400);
  }

  const pagePath = filters.pagePath?.trim() || undefined;
  const q = filters.q?.trim() || undefined;
  const version = filters.version?.trim() || undefined;
  const page = Math.max(1, parsePositiveInt(filters.page, 1));
  const pageSize = Math.min(100, Math.max(1, parsePositiveInt(filters.pageSize, 20)));

  return {
    version,
    status: rawStatus as 'all' | AnnotationStatus,
    kind: rawKind as 'all' | AnnotationKind,
    category: rawCategory as 'all' | AnnotationCategory,
    pagePath,
    q,
    sort: rawSort as AnnotationManagementSort,
    page,
    pageSize,
  };
}

function buildManagementWhereClause(
  versionId: number,
  filters: ReturnType<typeof normalizeManagementFilters>,
): Prisma.PrototypeAnnotationWhereInput {
  const where: Prisma.PrototypeAnnotationWhereInput = { versionId };

  if (filters.status !== 'all') {
    where.status = filters.status;
  }
  if (filters.kind !== 'all') {
    where.kind = filters.kind;
  }
  if (filters.category !== 'all') {
    where.category = filters.category;
  }
  if (filters.pagePath) {
    where.pagePath = filters.pagePath;
  }
  if (filters.q) {
    const orClauses: Prisma.PrototypeAnnotationWhereInput[] = [
      { content: { contains: filters.q } },
      { authorName: { contains: filters.q } },
      { elementText: { contains: filters.q } },
      { pagePath: { contains: filters.q } },
      { replies: { some: { content: { contains: filters.q } } } },
    ];
    const numberMatch = /^#?(\d+)$/.exec(filters.q);
    if (numberMatch) {
      const parsedNumber = Number(numberMatch[1]);
      if (Number.isSafeInteger(parsedNumber) && parsedNumber > 0) {
        orClauses.push({ number: parsedNumber });
      }
    }
    where.OR = orClauses;
  }

  return where;
}

function buildManagementOrderBy(
  sort: AnnotationManagementSort,
): Prisma.PrototypeAnnotationOrderByWithRelationInput[] {
  switch (sort) {
    case 'updated':
      return [{ updatedAt: 'desc' }, { createdAt: 'desc' }];
    case 'number_asc':
      return [{ number: 'asc' }];
    case 'most_replied':
      return [{ replies: { _count: 'desc' } }, { createdAt: 'desc' }];
    case 'newest':
    default:
      return [{ createdAt: 'desc' }, { number: 'desc' }];
  }
}

function selectDefaultVersion<T extends { status: string; isDefault: boolean }>(versions: T[]): T | null {
  return (
    versions.find((item) => item.status === 'published' && item.isDefault) ??
    versions.find((item) => item.status === 'published') ??
    versions.find((item) => item.status === 'offline') ??
    null
  );
}

function readLatestActiveShareAllowComments(
  shares: Array<{ revokedAt: Date | null; expiresAt: Date | null; allowComments: boolean }>,
): boolean {
  const active = shares.find((share) => isShareActive(share));
  return active ? active.allowComments : false;
}

async function resolveProductAndSelectableVersions(ownerId: string, productKey: string) {
  const product = await prisma.product.findFirst({
    where: { key: productKey, ownerId },
    include: {
      versions: {
        where: { status: { in: [...SELECTABLE_VERSION_STATUSES] } },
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
  });

  if (!product) {
    throw new AnnotationServiceError('Product not found', 404);
  }

  return product;
}

async function buildVersionOptions(
  versions: Awaited<ReturnType<typeof resolveProductAndSelectableVersions>>['versions'],
  ownerId: string,
): Promise<AnnotationManagementVersionOption[]> {
  const versionIds = versions.map((item) => item.id);
  const statsRows = versionIds.length
    ? await prisma.prototypeAnnotation.groupBy({
        by: ['versionId', 'status', 'kind'],
        where: { versionId: { in: versionIds } },
        _count: { _all: true },
      })
    : [];

  const statsMap = new Map<number, { total: number; open: number; resolved: number; ownerNote: number }>();
  for (const row of statsRows) {
    const current = statsMap.get(row.versionId) ?? { total: 0, open: 0, resolved: 0, ownerNote: 0 };
    const count = row._count._all;
    current.total += count;
    if (row.status === 'open') {
      current.open += count;
    } else if (row.status === 'resolved') {
      current.resolved += count;
    }
    if (row.kind === 'owner_note') {
      current.ownerNote += count;
    }
    statsMap.set(row.versionId, current);
  }

  const options: AnnotationManagementVersionOption[] = [];
  const now = new Date();
  for (const version of versions) {
    let shareToken: string | null = null;
    let shareUrl: string | null = null;
    let allowComments = false;

    if (version.status === 'published') {
      const existingShare = version.shares[0];
      const activeShare =
        existingShare && isShareActive(existingShare, now)
          ? existingShare
          : await ensureActiveVersionShare(version.id, ownerId);
      shareToken = activeShare.token;
      shareUrl = buildSharePageUrl(activeShare.token);
      allowComments = activeShare.allowComments;
    }

    options.push({
      id: version.id,
      version: version.version,
      title: version.title,
      status: version.status,
      isDefault: version.isDefault,
      shareToken,
      shareUrl,
      allowComments,
      annotationStats: statsMap.get(version.id) ?? { total: 0, open: 0, resolved: 0, ownerNote: 0 },
      createdAt: version.createdAt.toISOString(),
    });
  }

  return options;
}

export async function listProductAnnotations(
  ownerId: string,
  productKey: string,
  actor: AnnotationActor,
  filters: ListProductAnnotationsFilters = {},
): Promise<ProductAnnotationsManagementResponse> {
  const normalized = normalizeManagementFilters(filters);
  const product = await resolveProductAndSelectableVersions(ownerId, productKey);
  const versions = await buildVersionOptions(product.versions, ownerId);

  const selectedVersion = normalized.version
    ? versions.find((item) => item.version === normalized.version) ?? null
    : selectDefaultVersion(versions);

  if (normalized.version && !selectedVersion) {
    throw new AnnotationServiceError('Version not found', 404);
  }

  const productSummary = {
    id: product.id,
    key: product.key,
    name: product.name,
    description: product.description,
  };

  if (!selectedVersion) {
    return {
      product: productSummary,
      versions,
      selectedVersion: null,
      isReadOnlyArchive: false,
      stats: { total: 0, open: 0, resolved: 0, ownerNote: 0, pageCount: 0, replyCount: 0 },
      pagePaths: [],
      items: [],
      total: 0,
      page: normalized.page,
      pageSize: normalized.pageSize,
      totalPages: 1,
    };
  }

  const isReadOnlyArchive = selectedVersion.status !== 'published';
  const where = buildManagementWhereClause(selectedVersion.id, normalized);
  const orderBy = buildManagementOrderBy(normalized.sort);

  const [annotations, total, pagePathGroups, replyCount] = await Promise.all([
    prisma.prototypeAnnotation.findMany({
      where,
      include: {
        author: { select: { image: true } },
        replies: {
          orderBy: { createdAt: 'asc' },
          include: { author: { select: { image: true } } },
        },
      },
      orderBy,
      skip: (normalized.page - 1) * normalized.pageSize,
      take: normalized.pageSize,
    }),
    prisma.prototypeAnnotation.count({ where }),
    prisma.prototypeAnnotation.groupBy({
      by: ['pagePath'],
      where: { versionId: selectedVersion.id },
      _count: { _all: true },
    }),
    prisma.prototypeAnnotationReply.count({
      where: { annotation: { versionId: selectedVersion.id } },
    }),
  ]);

  const pagePaths: AnnotationManagementPagePathOption[] = pagePathGroups
    .map((group) => ({ pagePath: group.pagePath, count: group._count._all }))
    .sort((left, right) => right.count - left.count || left.pagePath.localeCompare(right.pagePath));

  const stats: AnnotationManagementStats = {
    total: selectedVersion.annotationStats.total,
    open: selectedVersion.annotationStats.open,
    resolved: selectedVersion.annotationStats.resolved,
    ownerNote: selectedVersion.annotationStats.ownerNote,
    pageCount: pagePaths.length,
    replyCount,
  };

  return {
    product: productSummary,
    versions,
    selectedVersion,
    isReadOnlyArchive,
    stats,
    pagePaths,
    items: annotations.map((annotation) =>
      serializeAnnotation(
        annotation,
        actor,
        product.ownerId,
        selectedVersion.allowComments,
        isReadOnlyArchive,
      ),
    ),
    total,
    page: normalized.page,
    pageSize: normalized.pageSize,
    totalPages: Math.max(1, Math.ceil(total / normalized.pageSize)),
  };
}

export async function batchUpdateProductAnnotations(
  ownerId: string,
  productKey: string,
  actor: AnnotationActor,
  input: unknown,
): Promise<BatchAnnotationActionResponse> {
  const parsed = batchAnnotationActionSchema.safeParse(input);
  if (!parsed.success) {
    throw new AnnotationServiceError(parsed.error.issues[0]?.message ?? 'Invalid batch action', 400);
  }

  if (!actor.isOwner && !actor.isAdmin) {
    throw new AnnotationServiceError('Forbidden', 403);
  }

  const product = await prisma.product.findFirst({
    where: { key: productKey, ownerId },
    select: { id: true, ownerId: true },
  });
  if (!product) {
    throw new AnnotationServiceError('Product not found', 404);
  }

  const version = await prisma.productVersion.findFirst({
    where: { productId: product.id, version: parsed.data.version },
    select: { id: true, status: true },
  });
  if (!version) {
    throw new AnnotationServiceError('Version not found', 404);
  }
  if (version.status !== 'published') {
    throw new AnnotationServiceError(OFFLINE_READ_ONLY_MESSAGE, 400);
  }

  const uniqueIds = Array.from(new Set(parsed.data.ids));
  const resolver =
    parsed.data.action === 'resolve' ? await resolveActorDisplayName(actor) : null;

  const affectedCount = await prisma.$transaction(async (tx) => {
    const foundCount = await tx.prototypeAnnotation.count({
      where: {
        id: { in: uniqueIds },
        versionId: version.id,
      },
    });
    if (foundCount !== uniqueIds.length) {
      throw new AnnotationServiceError('Some annotations were not found', 404);
    }

    if (parsed.data.action === 'resolve') {
      const updated = await tx.prototypeAnnotation.updateMany({
        where: { id: { in: uniqueIds }, versionId: version.id },
        data: {
          status: 'resolved',
          resolvedById: resolver?.id ?? null,
          resolvedByName: resolver?.name ?? 'User',
          resolvedByIsGuest: false,
          resolvedAt: new Date(),
        },
      });
      return updated.count;
    }

    if (parsed.data.action === 'reopen') {
      const updated = await tx.prototypeAnnotation.updateMany({
        where: { id: { in: uniqueIds }, versionId: version.id },
        data: {
          status: 'open',
          resolvedById: null,
          resolvedByName: null,
          resolvedByIsGuest: null,
          resolvedAt: null,
        },
      });
      return updated.count;
    }

    const deleted = await tx.prototypeAnnotation.deleteMany({
      where: { id: { in: uniqueIds }, versionId: version.id },
    });
    return deleted.count;
  });

  return {
    action: parsed.data.action,
    affectedCount,
  };
}

export async function updateProductAnnotation(
  ownerId: string,
  productKey: string,
  actor: AnnotationActor,
  annotationId: string,
  input: unknown,
): Promise<AnnotationItem> {
  const parsed = workspaceUpdateAnnotationSchema.safeParse(input);
  if (!parsed.success) {
    throw new AnnotationServiceError(parsed.error.issues[0]?.message ?? 'Invalid annotation update', 400);
  }

  const product = await prisma.product.findFirst({
    where: { key: productKey, ownerId },
    select: { id: true, ownerId: true },
  });
  if (!product) {
    throw new AnnotationServiceError('Product not found', 404);
  }

  const annotation = await prisma.prototypeAnnotation.findUnique({
    where: { id: annotationId },
    include: {
      version: {
        select: {
          id: true,
          productId: true,
          status: true,
          shares: {
            where: { revokedAt: null },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      },
      author: { select: { image: true } },
      replies: {
        orderBy: { createdAt: 'asc' },
        include: { author: { select: { image: true } } },
      },
    },
  });

  if (!annotation || annotation.version.productId !== product.id) {
    throw new AnnotationServiceError('Annotation not found', 404);
  }
  if (annotation.version.status !== 'published') {
    throw new AnnotationServiceError(OFFLINE_READ_ONLY_MESSAGE, 400);
  }

  const isModerator = actor.isOwner || actor.isAdmin;
  if (annotation.kind === 'owner_note' && !isModerator) {
    throw new AnnotationServiceError('Owner notes can only be modified by the prototype owner or an admin', 403);
  }

  const allowComments = readLatestActiveShareAllowComments(annotation.version.shares);
  const permissions = computeAnnotationPermissions(actor, annotation, allowComments);
  const changesContent = parsed.data.content !== undefined || parsed.data.category !== undefined;

  if (changesContent && !permissions.canEdit) {
    throw new AnnotationServiceError('Forbidden', 403);
  }
  if (parsed.data.status !== undefined && !permissions.canResolve) {
    throw new AnnotationServiceError('Forbidden', 403);
  }
  if (parsed.data.kind !== undefined && parsed.data.kind !== annotation.kind && !permissions.canToggleKind) {
    throw new AnnotationServiceError('Forbidden', 403);
  }

  const data: Prisma.PrototypeAnnotationUncheckedUpdateInput = {};
  if (parsed.data.content !== undefined) {
    data.content = parsed.data.content;
  }
  if (parsed.data.category !== undefined) {
    data.category = parsed.data.category;
  }
  if (parsed.data.kind !== undefined) {
    data.kind = parsed.data.kind;
  }
  if (parsed.data.status !== undefined) {
    data.status = parsed.data.status;
    if (parsed.data.status === 'resolved') {
      const resolver = await resolveActorDisplayName(actor);
      data.resolvedById = resolver.id;
      data.resolvedByName = resolver.name;
      data.resolvedByIsGuest = resolver.isGuest;
      data.resolvedAt = new Date();
    } else {
      data.resolvedById = null;
      data.resolvedByName = null;
      data.resolvedByIsGuest = null;
      data.resolvedAt = null;
    }
  }

  const updated = await prisma.prototypeAnnotation.update({
    where: { id: annotation.id },
    data,
    include: {
      author: { select: { image: true } },
      replies: {
        orderBy: { createdAt: 'asc' },
        include: { author: { select: { image: true } } },
      },
    },
  });

  return serializeAnnotation(updated, actor, product.ownerId, allowComments);
}

export async function deleteProductAnnotation(
  ownerId: string,
  productKey: string,
  actor: AnnotationActor,
  annotationId: string,
): Promise<void> {
  const product = await prisma.product.findFirst({
    where: { key: productKey, ownerId },
    select: { id: true, ownerId: true },
  });
  if (!product) {
    throw new AnnotationServiceError('Product not found', 404);
  }

  const annotation = await prisma.prototypeAnnotation.findUnique({
    where: { id: annotationId },
    include: {
      version: {
        select: {
          productId: true,
          status: true,
          shares: {
            where: { revokedAt: null },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      },
    },
  });

  if (!annotation || annotation.version.productId !== product.id) {
    throw new AnnotationServiceError('Annotation not found', 404);
  }
  if (annotation.version.status !== 'published') {
    throw new AnnotationServiceError(OFFLINE_READ_ONLY_MESSAGE, 400);
  }

  const allowComments = readLatestActiveShareAllowComments(annotation.version.shares);
  const permissions = computeAnnotationPermissions(actor, annotation, allowComments);
  if (!permissions.canDelete) {
    throw new AnnotationServiceError('Forbidden', 403);
  }

  await prisma.prototypeAnnotation.delete({ where: { id: annotation.id } });
}

export async function createProductAnnotationReply(
  ownerId: string,
  productKey: string,
  actor: AnnotationActor,
  annotationId: string,
  input: unknown,
): Promise<AnnotationReplyItem> {
  const parsed = workspaceCreateReplySchema.safeParse(input);
  if (!parsed.success) {
    throw new AnnotationServiceError(parsed.error.issues[0]?.message ?? 'Invalid reply', 400);
  }

  const product = await prisma.product.findFirst({
    where: { key: productKey, ownerId },
    select: { id: true, ownerId: true },
  });
  if (!product) {
    throw new AnnotationServiceError('Product not found', 404);
  }

  const annotation = await prisma.prototypeAnnotation.findUnique({
    where: { id: annotationId },
    select: {
      id: true,
      version: {
        select: {
          productId: true,
          status: true,
          shares: {
            where: { revokedAt: null },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      },
    },
  });

  if (!annotation || annotation.version.productId !== product.id) {
    throw new AnnotationServiceError('Annotation not found', 404);
  }
  if (annotation.version.status !== 'published') {
    throw new AnnotationServiceError(OFFLINE_READ_ONLY_MESSAGE, 400);
  }

  const isModerator = actor.isOwner || actor.isAdmin;
  const allowComments = readLatestActiveShareAllowComments(annotation.version.shares);
  if (!allowComments && !isModerator) {
    throw new AnnotationServiceError('Comments are disabled for this share', 403);
  }

  const identity = await resolveAuthorIdentity(actor, {});

  const reply = await prisma.prototypeAnnotationReply.create({
    data: {
      annotationId: annotation.id,
      content: parsed.data.content,
      authorId: identity.authorId,
      authorName: identity.authorName,
      authorRoleTag: identity.authorRoleTag,
      isGuest: false,
      guestTokenHash: null,
    },
    include: { author: { select: { image: true } } },
  });

  return serializeReply(reply, actor, product.ownerId);
}

export async function updateProductReply(
  ownerId: string,
  productKey: string,
  actor: AnnotationActor,
  replyId: string,
  input: unknown,
): Promise<AnnotationReplyItem> {
  const parsed = workspaceUpdateReplySchema.safeParse(input);
  if (!parsed.success) {
    throw new AnnotationServiceError(parsed.error.issues[0]?.message ?? 'Invalid reply update', 400);
  }

  const product = await prisma.product.findFirst({
    where: { key: productKey, ownerId },
    select: { id: true, ownerId: true },
  });
  if (!product) {
    throw new AnnotationServiceError('Product not found', 404);
  }

  const reply = await prisma.prototypeAnnotationReply.findUnique({
    where: { id: replyId },
    include: {
      annotation: {
        select: {
          version: {
            select: { productId: true, status: true },
          },
        },
      },
      author: { select: { image: true } },
    },
  });

  if (!reply || reply.annotation.version.productId !== product.id) {
    throw new AnnotationServiceError('Reply not found', 404);
  }
  if (reply.annotation.version.status !== 'published') {
    throw new AnnotationServiceError(OFFLINE_READ_ONLY_MESSAGE, 400);
  }

  const permissions = computeReplyPermissions(actor, reply);
  if (!permissions.canEdit) {
    throw new AnnotationServiceError('Forbidden', 403);
  }

  const updated = await prisma.prototypeAnnotationReply.update({
    where: { id: reply.id },
    data: { content: parsed.data.content },
    include: { author: { select: { image: true } } },
  });

  return serializeReply(updated, actor, product.ownerId);
}

export async function deleteProductReply(
  ownerId: string,
  productKey: string,
  actor: AnnotationActor,
  replyId: string,
): Promise<void> {
  const product = await prisma.product.findFirst({
    where: { key: productKey, ownerId },
    select: { id: true, ownerId: true },
  });
  if (!product) {
    throw new AnnotationServiceError('Product not found', 404);
  }

  const reply = await prisma.prototypeAnnotationReply.findUnique({
    where: { id: replyId },
    include: {
      annotation: {
        select: {
          version: {
            select: { productId: true, status: true },
          },
        },
      },
    },
  });

  if (!reply || reply.annotation.version.productId !== product.id) {
    throw new AnnotationServiceError('Reply not found', 404);
  }
  if (reply.annotation.version.status !== 'published') {
    throw new AnnotationServiceError(OFFLINE_READ_ONLY_MESSAGE, 400);
  }

  const permissions = computeReplyPermissions(actor, reply);
  if (!permissions.canDelete) {
    throw new AnnotationServiceError('Forbidden', 403);
  }

  await prisma.prototypeAnnotationReply.delete({ where: { id: reply.id } });
}

export async function updateVersionShareSettings(
  ownerId: string,
  productKey: string,
  versionStr: string,
  input: unknown,
): Promise<UpdateVersionShareSettingsResponse> {
  const parsed = updateShareSettingsSchema.safeParse(input);
  if (!parsed.success) {
    throw new AnnotationServiceError(parsed.error.issues[0]?.message ?? 'Invalid share settings', 400);
  }

  const product = await prisma.product.findFirst({
    where: { key: productKey, ownerId },
    select: { id: true, ownerId: true },
  });
  if (!product) {
    throw new AnnotationServiceError('Product not found', 404);
  }

  const version = await prisma.productVersion.findFirst({
    where: { productId: product.id, version: versionStr },
    select: { id: true, version: true, status: true },
  });
  if (!version) {
    throw new AnnotationServiceError('Version not found', 404);
  }
  if (version.status !== 'published') {
    throw new AnnotationServiceError(OFFLINE_READ_ONLY_MESSAGE, 400);
  }

  const share = await ensureActiveVersionShare(version.id, ownerId);
  const updated = await prisma.prototypeShare.update({
    where: { id: share.id },
    data: { allowComments: parsed.data.allowComments },
  });

  return {
    version: version.version,
    shareToken: updated.token,
    allowComments: updated.allowComments,
  };
}

export function sanitizeExportFilenamePart(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'export';
}

function formatSingleLine(value: string): string {
  return value.replace(/\r?\n/g, ' ').trim();
}

function indentContinuationLines(content: string, indent = '  '): string {
  return content
    .split(/\r?\n/)
    .map((line, index) => (index === 0 ? line : `${indent}${line}`))
    .join('\n');
}

function formatAuthorLabel(
  authorName: string,
  options: { isOwner: boolean; isGuest: boolean; authorRoleTag: AnnotationRoleTag | null },
  locale: 'zh' | 'en',
): string {
  const tags: string[] = [];
  if (options.isOwner) {
    tags.push(locale === 'en' ? 'owner' : '所有者');
  } else if (options.isGuest) {
    tags.push(locale === 'en' ? 'guest' : '访客');
  }
  if (options.authorRoleTag) {
    tags.push(options.authorRoleTag);
  }
  return tags.length > 0 ? `${authorName} (${tags.join(', ')})` : authorName;
}

export async function exportProductAnnotationsMarkdown(
  ownerId: string,
  productKey: string,
  actor: AnnotationActor,
  filters: ExportProductAnnotationsFilters = {},
): Promise<{ markdown: string; filename: string; count: number }> {
  const locale: 'zh' | 'en' = filters.locale?.trim().toLowerCase() === 'en' ? 'en' : 'zh';
  const normalized = normalizeManagementFilters({ ...filters, page: 1, pageSize: 100 });
  const product = await resolveProductAndSelectableVersions(ownerId, productKey);

  const selectedVersion = normalized.version
    ? product.versions.find((item) => item.version === normalized.version) ?? null
    : selectDefaultVersion(product.versions);

  if (!selectedVersion) {
    throw new AnnotationServiceError('Version not found', 404);
  }

  const isReadOnlyArchive = selectedVersion.status !== 'published';
  const allowComments = isReadOnlyArchive
    ? false
    : readLatestActiveShareAllowComments(selectedVersion.shares);
  const where = buildManagementWhereClause(selectedVersion.id, normalized);
  const orderBy = buildManagementOrderBy(normalized.sort);

  const annotations = await prisma.prototypeAnnotation.findMany({
    where,
    include: {
      author: { select: { image: true } },
      replies: {
        orderBy: { createdAt: 'asc' },
        include: { author: { select: { image: true } } },
      },
    },
    orderBy,
  });

  const items = annotations.map((annotation) =>
    serializeAnnotation(annotation, actor, product.ownerId, allowComments, isReadOnlyArchive),
  );

  const openCount = items.filter((item) => item.status === 'open').length;
  const resolvedCount = items.filter((item) => item.status === 'resolved').length;
  const ownerNoteCount = items.filter((item) => item.kind === 'owner_note').length;

  const exportedAt = new Date().toISOString();
  const activeFilters: string[] = [];
  if (normalized.status !== 'all') activeFilters.push(`status=${normalized.status}`);
  if (normalized.kind !== 'all') activeFilters.push(`kind=${normalized.kind}`);
  if (normalized.category !== 'all') activeFilters.push(`category=${normalized.category}`);
  if (normalized.pagePath) activeFilters.push(`pagePath=${normalized.pagePath}`);
  if (normalized.q) activeFilters.push(`q=${normalized.q}`);
  activeFilters.push(`sort=${normalized.sort}`);

  const lines: string[] = [];
  const versionStatusLabel =
    locale === 'en'
      ? isReadOnlyArchive
        ? `${selectedVersion.status} (read-only archive)`
        : selectedVersion.status
      : isReadOnlyArchive
        ? `${selectedVersion.status}（只读归档）`
        : selectedVersion.status;

  if (locale === 'en') {
    lines.push(`# ${product.name} (${product.key}) · ${selectedVersion.version} Annotations`);
    lines.push('');
    lines.push(`- Version status: ${versionStatusLabel}`);
    lines.push(`- Exported at: ${exportedAt}`);
    lines.push(`- Active filters: ${activeFilters.join(', ')}`);
    lines.push(
      `- Counts: total ${items.length}, open ${openCount}, resolved ${resolvedCount}, owner_note ${ownerNoteCount}`,
    );
  } else {
    lines.push(`# ${product.name} (${product.key}) · ${selectedVersion.version} 批注清单`);
    lines.push('');
    lines.push(`- 版本状态：${versionStatusLabel}`);
    lines.push(`- 导出时间：${exportedAt}`);
    lines.push(`- 筛选条件：${activeFilters.join(', ')}`);
    lines.push(
      `- 统计：共 ${items.length} 条，待处理 ${openCount} 条，已解决 ${resolvedCount} 条，作者备注 ${ownerNoteCount} 条`,
    );
  }

  lines.push('');

  if (items.length === 0) {
    lines.push(
      locale === 'en'
        ? 'No annotations matched the active filters.'
        : '暂无符合筛选条件的批注。',
    );
    lines.push('');
  } else {
    for (const item of items) {
      const checkbox = item.status === 'resolved' ? 'x' : ' ';
      const kindLabel =
        locale === 'en'
          ? item.kind === 'owner_note'
            ? 'owner_note'
            : 'comment'
          : item.kind === 'owner_note'
            ? '作者备注'
            : '批注';
      const statusLabel =
        locale === 'en'
          ? item.status
          : item.status === 'resolved'
            ? '已解决'
            : '待处理';
      const elementSummary = item.elementText
        ? `<${item.elementTag}> "${formatSingleLine(item.elementText)}"`
        : `<${item.elementTag}>`;
      const authorLabel = formatAuthorLabel(
        item.authorName,
        {
          isOwner: item.isOwner,
          isGuest: item.isGuest,
          authorRoleTag: item.authorRoleTag,
        },
        locale,
      );

      lines.push(`## [${checkbox}] #${item.number}`);
      lines.push('');

      const metaParts = [
        kindLabel,
        item.category,
        statusLabel,
        `\`${item.pagePath}\``,
        `${item.deviceMode} ${item.viewportWidth}x${item.viewportHeight}`,
        elementSummary,
        authorLabel,
        item.createdAt,
      ];
      lines.push(metaParts.join(' | '));

      if (item.status === 'resolved' && (item.resolvedByName || item.resolvedAt)) {
        const resolvedParts = [item.resolvedByName, item.resolvedAt].filter(Boolean).join(' · ');
        lines.push(
          locale === 'en' ? `Resolved by: ${resolvedParts}` : `解决信息：${resolvedParts}`,
        );
      }

      lines.push('');
      lines.push(item.content);
      lines.push('');

      if (item.replies.length > 0) {
        lines.push(
          locale === 'en'
            ? `### Replies (${item.replies.length})`
            : `### 回复 (${item.replies.length})`,
        );
        lines.push('');
        for (const reply of item.replies) {
          const replyAuthor = formatAuthorLabel(
            reply.authorName,
            {
              isOwner: reply.isOwner,
              isGuest: reply.isGuest,
              authorRoleTag: reply.authorRoleTag,
            },
            locale,
          );
          const replyHeader = `- **${replyAuthor}** (${reply.createdAt}): ${indentContinuationLines(reply.content)}`;
          lines.push(replyHeader);
        }
        lines.push('');
      }
    }
  }

  const filename = `${sanitizeExportFilenamePart(product.key)}-${sanitizeExportFilenamePart(selectedVersion.version)}-annotations.md`;
  return {
    markdown: lines.join('\n'),
    filename,
    count: items.length,
  };
}
