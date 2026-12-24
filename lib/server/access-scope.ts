import { fail } from '@/lib/api';
import { isAdminRole, type UserRole } from '@/lib/domain/roles';
import { prisma } from '@/lib/prisma';
import { getApiUser } from '@/lib/server/api-auth';

export type AccessScope = {
  actorId: string;
  targetUserId: string;
  isImpersonating: boolean;
};

export class AccessScopeError extends Error {
  readonly status: 401 | 403 | 404;
  readonly code: string;

  constructor(message: string, status: 401 | 403 | 404, code: string) {
    super(message);
    this.name = 'AccessScopeError';
    this.status = status;
    this.code = code;
  }
}

export function readRequestedUserId(request: Request, formData?: FormData): string | null {
  const fromUrl = new URL(request.url).searchParams.get('asUserId');
  const fromForm = formData?.get('asUserId');
  const raw = fromUrl ?? (typeof fromForm === 'string' ? fromForm : null);
  const trimmed = raw?.trim() ?? '';
  return trimmed || null;
}

export async function resolveScopedUserId(
  actor: { id: string; role?: UserRole | string | null },
  requestedUserId?: string | null,
): Promise<AccessScope> {
  const normalizedRequested = requestedUserId?.trim() || null;
  if (!normalizedRequested || normalizedRequested === actor.id) {
    return {
      actorId: actor.id,
      targetUserId: actor.id,
      isImpersonating: false,
    };
  }

  if (!isAdminRole(actor.role)) {
    throw new AccessScopeError('Forbidden', 403, 'forbidden');
  }

  const target = await prisma.user.findUnique({
    where: { id: normalizedRequested },
    select: { id: true },
  });

  if (!target) {
    throw new AccessScopeError('Target user not found', 404, 'user_not_found');
  }

  return {
    actorId: actor.id,
    targetUserId: normalizedRequested,
    isImpersonating: true,
  };
}

export async function resolveApiAccessScope(request: Request, formData?: FormData) {
  const user = await getApiUser();
  if (!user?.id) {
    return { scope: null, user: null, response: fail('Unauthorized', 401) };
  }

  try {
    const scope = await resolveScopedUserId(user, readRequestedUserId(request, formData));
    return { scope, user, response: null };
  } catch (error) {
    if (error instanceof AccessScopeError) {
      return { scope: null, user: null, response: fail(error.message, error.status) };
    }

    throw error;
  }
}
