import { ok } from '@/lib/api';
import { requireAdminApiUser } from '@/lib/server/api-auth';
import { listUsersWithStats } from '@/lib/server/admin-service';

function parsePositiveInt(raw: string | null, fallback: number) {
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export async function GET(request: Request) {
  const { response } = await requireAdminApiUser();
  if (response) {
    return response;
  }

  const { searchParams } = new URL(request.url);
  const result = await listUsersWithStats({
    search: searchParams.get('search') ?? undefined,
    page: parsePositiveInt(searchParams.get('page'), 1),
    pageSize: parsePositiveInt(searchParams.get('pageSize'), 20),
  });

  return ok(result);
}
