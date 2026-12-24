import type { JWT } from 'next-auth/jwt';

import { normalizeUserRole } from '@/lib/domain/roles';

export type JwtUserRecord = {
  id: string;
  name: string | null;
  email: string;
  image: string | null;
  role: string;
};

/**
 * 解析 Auth.js 的 `trustHost` 开关。
 * `@auth/core` 直接使用 `!!env.AUTH_TRUST_HOST`，会把字符串 `"false"` 误判为 true，
 * 因此这里显式解析布尔值。
 */
export function resolveTrustHost(env: Record<string, string | undefined> = process.env): boolean {
  const raw = env.AUTH_TRUST_HOST?.trim().toLowerCase();
  if (raw === 'true' || raw === '1') {
    return true;
  }

  if (raw === 'false' || raw === '0') {
    return false;
  }

  if (env.AUTH_URL || env.VERCEL || env.CF_PAGES) {
    return true;
  }

  return env.NODE_ENV !== 'production';
}

/**
 * 用数据库中的最新用户记录校验并刷新 JWT。
 * 用户已被删除或 `sub` 缺失时返回 `null`，避免旧 Cookie 在数据库重建后继续放行。
 */
export async function syncJwtTokenWithUser(
  token: JWT,
  findUserById: (userId: string) => Promise<JwtUserRecord | null>,
): Promise<JWT | null> {
  if (!token.sub) {
    return null;
  }

  const dbUser = await findUserById(token.sub);
  if (!dbUser) {
    return null;
  }

  token.sub = dbUser.id;
  token.name = dbUser.name;
  token.email = dbUser.email;
  token.picture = dbUser.image;
  token.role = normalizeUserRole(dbUser.role);
  return token;
}
