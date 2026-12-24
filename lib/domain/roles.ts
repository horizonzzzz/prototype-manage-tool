export type UserRole = 'user' | 'admin';

export function normalizeUserRole(role: string | null | undefined): UserRole {
  return role === 'admin' ? 'admin' : 'user';
}

export function isAdminRole(role: string | null | undefined): boolean {
  return role === 'admin';
}
