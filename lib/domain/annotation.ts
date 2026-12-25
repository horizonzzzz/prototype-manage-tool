import { z } from 'zod';

export const ANNOTATION_KINDS = ['comment', 'owner_note'] as const;
export type AnnotationKind = (typeof ANNOTATION_KINDS)[number];

export const ANNOTATION_STATUSES = ['open', 'resolved'] as const;
export type AnnotationStatus = (typeof ANNOTATION_STATUSES)[number];

export const ANNOTATION_CATEGORIES = ['general', 'ui', 'interaction', 'copy', 'bug', 'question', 'prd', 'change'] as const;
export type AnnotationCategory = (typeof ANNOTATION_CATEGORIES)[number];

export const ANNOTATION_ROLE_TAGS = ['pm', 'dev', 'design', 'qa', 'other'] as const;
export type AnnotationRoleTag = (typeof ANNOTATION_ROLE_TAGS)[number];

export const ANNOTATION_DEVICE_MODES = ['desktop', 'tablet', 'mobile'] as const;
export type AnnotationDeviceMode = (typeof ANNOTATION_DEVICE_MODES)[number];

export const ANNOTATION_MANAGEMENT_SORTS = ['newest', 'updated', 'number_asc', 'most_replied'] as const;

export const BATCH_ANNOTATION_ACTIONS = ['resolve', 'reopen', 'delete'] as const;

export const GUEST_TOKEN_COOKIE_NAME = 'pmt_guest_token';

const annotationKindSchema = z.enum(ANNOTATION_KINDS);
const annotationStatusSchema = z.enum(ANNOTATION_STATUSES);
const annotationCategorySchema = z.enum(ANNOTATION_CATEGORIES);
const annotationRoleTagSchema = z.enum(ANNOTATION_ROLE_TAGS);
const annotationDeviceModeSchema = z.enum(ANNOTATION_DEVICE_MODES);

export const annotationAnchorSchema = z.object({
  pagePath: z.string().min(1).max(500),
  stableTestId: z.string().max(160).optional(),
  elementId: z.string().max(160).optional(),
  cssSelector: z.string().min(1).max(1000),
  xpath: z.string().min(1).max(1000),
  tagName: z.string().min(1).max(64),
  role: z.string().max(64).optional(),
  ariaLabel: z.string().max(200).optional(),
  textSnippet: z.string().max(120).optional(),
  ancestorHints: z.array(z.string().max(160)).max(5).optional(),
  rectInElement: z.object({
    xRatio: z.number().min(0).max(1),
    yRatio: z.number().min(0).max(1),
  }),
  viewport: z.object({
    width: z.number().nonnegative(),
    height: z.number().nonnegative(),
    device: annotationDeviceModeSchema,
  }),
  elementRect: z.object({
    width: z.number().nonnegative(),
    height: z.number().nonnegative(),
  }),
});
export type AnnotationAnchor = z.infer<typeof annotationAnchorSchema>;

export const createAnnotationSchema = z.object({
  kind: annotationKindSchema.default('comment'),
  category: annotationCategorySchema.default('general'),
  content: z.string().trim().min(1).max(5000),
  anchor: annotationAnchorSchema,
  authorName: z.string().trim().min(1).max(32).optional(),
  authorRoleTag: annotationRoleTagSchema.nullable().optional(),
});

export const updateAnnotationSchema = z.object({
  content: z.string().trim().min(1).max(5000).optional(),
  category: annotationCategorySchema.optional(),
  kind: annotationKindSchema.optional(),
  status: annotationStatusSchema.optional(),
  authorName: z.string().trim().min(1).max(32).optional(),
});

export const createAnnotationReplySchema = z.object({
  content: z.string().trim().min(1).max(5000),
  authorName: z.string().trim().min(1).max(32).optional(),
  authorRoleTag: annotationRoleTagSchema.nullable().optional(),
});

export const updateAnnotationReplySchema = z.object({
  content: z.string().trim().min(1).max(5000),
  authorName: z.string().trim().min(1).max(32).optional(),
});

export const workspaceUpdateAnnotationSchema = updateAnnotationSchema.omit({ authorName: true });

export const workspaceCreateReplySchema = z.object({
  content: z.string().trim().min(1).max(5000),
});

export const workspaceUpdateReplySchema = z.object({
  content: z.string().trim().min(1).max(5000),
});

export const batchAnnotationActionSchema = z.object({
  version: z.string().trim().min(1),
  action: z.enum(BATCH_ANNOTATION_ACTIONS),
  ids: z.array(z.string().trim().min(1)).min(1).max(100),
});

export const updateShareSettingsSchema = z.object({
  allowComments: z.boolean(),
});

export function buildSharePageUrl(token: string) {
  return `/s/${token}`;
}

export function buildPrototypeAssetUrl(token: string) {
  return `/p/${token}/index.html`;
}

export type AnnotationActor = {
  userId: string | null;
  isOwner: boolean;
  isAdmin: boolean;
  guestTokenHash: string | null;
};

type PermissionTarget = {
  authorId: string | null;
  isGuest: boolean;
  guestTokenHash: string | null;
};

function isActorAuthor(actor: AnnotationActor, target: PermissionTarget) {
  return Boolean(
    (actor.userId && target.authorId === actor.userId) ||
      (!target.authorId &&
        target.isGuest &&
        actor.guestTokenHash &&
        target.guestTokenHash === actor.guestTokenHash),
  );
}

export function canManageShare(actor: AnnotationActor) {
  return actor.isOwner || actor.isAdmin;
}

export function canCreateAnnotationKind(actor: AnnotationActor, kind: AnnotationKind) {
  return kind === 'owner_note' ? actor.isOwner || actor.isAdmin : true;
}

export function computeAnnotationPermissions(
  actor: AnnotationActor,
  item: PermissionTarget & { kind: AnnotationKind | string },
  allowComments: boolean,
) {
  const isModerator = actor.isOwner || actor.isAdmin;
  const isAuthor = isActorAuthor(actor, item);

  if (item.kind === 'owner_note') {
    return {
      canEdit: isModerator,
      canDelete: isModerator,
      canResolve: isModerator,
      canToggleKind: isModerator,
    };
  }

  return {
    canEdit: isAuthor,
    canDelete: isAuthor || isModerator,
    canResolve: isModerator || allowComments,
    canToggleKind: isModerator,
  };
}

export function computeReplyPermissions(actor: AnnotationActor, reply: PermissionTarget) {
  const isModerator = actor.isOwner || actor.isAdmin;
  const isAuthor = isActorAuthor(actor, reply);

  return {
    canEdit: isAuthor,
    canDelete: isAuthor || isModerator,
  };
}
