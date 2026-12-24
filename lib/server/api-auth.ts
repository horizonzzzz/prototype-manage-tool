import { auth } from '@/auth';
import { fail } from '@/lib/api';
import { isAdminRole } from '@/lib/domain/roles';

export async function getApiUser() {
  return (await auth())?.user ?? null;
}

export async function requireAdminApiUser() {
  const user = await getApiUser();
  if (!user?.id) {
    return { user: null, response: fail('Unauthorized', 401) };
  }

  if (!isAdminRole(user.role)) {
    return { user: null, response: fail('Forbidden', 403) };
  }

  return { user, response: null };
}
