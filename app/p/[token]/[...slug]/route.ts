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

const SAFE_TOKEN_PATTERN = /^[A-Za-z0-9_-]+$/;

function notFound() {
  return new NextResponse('Not found', { status: 404 });
}

function isEnoent(error: unknown) {
  return (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}

function hasDisallowedSegments(slug: string[]) {
  return slug.some((segment) => !segment || segment === '..' || segment.includes('\\'));
}

async function hasSymlinkComponent(rootDir: string, segments: string[]) {
  let current = rootDir;
  for (const segment of segments) {
    current = path.join(current, segment);
    try {
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink()) return true;
    } catch (error) {
      if (isEnoent(error)) return false;
      throw error;
    }
  }
  return false;
}

/**
 * 只在内存响应中注入 `<base>`，磁盘上的已发布静态 HTML 产物必须保持原样。
 */
function injectBaseTag(html: string, token: string) {
  if (/<base(?:\s|>)/i.test(html)) return html;
  const baseTag = `<base href="/p/${encodeURIComponent(token)}/">`;
  const anchorMatch = html.match(/<head\b[^>]*>/i) ?? html.match(/<html\b[^>]*>/i);
  if (!anchorMatch || anchorMatch.index === undefined) {
    return baseTag + html;
  }
  const insertAt = anchorMatch.index + anchorMatch[0].length;
  return html.slice(0, insertAt) + baseTag + html.slice(insertAt);
}

async function tryServeSpaFallback(
  request: Request,
  token: string,
  storagePath: string,
  slug: string[],
) {
  if (!SAFE_TOKEN_PATTERN.test(token)) return null;
  if (!(request.headers.get('accept') ?? '').includes('text/html')) return null;
  if (hasDisallowedSegments(slug)) return null;

  // 带扩展名的缺失资源（.js/.css/.png/.map 等）必须继续返回 404，不能被回退成 HTML。
  const lastSegment = slug[slug.length - 1] ?? '';
  if (lastSegment.includes('.')) return null;

  try {
    if (await hasSymlinkComponent(storagePath, slug)) return null;
    const indexPath = await resolveRealChildPath(storagePath, 'index.html');
    const indexStat = await fs.lstat(indexPath);
    if (!indexStat.isFile()) return null;
    const html = await fs.readFile(indexPath, 'utf8');
    return new NextResponse(injectBaseTag(html, token), {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return null;
  }
}

export async function GET(request: Request, context: Context) {
  try {
    const { token, slug } = await context.params;

    if (!slug?.length) {
      return notFound();
    }

    const resolved = await resolveActiveShareByToken(token);
    if (!resolved?.version.storagePath) {
      return notFound();
    }

    const storagePath = resolved.version.storagePath;

    try {
      const filePath = await resolveRealChildPath(storagePath, ...slug);
      const stat = await fs.lstat(filePath);

      if (!stat.isFile()) {
        return notFound();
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
    } catch (error) {
      // 仅 ENOENT 允许进入受控 SPA fallback；符号链接与路径穿越错误保持 404。
      if (!isEnoent(error)) {
        return notFound();
      }
    }

    const fallback = await tryServeSpaFallback(request, token, storagePath, slug);
    return fallback ?? notFound();
  } catch {
    return notFound();
  }
}
