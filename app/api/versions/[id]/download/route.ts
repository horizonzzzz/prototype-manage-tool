import fs from 'node:fs/promises';

import { fail } from '@/lib/api';
import { resolveApiAccessScope } from '@/lib/server/access-scope';
import { createFileWebStream } from '@/lib/server/path-safety';
import { getVersionSourceArchive } from '@/lib/server/upload-service';

type Context = {
  params: Promise<{ id: string }>;
};

function buildContentDisposition(fileName: string) {
  const asciiFallback = fileName
    .replace(/[\r\n]/g, '_')
    .replace(/["\\]/g, '_')
    .replace(/[^\x20-\x7E]/g, '_')
    .trim();
  const safeFileName = asciiFallback || 'download.zip';
  return `attachment; filename="${safeFileName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export async function GET(request: Request, context: Context) {
  try {
    const { scope, response } = await resolveApiAccessScope(request);
    if (response || !scope) {
      return response ?? fail('Unauthorized', 401);
    }

    const { id } = await context.params;
    const sourceArchive = await getVersionSourceArchive(scope.targetUserId, Number(id));

    if (!sourceArchive) {
      return fail('Original zip unavailable', 404);
    }

    const stat = await fs.stat(sourceArchive.filePath);
    if (!stat.isFile()) {
      return fail('Original zip unavailable', 404);
    }

    return new Response(createFileWebStream(sourceArchive.filePath), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': buildContentDisposition(sourceArchive.fileName),
        'Content-Length': String(stat.size),
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : '下载原始 zip 失败';
    const status = message === 'Version not found' || message === 'Original zip unavailable' ? 404 : 400;
    return fail(message, status);
  }
}
