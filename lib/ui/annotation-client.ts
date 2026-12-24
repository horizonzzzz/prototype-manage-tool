import { copyText } from '@/lib/ui/preview-link';

export const GUEST_PROFILE_STORAGE_KEY = 'pmt.annotation.guestProfile';

export type GuestProfile = {
  authorName: string;
  authorRoleTag?: 'pm' | 'dev' | 'design' | 'qa' | 'other';
};

const ROLE_TAGS = new Set(['pm', 'dev', 'design', 'qa', 'other']);

function defaultStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function readGuestProfile(storage?: Pick<Storage, 'getItem'> | null): GuestProfile | null {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return null;

  try {
    const raw = store.getItem(GUEST_PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;

    const record = parsed as Record<string, unknown>;
    const authorName = typeof record.authorName === 'string' ? record.authorName.trim() : '';
    if (!authorName) return null;

    const roleTag = typeof record.authorRoleTag === 'string' && ROLE_TAGS.has(record.authorRoleTag)
      ? (record.authorRoleTag as GuestProfile['authorRoleTag'])
      : undefined;

    return roleTag ? { authorName, authorRoleTag: roleTag } : { authorName };
  } catch {
    return null;
  }
}

export function writeGuestProfile(
  profile: GuestProfile,
  storage?: Pick<Storage, 'setItem'> | null,
): boolean {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return false;

  const authorName = profile.authorName.trim();
  if (!authorName) return false;

  const payload: GuestProfile = profile.authorRoleTag && ROLE_TAGS.has(profile.authorRoleTag)
    ? { authorName, authorRoleTag: profile.authorRoleTag }
    : { authorName };

  try {
    store.setItem(GUEST_PROFILE_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function parseApiErrorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === 'object' && 'message' in payload) {
    const message = (payload as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return fallback;
}

export function buildShareAnnotationDeepLink(
  origin: string,
  shareUrl: string,
  annotationId: string,
  locale?: string,
): string {
  const url = new URL(shareUrl, origin);

  if (locale) {
    const localePrefix = `/${locale}`;
    if (url.pathname === localePrefix || url.pathname.startsWith(`${localePrefix}/`)) {
      // Already localized; leave the path untouched.
    } else if (/^\/(zh|en)(\/|$)/.test(url.pathname)) {
      url.pathname = url.pathname.replace(/^\/(zh|en)(\/|$)/, `${localePrefix}$2`);
    } else {
      url.pathname = `${localePrefix}${url.pathname.startsWith('/') ? '' : '/'}${url.pathname}`;
    }
  }

  url.searchParams.set('annotationId', annotationId);
  return url.toString();
}

export async function copyAnnotationLink(
  origin: string,
  shareUrl: string,
  annotationId: string,
  locale?: string,
): Promise<boolean> {
  return copyText(buildShareAnnotationDeepLink(origin, shareUrl, annotationId, locale));
}
