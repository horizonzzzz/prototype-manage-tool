import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { appConfig } from '@/lib/config';
import {
  collectSemanticFileMetadata,
  detectFrameworkHints,
  detectRoutingMode,
  INDEXABLE_CODE_EXTENSIONS,
} from '@/lib/server/code-analysis';
import { prisma } from '@/lib/prisma';
import { collectSemanticDefinitions } from '@/lib/server/source-index-semantic-definitions';
import { createSemanticProject } from '@/lib/server/source-index-semantic-project';
import { collectSemanticUsages } from '@/lib/server/source-index-semantic-usages';
import {
  dedupeStrings,
  SOURCE_INDEX_ARTIFACT_KEY,
  type SourceIndexArtifact,
  type SourceIndexFileEntry,
} from '@/lib/server/source-index-types';

const MAX_INDEX_TEXT_FILE_BYTES = 512 * 1024;
const DEFAULT_MAX_INDEX_FILES = 5000;
const DEFAULT_MAX_INDEX_TOTAL_BYTES = 50 * 1024 * 1024;
const DEFAULT_MAX_ARTIFACT_BYTES = 20 * 1024 * 1024;
const DEFAULT_INDEX_TIMEOUT_MS = 120_000;
const DEFAULT_INDEX_MAX_MEMORY_MB = 512;

export const MAX_INDEX_ATTEMPTS = 3;
const INDEX_RETRY_BACKOFF_MS = [60_000, 5 * 60_000];

export type SourceIndexLimits = {
  maxFiles?: number;
  maxTotalBytes?: number;
};

export class SourceIndexArtifactTooLargeError extends Error {
  constructor() {
    super('Source index artifact exceeds size limit');
    this.name = 'SourceIndexArtifactTooLargeError';
  }
}

type SourceIndexRuntimeConfig = {
  sourceIndexMaxFiles?: number;
  sourceIndexMaxTotalBytes?: number;
  sourceIndexTimeoutMs?: number;
  sourceIndexMaxMemoryMb?: number;
};

function getRuntimeConfig() {
  return appConfig as typeof appConfig & SourceIndexRuntimeConfig;
}

export function getSourceIndexLimits(limits: SourceIndexLimits = {}) {
  const config = getRuntimeConfig();
  return {
    maxFiles: limits.maxFiles ?? config.sourceIndexMaxFiles ?? DEFAULT_MAX_INDEX_FILES,
    maxTotalBytes: limits.maxTotalBytes ?? config.sourceIndexMaxTotalBytes ?? DEFAULT_MAX_INDEX_TOTAL_BYTES,
  };
}

function toPosixRelativePath(rootPath: string, targetPath: string) {
  const relative = path.relative(rootPath, targetPath);
  if (!relative) {
    return '.';
  }

  return relative.split(path.sep).join('/');
}

