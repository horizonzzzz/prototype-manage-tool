import { ok } from '@/lib/api';
import { listAdminAuditLogs } from '@/lib/server/admin-audit-log-service';
import { requireAdminApiUser } from '@/lib/server/api-auth';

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
  const result = await listAdminAuditLogs({
    page: parsePositiveInt(searchParams.get('page'), 1),
    pageSize: parsePositiveInt(searchParams.get('pageSize'), 20),
    targetUserId: searchParams.get('targetUserId')?.trim() || undefined,
    action: searchParams.get('action')?.trim() || undefined,
  });

  return ok(result);
}
