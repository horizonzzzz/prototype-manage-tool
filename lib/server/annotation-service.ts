import crypto from 'node:crypto';

import type { NextResponse } from 'next/server';

import type {
  Prisma,
  PrototypeAnnotation,
  PrototypeAnnotationReply,
} from '@/generated/prisma/client';
import {
  ANNOTATION_KINDS,
  ANNOTATION_STATUSES,
  GUEST_TOKEN_COOKIE_NAME,
  canCreateAnnotationKind,
  computeAnnotationPermissions,
  computeReplyPermissions,
  createAnnotationReplySchema,
  createAnnotationSchema,
  updateAnnotationReplySchema,
  updateAnnotationSchema,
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
  resolveActiveShareByToken,
  type ActiveShareRecord,
  type ShareViewerUser,
} from '@/lib/server/share-service';
import type {
  AnnotationItem,
  AnnotationReplyItem,
  ShareAnnotationsResponse,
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
): AnnotationReplyItem {
  const permissions = computeReplyPermissions(actor, {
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
): AnnotationItem {
  const permissions = computeAnnotationPermissions(actor, annotation, allowComments);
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
    replies: replies.map((reply) => serializeReply(reply, actor, ownerId)),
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