async function buildSourceIndexArtifact(
  rootPath: string,
  snapshotVersionId: number,
  limits: SourceIndexLimits = {},
): Promise<SourceIndexArtifact> {
  const { maxFiles, maxTotalBytes } = getSourceIndexLimits(limits);
  const files: SourceIndexFileEntry[] = [];
  const warnings: string[] = [];
  const languageCounts = new Map<string, number>();
  let packageJsonContent: string | null = null;
  let totalBytes = 0;
  let scannedFiles = 0;
  const semanticProject = await createSemanticProject(rootPath);
  warnings.push(...semanticProject.warnings);
  const fileMetadataByPath = collectSemanticFileMetadata(semanticProject.sourceFileEntries);
  const semanticCodePaths = new Set(semanticProject.sourceFileEntries.map((entry) => entry.relativePath));

  async function walk(currentPath: string): Promise<void> {
    const entries = await fs.readdir(currentPath, { withFileTypes: true });
    for (const entry of entries) {
      // 软链接可能指向快照目录之外或形成环，索引时一律跳过。
      if (entry.isSymbolicLink()) {
        continue;
      }

      const absolutePath = path.join(currentPath, entry.name);
      const relativePath = toPosixRelativePath(rootPath, absolutePath);

      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.next' || entry.name === 'dist' || entry.name === 'build' || entry.name === 'coverage') {
          continue;
        }

        await walk(absolutePath);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      scannedFiles += 1;
      if (scannedFiles > maxFiles) {
        throw new Error('Source snapshot exceeds index file limit');
      }

      const stats = await fs.stat(absolutePath);
      totalBytes += stats.size;
      if (totalBytes > maxTotalBytes) {
        throw new Error('Source snapshot exceeds index size limit');
      }

      const extension = path.extname(relativePath).toLowerCase();
      languageCounts.set(extension || '<none>', (languageCounts.get(extension || '<none>') ?? 0) + 1);

      if (relativePath === 'package.json' && stats.size <= MAX_INDEX_TEXT_FILE_BYTES) {
        packageJsonContent = await fs.readFile(absolutePath, 'utf8');
      }

      if (semanticCodePaths.has(relativePath) && INDEXABLE_CODE_EXTENSIONS.has(extension)) {
        continue;
      }

      files.push({
        path: relativePath,
        size: stats.size,
        ext: extension,
        imports: [],
        localDependencies: [],
      });
    }
  }

  await walk(rootPath);

  for (const entry of semanticProject.sourceFileEntries) {
    const filePath = path.join(rootPath, entry.relativePath);
    const stats = await fs.stat(filePath);
    const extension = path.extname(entry.relativePath).toLowerCase();
    const fileMetadata = fileMetadataByPath.get(entry.relativePath);

    files.push({
      path: entry.relativePath,
      size: stats.size,
      ext: extension,
      imports: fileMetadata?.imports ?? [],
      localDependencies: fileMetadata?.localDependencies ?? [],
    });
  }

  const frameworkDetection = detectFrameworkHints(packageJsonContent);
  warnings.push(...frameworkDetection.warnings);
  const definitions = collectSemanticDefinitions(semanticProject);
  const usages = collectSemanticUsages(semanticProject, definitions);
  const routingMode = detectRoutingMode(files);
  if (routingMode === 'unknown') {
    warnings.push('Routing mode is unknown');
  }

  return {
    format: SOURCE_INDEX_ARTIFACT_KEY,
    snapshotVersionId,
    generatedAt: new Date().toISOString(),
    summary: {
      fileCount: files.length,
      totalBytes,
      frameworkHints: frameworkDetection.hints,
      routingMode,
      warnings: dedupeStrings(warnings),
      languages: Object.fromEntries([...languageCounts.entries()].sort(([left], [right]) => left.localeCompare(right))),
    },
    files: files.sort((left, right) => left.path.localeCompare(right.path)),
    definitions,
    usages,
  };
}

export async function persistSourceIndexArtifact(snapshotId: number, artifact: SourceIndexArtifact) {
  const generatedAt = new Date(artifact.generatedAt);
  const contentJson = JSON.stringify(artifact);

  if (Buffer.byteLength(contentJson, 'utf8') > DEFAULT_MAX_ARTIFACT_BYTES) {
    // 产物超过体积上限属于确定失败，重置次数避免退避重试反复占用 worker。
    await prisma.sourceSnapshot.update({
      where: { id: snapshotId },
      data: {
        indexAttempts: 0,
        indexNextRetryAt: null,
      },
    });
    throw new SourceIndexArtifactTooLargeError();
  }

  await prisma.$transaction(async (transaction) => {
    await transaction.sourceIndexArtifact.deleteMany({
      where: {
        snapshotId,
        artifactKey: SOURCE_INDEX_ARTIFACT_KEY,
      },
    });

    await transaction.sourceIndexArtifact.create({
      data: {
        snapshotId,
        artifactKey: SOURCE_INDEX_ARTIFACT_KEY,
        contentJson,
        status: 'ready',
        generatedAt,
        errorMessage: null,
      },
    });

    await transaction.sourceSnapshot.update({
      where: { id: snapshotId },
      data: {
        indexStatus: 'ready',
        indexGeneratedAt: generatedAt,
        indexErrorMessage: null,
        indexAttempts: 0,
        indexNextRetryAt: null,
      },
    });
  });
}

function buildWorkerEnv(params: {
  rootPath: string;
  versionId: number;
  outputPath: string;
  maxFiles: number;
  maxTotalBytes: number;
}) {
  // 只透传子进程运行所需的最小环境变量，避免把鉴权密钥和数据库地址带入 worker。
  const env: NodeJS.ProcessEnv = { NODE_ENV: process.env.NODE_ENV };
  const passthroughKeys = [
    'PATH',
    'HOME',
    'USERPROFILE',
    'TMPDIR',
    'TEMP',
    'TMP',
    'NODE_ENV',
    'SystemRoot',
    'SYSTEMROOT',
    'ComSpec',
    'PATHEXT',
  ];
  for (const key of passthroughKeys) {
    const value = process.env[key];
    if (value !== undefined) {
      env[key] = value;
    }
  }

  env.SOURCE_INDEX_ROOT_PATH = params.rootPath;
  env.SOURCE_INDEX_VERSION_ID = String(params.versionId);
  env.SOURCE_INDEX_OUTPUT_PATH = params.outputPath;
  env.SOURCE_INDEX_MAX_FILES = String(params.maxFiles);
  env.SOURCE_INDEX_MAX_TOTAL_BYTES = String(params.maxTotalBytes);
  return env;
}

