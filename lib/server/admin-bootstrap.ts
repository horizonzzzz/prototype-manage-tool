import { appConfig } from '@/lib/config';
import { prisma } from '@/lib/prisma';
import { hashPassword, verifyPassword } from '@/lib/server/password';

export type EnvAdminConfig = {
  adminEmail?: string;
  adminPasswordHash?: string;
  adminPassword?: string;
};

export type ResolveEnvAdminPasswordHashResult = {
  hash: string | null;
  reason?: 'missing_admin_password' | 'invalid_password_hash';
};

export type BootstrapEnvAdminResult =
  | { status: 'skipped'; reason: 'no_admin_email' | 'missing_admin_password' }
  | { status: 'created' | 'updated' | 'unchanged'; userId: string };

function normalizeEmail(email: string | null | undefined) {
  return email?.trim().toLowerCase() ?? '';
}

export function isEnvManagedAdminEmail(email: string | null | undefined): boolean {
  const adminEmail = appConfig.adminEmail;
  if (!adminEmail) {
    return false;
  }

  return normalizeEmail(email) === adminEmail;
}

export function isValidPasswordHashFormat(value: string): boolean {
  return /^[a-f0-9]+:[a-f0-9]{128}$/i.test(value);
}

export function resolveEnvAdminPasswordHash(overrides: EnvAdminConfig = {}): ResolveEnvAdminPasswordHashResult {
  const passwordHash = overrides.adminPasswordHash ?? appConfig.adminPasswordHash;
  const adminPassword = overrides.adminPassword ?? appConfig.adminPassword;

  if (passwordHash) {
    if (!isValidPasswordHashFormat(passwordHash)) {
      throw new Error('ADMIN_PASSWORD_HASH format is invalid; expected salt:hash hex string');
    }

    return { hash: passwordHash };
  }

  if (adminPassword) {
    return { hash: hashPassword(adminPassword) };
  }

  return { hash: null, reason: 'missing_admin_password' };
}

export async function bootstrapEnvAdmin(overrides: EnvAdminConfig = {}): Promise<BootstrapEnvAdminResult> {
  const adminEmail = normalizeEmail(overrides.adminEmail ?? appConfig.adminEmail);
  if (!adminEmail) {
    return { status: 'skipped', reason: 'no_admin_email' };
  }

  const configuredHash = overrides.adminPasswordHash ?? appConfig.adminPasswordHash;
  const configuredPassword = overrides.adminPassword ?? appConfig.adminPassword;
  const passwordSource: 'hash' | 'password' | null = configuredHash
    ? 'hash'
    : configuredPassword
      ? 'password'
      : null;

  const resolved = resolveEnvAdminPasswordHash(overrides);
  if (!resolved.hash) {
    console.warn('[admin-bootstrap] ADMIN_EMAIL is configured but no admin password is set; skipping bootstrap.');
    return { status: 'skipped', reason: 'missing_admin_password' };
  }

  const passwordHash = resolved.hash;
  const existingUser = await prisma.user.findUnique({
    where: { email: adminEmail },
    select: { id: true, role: true, passwordHash: true },
  });

  if (!existingUser) {
    const createdUser = await prisma.user.create({
      data: {
        email: adminEmail,
        name: adminEmail.split('@')[0] || 'admin',
        role: 'admin',
        passwordHash,
      },
      select: { id: true },
    });

    return { status: 'created', userId: createdUser.id };
  }

  const passwordMatches =
    passwordSource === 'hash'
      ? existingUser.passwordHash === passwordHash
      : verifyPassword(configuredPassword, existingUser.passwordHash);

  if (existingUser.role !== 'admin' || !passwordMatches) {
    await prisma.user.update({
      where: { id: existingUser.id },
      data: {
        role: 'admin',
        passwordHash,
      },
    });

    return { status: 'updated', userId: existingUser.id };
  }

  return { status: 'unchanged', userId: existingUser.id };
}
