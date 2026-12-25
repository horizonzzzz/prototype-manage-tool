import { createReadStream, lstatSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';

import { ensureChildPath } from '@/lib/domain/path-safety';

function isPathStrictlyInsideRoot(rootDir: string, candidatePath: string) {
  const relative = path.relative(rootDir, candidatePath);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * 解析位于 rootDir 之内的真实路径，同时拒绝符号链接自身与经由符号链接父目录逃逸的路径。
 */
export async function resolveRealChildPath(rootDir: string, ...segments: string[]): Promise<string> {
  const candidatePath = ensureChildPath(rootDir, ...segments);
  const candidateStats = await fs.lstat(candidatePath);

  if (candidateStats.isSymbolicLink()) {
    throw new Error('Symbolic links are not allowed');
  }

  const [realRootPath, realCandidatePath] = await Promise.all([
    fs.realpath(rootDir),
    fs.realpath(candidatePath),
  ]);

  if (!isPathStrictlyInsideRoot(realRootPath, realCandidatePath)) {
    throw new Error('Resolved path escapes root directory');
  }

  return realCandidatePath;
}

export function createFileWebStream(filePath: string): ReadableStream<Uint8Array> {
  return Readable.toWeb(createReadStream(filePath)) as ReadableStream<Uint8Array>;
}

export async function assertNoSymlink(targetPath: string): Promise<void> {
  const stats = await fs.lstat(targetPath);
  if (stats.isSymbolicLink()) {
    throw new Error('Symbolic links are not allowed');
  }
}

export function isSymbolicLinkSync(targetPath: string): boolean {
  try {
    return lstatSync(targetPath).isSymbolicLink();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}