export async function runSourceIndexInSubprocess(rootPath: string, versionId: number): Promise<SourceIndexArtifact> {
  const config = getRuntimeConfig();
  const { maxFiles, maxTotalBytes } = getSourceIndexLimits();
  const timeoutMs = config.sourceIndexTimeoutMs ?? DEFAULT_INDEX_TIMEOUT_MS;
  const maxMemoryMb = config.sourceIndexMaxMemoryMb ?? DEFAULT_INDEX_MAX_MEMORY_MB;
  const outputPath = path.join(os.tmpdir(), `source-index-${versionId}-${randomUUID()}.json`);
  const workerPath = path.resolve(process.cwd(), 'scripts', 'source-index-worker.ts');

  try {
    return await new Promise<SourceIndexArtifact>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [`--max-old-space-size=${maxMemoryMb}`, '--import', 'tsx', workerPath],
        {
          cwd: process.cwd(),
          env: buildWorkerEnv({ rootPath, versionId, outputPath, maxFiles, maxTotalBytes }),
          stdio: ['ignore', 'ignore', 'pipe'],
          windowsHide: true,
        },
      );

      let stderr = '';
      let settled = false;
      const finish = (callback: () => void) => {
        if (settled) {
          return;
        }

        settled = true;
        clearTimeout(timer);
        callback();
      };

      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        finish(() => reject(new Error(`Source index process timed out after ${timeoutMs}ms`)));
      }, timeoutMs);
      timer.unref?.();

      child.stderr?.on('data', (chunk) => {
        stderr = `${stderr}${chunk.toString()}`.slice(-4000);
      });
      child.on('error', (error) => {
        finish(() => reject(error));
      });
      child.on('close', (code) => {
        if (settled) {
          return;
        }

        if (code !== 0) {
          finish(() => reject(new Error(stderr.trim() || `Source index process exited with code ${code ?? 1}`)));
          return;
        }

        fs.readFile(outputPath, 'utf8')
          .then((content) => {
            const artifact = JSON.parse(content) as SourceIndexArtifact;
            finish(() => resolve(artifact));
          })
          .catch((error) => {
            finish(() => reject(error));
          });
      });
    });
  } finally {
    await fs.rm(outputPath, { force: true }).catch(() => {});
  }
}

function getIndexRetryAt(attempts: number) {
  if (attempts >= MAX_INDEX_ATTEMPTS) {
    return null;
  }

  const delay = INDEX_RETRY_BACKOFF_MS[attempts - 1] ?? INDEX_RETRY_BACKOFF_MS[INDEX_RETRY_BACKOFF_MS.length - 1];
  return new Date(Date.now() + delay);
}

export async function rebuildSourceSnapshotIndex(versionId: number) {
  const snapshot = await prisma.sourceSnapshot.findUnique({
    where: { versionId },
    select: {
      id: true,
      status: true,
      rootPath: true,
    },
  });

  if (!snapshot || snapshot.status !== 'ready') {
    throw new Error('Ready source snapshot not found');
  }

  let attemptNumber = 1;
  try {
    const indexingSnapshot = await prisma.sourceSnapshot.update({
      where: { id: snapshot.id },
      data: {
        indexStatus: 'indexing',
        indexGeneratedAt: null,
        indexErrorMessage: null,
        indexAttempts: { increment: 1 },
        indexNextRetryAt: null,
      },
    });
    attemptNumber = typeof indexingSnapshot?.indexAttempts === 'number' ? indexingSnapshot.indexAttempts : 1;

    const artifact = await runSourceIndexInSubprocess(snapshot.rootPath, versionId);
    await persistSourceIndexArtifact(snapshot.id, artifact);
  } catch (error) {
    const isTooLarge = error instanceof SourceIndexArtifactTooLargeError;
    await prisma.sourceSnapshot.updateMany({
      where: { versionId },
      data: {
        indexStatus: 'failed',
        indexGeneratedAt: null,
        indexErrorMessage: error instanceof Error ? error.message : 'Unknown source snapshot error',
        indexAttempts: isTooLarge ? 0 : attemptNumber,
        indexNextRetryAt: isTooLarge ? null : getIndexRetryAt(attemptNumber),
      },
    });
    throw error;
  }
}

export { buildSourceIndexArtifact };
