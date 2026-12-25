export const runtime = 'nodejs';

import fs from 'node:fs/promises';
import path from 'node:path';

import mime from 'mime-types';
import { NextResponse } from 'next/server';

import { createFileWebStream, resolveRealChildPath } from '@/lib/server/path-safety';
import { resolveActiveShareByToken } from '@/lib/server/share-service';

type Context = {
  params: Promise<{ token: string; slug: string[] }>;
};

export async function GET(_: Request, context: Context) {
  try {
    const { token, slug } = await context.params;

    if (!slug?.length) {
      return new NextResponse('Not found', { status: 404 });
    }

    const resolved = await resolveActiveShareByToken(token);
    if (!resolved?.version.storagePath) {
      return new NextResponse('Not found', { status: 404 });
    }

    const filePath = await resolveRealChildPath(resolved.version.storagePath, ...slug);
    const stat = await fs.lstat(filePath);

    if (!stat.isFile()) {
      return new NextResponse('Not found', { status: 404 });
    }

    const contentType = mime.lookup(path.basename(filePath)) || 'application/octet-stream';

    return new NextResponse(createFileWebStream(filePath), {
      headers: {
        'Content-Type': contentType.toString(),
        'Cache-Control': 'no-store',
        'Content-Length': String(stat.size),
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return new NextResponse('Not found', { status: 404 });
  }
}
