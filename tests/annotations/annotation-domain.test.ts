import { describe, expect, test } from 'vitest';

import {
  buildPrototypeAssetUrl,
  buildSharePageUrl,
  canCreateAnnotationKind,
  canManageShare,
  computeAnnotationPermissions,
  computeReplyPermissions,
  createAnnotationSchema,
  updateShareSettingsSchema,
  GUEST_TOKEN_COOKIE_NAME,
  type AnnotationActor,
} from '@/lib/domain/annotation';

const guestActor: AnnotationActor = {
  userId: null,
  isOwner: false,
  isAdmin: false,
  guestTokenHash: 'hash-guest-1',
};

const otherGuestActor: AnnotationActor = {
  userId: null,
  isOwner: false,
  isAdmin: false,
  guestTokenHash: 'hash-guest-2',
};

const ownerActor: AnnotationActor = {
  userId: 'owner-1',
  isOwner: true,
  isAdmin: false,
  guestTokenHash: null,
};

const adminActor: AnnotationActor = {
  userId: 'admin-1',
  isOwner: false,
  isAdmin: true,
  guestTokenHash: null,
};

const memberActor: AnnotationActor = {
  userId: 'user-2',
  isOwner: false,
  isAdmin: false,
  guestTokenHash: null,
};

function makeAnchor() {
  return {
    pagePath: '/index.html',
    cssSelector: 'main > button',
    xpath: '/html/body/main/button',
    tagName: 'button',
    rectInElement: { xRatio: 0.5, yRatio: 0.5 },
    viewport: { width: 1280, height: 720, device: 'desktop' as const },
    elementRect: { width: 96, height: 32 },
  };
}

describe('annotation domain rules', () => {
  test('builds locale-neutral share and asset urls and keeps the expected cookie name', () => {
    expect(buildSharePageUrl('abc123')).toBe('/s/abc123');
    expect(buildPrototypeAssetUrl('abc123')).toBe('/p/abc123/index.html');
    expect(GUEST_TOKEN_COOKIE_NAME).toBe('pmt_guest_token');
  });

  test('only owners and admins can manage the share or create owner notes', () => {
    expect(canManageShare(ownerActor)).toBe(true);
    expect(canManageShare(adminActor)).toBe(true);
    expect(canManageShare(guestActor)).toBe(false);
    expect(canManageShare(memberActor)).toBe(false);

    expect(canCreateAnnotationKind(guestActor, 'owner_note')).toBe(false);
    expect(canCreateAnnotationKind(memberActor, 'owner_note')).toBe(false);
    expect(canCreateAnnotationKind(ownerActor, 'owner_note')).toBe(true);
    expect(canCreateAnnotationKind(adminActor, 'owner_note')).toBe(true);
    expect(canCreateAnnotationKind(guestActor, 'comment')).toBe(true);
  });

  test('denies every mutation on owner notes to guests and non-owner members', () => {
    const ownerNote = {
      kind: 'owner_note' as const,
      authorId: null,
      isGuest: true,
      guestTokenHash: 'hash-guest-1',
    };

    for (const actor of [guestActor, memberActor]) {
      expect(computeAnnotationPermissions(actor, ownerNote, true)).toEqual({
        canEdit: false,
        canDelete: false,
        canResolve: false,
        canToggleKind: false,
      });
    }

    expect(computeAnnotationPermissions(ownerActor, ownerNote, true)).toEqual({
      canEdit: true,
      canDelete: true,
      canResolve: true,
      canToggleKind: true,
    });
  });

  test('allows the original guest comment author to edit and delete only through the matching token hash', () => {
    const guestComment = {
      kind: 'comment' as const,
      authorId: null,
      isGuest: true,
      guestTokenHash: 'hash-guest-1',
    };

    expect(computeAnnotationPermissions(guestActor, guestComment, true)).toEqual({
      canEdit: true,
      canDelete: true,
      canResolve: true,
      canToggleKind: false,
    });
    expect(computeAnnotationPermissions(otherGuestActor, guestComment, true)).toEqual({
      canEdit: false,
      canDelete: false,
      canResolve: true,
      canToggleKind: false,
    });
    expect(computeAnnotationPermissions(guestActor, guestComment, false)).toEqual({
      canEdit: true,
      canDelete: true,
      canResolve: false,
      canToggleKind: false,
    });
  });

  test('does not treat a missing author identity as a match for an authenticated actor', () => {
    const malformedGuestComment = {
      kind: 'comment' as const,
      authorId: null,
      isGuest: true,
      guestTokenHash: null,
    };

    expect(computeAnnotationPermissions(memberActor, malformedGuestComment, true).canEdit).toBe(false);
    expect(computeReplyPermissions(memberActor, malformedGuestComment).canEdit).toBe(false);
  });

  test('moderators moderate comments and replies while replies stay editable only by their author', () => {
    const memberComment = {
      kind: 'comment' as const,
      authorId: 'user-2',
      isGuest: false,
      guestTokenHash: null,
    };

    expect(computeAnnotationPermissions(memberActor, memberComment, true)).toEqual({
      canEdit: true,
      canDelete: true,
      canResolve: true,
      canToggleKind: false,
    });
    expect(computeAnnotationPermissions(ownerActor, memberComment, true)).toEqual({
      canEdit: false,
      canDelete: true,
      canResolve: true,
      canToggleKind: true,
    });
    expect(computeReplyPermissions(ownerActor, memberComment)).toEqual({
      canEdit: false,
      canDelete: true,
    });
    expect(computeReplyPermissions(memberActor, memberComment)).toEqual({
      canEdit: true,
      canDelete: true,
    });
  });

  test('validates anchor ratios and share expiration input', () => {
    expect(
      createAnnotationSchema.safeParse({
        content: 'hello',
        anchor: makeAnchor(),
      }).success,
    ).toBe(true);

    expect(
      createAnnotationSchema.safeParse({
        content: 'hello',
        anchor: { ...makeAnchor(), rectInElement: { xRatio: 1.2, yRatio: 0 } },
      }).success,
    ).toBe(false);

    expect(updateShareSettingsSchema.safeParse({ allowComments: false, expiresAt: null }).success).toBe(true);
    expect(updateShareSettingsSchema.safeParse({ expiresAt: 'not-a-date' }).success).toBe(false);
  });
});
