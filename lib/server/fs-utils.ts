import fs from 'node:fs/promises';
import type { ReadStream } from 'node:fs';
import path from 'node:path';

import fse from 'fs-extra';
import yauzl from 'yauzl';

import { appConfig } from '@/lib/config';
import { ensureChildPath, ensureUserVersionPathInsideRoot } from '@/lib/domain/path-safety';

export async function ensureAppDirectories() {
  await Promise.all([
    fse.ensureDir(appConfig.dataDir),
    fse.ensureDir(appConfig.prototypesDir),
    fse.ensureDir(appConfig.userAvatarsDir),
    fse.ensureDir(appConfig.sourceSnapshotsDir),
    fse.ensureDir(appConfig.uploadsTempDir),
    fse.ensureDir(appConfig.buildJobsDir),
    fse.ensureDir(appConfig.sqliteDir),
  ]);
}

const RETRYABLE_EOCD_ERROR = /End of central directory record signature not found|Either not a zip file|file is truncated/i;
const IGNORED_ARCHIVE_DIRECTORIES = new Set(['node_modules', '.git', '__MACOSX']);
const IGNORED_ARCHIVE_FILES = new Set(['.DS_Store', 'Thumbs.db']);

function shouldIgnoreArchiveEntry(normalizedPath: string) {
  const isDirectory = normalizedPath.endsWith('/');
  const segments = normalizedPath.split('/').filter((segment) => segment.length > 0 && segment !== '.');

  if (segments.some((segment) => IGNORED_ARCHIVE_DIRECTORIES.has(segment))) {
    return true;
  }

  if (!isDirectory && segments.length > 0 && IGNORED_ARCHIVE_FILES.has(segments[segments.length - 1])) {
    return true;
  }

  return false;
}

function shouldFallbackToBufferOpen(error: unknown) {
  return error instanceof Error && RETRYABLE_EOCD_ERROR.test(error.message);
}

async function openZipFromBuffer(filePath: string) {
  const buffer = await fs.readFile(filePath);

  return await new Promise<yauzl.ZipFile>((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error: Error | null, zipFile: yauzl.ZipFile | undefined) => {
      if (error || !zipFile) {
        reject(error ?? new Error('Failed to open zip buffer'));
        return;
      }

      resolve(zipFile);
    });
  });
}

async function openZip(filePath: string) {
  return await new Promise<yauzl.ZipFile>((resolve, reject) => {
    yauzl.open(filePath, { lazyEntries: true }, (error: Error | null, zipFile: yauzl.ZipFile | undefined) => {
      if (error || !zipFile) {
        if (shouldFallbackToBufferOpen(error)) {
          void openZipFromBuffer(filePath).then(resolve).catch(() => {
            reject(error ?? new Error('Failed to open zip file'));
          });
          return;
        }

        reject(error ?? new Error('Failed to open zip file'));
        return;
      }

      resolve(zipFile);
    });
  });
}

export async function probeZipArchive(zipPath: string) {
  const zipFile = await openZip(zipPath);

  try {
    return {
      entryCount: (zipFile as yauzl.ZipFile & { entryCount: number }).entryCount,
    };
  } finally {
    zipFile.close();
  }
}

async function extractEntry(zipFile: yauzl.ZipFile, entry: yauzl.Entry, tempDir: string) {
  const normalizedPath = entry.fileName.replace(/\\/g, '/');
  // 先做路径越界校验，避免恶意路径通过忽略规则绕过检查。
  const destinationPath = ensureChildPath(tempDir, normalizedPath);

  if (shouldIgnoreArchiveEntry(normalizedPath)) {
    return;
  }

  if (/\/$/.test(normalizedPath)) {
    await fse.ensureDir(destinationPath);
    return;
  }

  await fse.ensureDir(path.dirname(destinationPath));

  await new Promise<void>((resolve, reject) => {
    zipFile.openReadStream(entry, async (error: Error | null, stream: ReadStream | undefined) => {
      if (error || !stream) {
        reject(error ?? new Error('Failed to read zip entry'));
        return;
      }

      const { createWriteStream } = await import('node:fs');
      const writeStream = createWriteStream(destinationPath);
      stream.on('error', reject);
      writeStream.on('error', reject);
      writeStream.on('close', () => resolve());
      stream.pipe(writeStream);
    });
  });
}

export async function extractZipToTemp(zipPath: string, tempDir: string) {
  const zipFile = await openZip(zipPath);
  await fse.ensureDir(tempDir);

  return await new Promise<void>((resolve, reject) => {
    zipFile.readEntry();

    zipFile.on('entry', async (entry: yauzl.Entry) => {
      try {
        await extractEntry(zipFile, entry, tempDir);
        zipFile.readEntry();
      } catch (error) {
        zipFile.close();
        reject(error);
      }
    });

    zipFile.on('end', () => resolve());
    zipFile.on('error', reject);
  });
}

export async function findIndexRoot(startDir: string): Promise<string | null> {
  return findFileRoot(startDir, 'index.html');
}

type StaticSiteRoot = {
  rootDir: string;
  entryPath: string;
};

export async function findStaticSiteRoot(startDir: string): Promise<StaticSiteRoot | null> {
  const entries = await fs.readdir(startDir, { withFileTypes: true });
  const htmlFiles = entries.filter(
    (entry) => entry.isFile() && path.extname(entry.name).toLowerCase() === '.html',
  );
  const indexFile = htmlFiles.find((entry) => entry.name.toLowerCase() === 'index.html');

  if (indexFile) {
    return {
      rootDir: startDir,
      entryPath: path.join(startDir, indexFile.name),
    };
  }

  if (htmlFiles.length > 1) {
    throw new Error('静态源码包中存在多个 HTML 文件，无法自动确定入口；请保留 index.html 或仅保留一个 HTML 文件');
  }

  const candidates: StaticSiteRoot[] = htmlFiles.length === 1
    ? [{ rootDir: startDir, entryPath: path.join(startDir, htmlFiles[0].name) }]
    : [];

  for (const entry of entries) {
    if (!entry.isDirectory() || IGNORED_ARCHIVE_DIRECTORIES.has(entry.name)) {
      continue;
    }

    const found = await findStaticSiteRoot(path.join(startDir, entry.name));
    if (found) {
      candidates.push(found);
    }
  }

  if (candidates.length > 1) {
    throw new Error('静态源码包中存在多个 HTML 入口，无法自动确定入口；请保留一个入口文件');
  }

  return candidates[0] ?? null;
}

export async function findFileRoot(startDir: string, fileName: string): Promise<string | null> {
  const entries = await fs.readdir(startDir, { withFileTypes: true });

  if (entries.some((entry) => entry.isFile() && entry.name === fileName)) {
    return startDir;
  }

  for (const entry of entries) {
    if (entry.isDirectory() && !IGNORED_ARCHIVE_DIRECTORIES.has(entry.name)) {
      const found = await findFileRoot(path.join(startDir, entry.name), fileName);
      if (found) {
        return found;
      }
    }
  }

  return null;
}

export async function publishExtractedDir(userId: string, productKey: string, version: string, sourceDir: string) {
  const destinationDir = ensureUserVersionPathInsideRoot(appConfig.prototypesDir, userId, productKey, version);
  await fse.remove(destinationDir);
  await fse.ensureDir(path.dirname(destinationDir));
  await fse.copy(sourceDir, destinationDir, { overwrite: true });
  return destinationDir;
}
