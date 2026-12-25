import { EventEmitter } from 'node:events';
import path from 'node:path';

import { beforeEach, describe, expect, test, vi } from 'vitest';

const {
  spawnMock,
  readFileMock,
  writeFileMock,
  copyFileMock,
  createWriteStreamMock,
  detectPackageManagerMock,
  normalizeBuildOutputPathsMock,
  validateBuildOutputMock,
  extractZipToTempMock,
  findFileRootMock,
  findStaticSiteRootMock,
  publishExtractedDirMock,
  createSourceSnapshotMock,
  scheduleSourceSnapshotIndexBuildMock,
  uploadRecordFindUniqueMock,
  uploadRecordUpdateMock,
  uploadRecordFindManyMock,
  productVersionFindUniqueMock,
  productVersionUpdateManyMock,
  productVersionUpdateMock,
  txProductVersionFindUniqueMock,
  txProductVersionUpdateManyMock,
  txProductVersionUpdateMock,
  txUploadRecordFindUniqueOrThrowMock,
  txUploadRecordUpdateMock,
  transactionMock,
  ensureDirMock,
  removeMock,
} = vi.hoisted(() => ({
  spawnMock: vi.fn(),
  readFileMock: vi.fn(),
  writeFileMock: vi.fn(),
  copyFileMock: vi.fn(),
  createWriteStreamMock: vi.fn(),
  detectPackageManagerMock: vi.fn(),
  normalizeBuildOutputPathsMock: vi.fn(),
  validateBuildOutputMock: vi.fn(),
  extractZipToTempMock: vi.fn(),
  findFileRootMock: vi.fn(),
  findStaticSiteRootMock: vi.fn(),
  publishExtractedDirMock: vi.fn(),
  createSourceSnapshotMock: vi.fn(),
  scheduleSourceSnapshotIndexBuildMock: vi.fn(),
  uploadRecordFindUniqueMock: vi.fn(),
  uploadRecordUpdateMock: vi.fn(),
  uploadRecordFindManyMock: vi.fn(),
  productVersionFindUniqueMock: vi.fn(),
  productVersionUpdateManyMock: vi.fn(),
  productVersionUpdateMock: vi.fn(),
  txProductVersionFindUniqueMock: vi.fn(),
  txProductVersionUpdateManyMock: vi.fn(),
  txProductVersionUpdateMock: vi.fn(),
  txUploadRecordFindUniqueOrThrowMock: vi.fn(),
  txUploadRecordUpdateMock: vi.fn(),
  transactionMock: vi.fn(),
  ensureDirMock: vi.fn(),
  removeMock: vi.fn(),
}));

vi.mock('node:child_process', () => ({
  spawn: spawnMock,
}));

vi.mock('node:fs/promises', () => ({
  default: {
    readFile: readFileMock,
    writeFile: writeFileMock,
    copyFile: copyFileMock,
  },
  readFile: readFileMock,
  writeFile: writeFileMock,
}));

vi.mock('node:fs', () => ({
  createWriteStream: createWriteStreamMock,
}));

vi.mock('fs-extra', () => ({
  default: {
    ensureDir: ensureDirMock,
    remove: removeMock,
  },
}));

vi.mock('@/lib/config', () => ({
  appConfig: {
    uploadMaxBytes: 200 * 1024 * 1024,
    buildJobsDir: 'C:/build-jobs',
    prototypesDir: 'C:/prototypes',
    buildJobInstallTimeoutMs: 30,
    buildJobBuildTimeoutMs: 30,
  },
}));

vi.mock('@/lib/server/fs-utils', () => ({
  ensureAppDirectories: vi.fn(),
  extractZipToTemp: extractZipToTempMock,
  findFileRoot: findFileRootMock,
  findStaticSiteRoot: findStaticSiteRootMock,
  publishExtractedDir: publishExtractedDirMock,
}));

vi.mock('@/lib/server/source-snapshot-service', () => ({
  createSourceSnapshot: createSourceSnapshotMock,
  scheduleSourceSnapshotIndexBuild: scheduleSourceSnapshotIndexBuildMock,
}));

vi.mock('@/lib/server/share-service', () => ({
  ensureActiveVersionShare: vi.fn(async () => ({ id: 1, token: 'share-token-1' })),
}));

vi.mock('@/lib/server/build-job-log-stream', () => ({
  createBuildJobLogStreamResponse: vi.fn(),
  publishBuildJobLogChunk: vi.fn(),
  publishBuildJobLogStatus: vi.fn(),
}));

vi.mock('@/lib/server/serializers', () => ({
  serializeUploadRecord: vi.fn((record: unknown) => record),
}));

vi.mock('@/lib/domain/build-job', async () => {
  const actual = await vi.importActual<typeof import('@/lib/domain/build-job')>('@/lib/domain/build-job');
  return {
    ...actual,
    detectPackageManager: detectPackageManagerMock,
    normalizeBuildOutputPaths: normalizeBuildOutputPathsMock,
    validateBuildOutput: validateBuildOutputMock,
  };
});

vi.mock('@/lib/prisma', () => ({
  prisma: {
    uploadRecord: {
      findUnique: uploadRecordFindUniqueMock,
      findMany: uploadRecordFindManyMock,
      update: uploadRecordUpdateMock,
    },
    productVersion: {
      findUnique: productVersionFindUniqueMock,
      updateMany: productVersionUpdateManyMock,
      update: productVersionUpdateMock,
      findFirst: vi.fn(),
    },
    $transaction: transactionMock,
  },
}));

import { buildInitialJobSteps, stringifyJobSteps } from '@/lib/domain/build-job';
import {
  buildSanitizedChildEnv,
  recoverInterruptedBuildJobs,
  scheduleBuildJob,
} from '@/lib/server/build-job-service';

async function waitUntil(assertion: () => void, timeoutMs = 2000) {
  const startedAt = Date.now();
  let lastError: unknown;

  while (Date.now() - startedAt < timeoutMs) {
    try {
      assertion();
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  throw lastError instanceof Error ? lastError : new Error('timed out waiting for async assertion');
}

describe('build-job-service hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete (globalThis as typeof globalThis & { __buildJobQueueState__?: unknown }).__buildJobQueueState__;
    delete (globalThis as typeof globalThis & { __buildJobActiveChildProcesses__?: unknown }).__buildJobActiveChildProcesses__;

    createWriteStreamMock.mockImplementation(() => ({
      write: vi.fn(),
      once: vi.fn(),
      end: (callback?: () => void) => callback?.(),
    }));
    readFileMock.mockImplementation(async (targetPath: string) => {
      if (String(targetPath).endsWith('package.json')) {
        return JSON.stringify({
          name: 'crm-web',
          scripts: { build: 'vite build' },
        });
      }

      throw new Error(`unexpected read: ${targetPath}`);
    });
    writeFileMock.mockResolvedValue(undefined);
    copyFileMock.mockResolvedValue(undefined);
    ensureDirMock.mockResolvedValue(undefined);
    removeMock.mockResolvedValue(undefined);
    extractZipToTempMock.mockResolvedValue(undefined);
    findFileRootMock.mockResolvedValue('C:/build-jobs/9/workspace/extract/project');
    findStaticSiteRootMock.mockResolvedValue(null);
    publishExtractedDirMock.mockResolvedValue('C:/prototypes/crm/v1.0.0');
    createSourceSnapshotMock.mockResolvedValue({
      rootPath: 'C:/source-snapshots/crm/v1.0.0',
      fileCount: 4,
      totalBytes: 1024,
    });
    scheduleSourceSnapshotIndexBuildMock.mockResolvedValue(undefined);
    detectPackageManagerMock.mockResolvedValue('pnpm');
    normalizeBuildOutputPathsMock.mockResolvedValue({ rewritten: false, rewrittenCount: 0, rewrittenFilesCount: 0 });
    validateBuildOutputMock.mockResolvedValue(undefined);

    uploadRecordFindManyMock.mockResolvedValue([]);
    uploadRecordUpdateMock.mockResolvedValue({});
    productVersionFindUniqueMock.mockResolvedValue({ id: 901, status: 'building' });
    productVersionUpdateManyMock.mockResolvedValue({ count: 0 });
    productVersionUpdateMock.mockResolvedValue({});

    uploadRecordFindUniqueMock.mockResolvedValue({
      id: 9,
      userId: 'user-1',
      productKey: 'crm',
      version: 'v1.0.0',
      versionId: 901,
      fileName: 'crm-v1.zip',
      stepsJson: stringifyJobSteps(buildInitialJobSteps()),
      currentStep: 'extract',
      workspacePath: null,
      createdAt: new Date('2026-04-09T00:00:00.000Z'),
    });

    txProductVersionFindUniqueMock.mockResolvedValue({ id: 901, productId: 99, status: 'building' });
    txProductVersionUpdateManyMock.mockResolvedValue({ count: 1 });
    txProductVersionUpdateMock.mockResolvedValue({});
    txUploadRecordFindUniqueOrThrowMock.mockResolvedValue({
      id: 9,
      userId: 'user-1',
      productKey: 'crm',
      version: 'v1.0.0',
      versionId: 901,
    });
    txUploadRecordUpdateMock.mockResolvedValue({});
    transactionMock.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({
        productVersion: {
          findUnique: txProductVersionFindUniqueMock,
          updateMany: txProductVersionUpdateManyMock,
          update: txProductVersionUpdateMock,
        },
        uploadRecord: {
          findUniqueOrThrow: txUploadRecordFindUniqueOrThrowMock,
          update: txUploadRecordUpdateMock,
        },
      }),
    );
  });

  test('filters sensitive variables from the child process environment', () => {
    const env = buildSanitizedChildEnv({
      PATH: '/usr/bin',
      HOME: '/home/user',
      NODE_ENV: 'test',
      CI: '',
      npm_config_registry: 'https://registry.example.com',
      NPM_CONFIG_LOGLEVEL: 'warn',
      COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
      SystemRoot: 'C:\\Windows',
      AUTH_SECRET: 'secret',
      NEXTAUTH_URL: 'http://localhost:3000',
      ADMIN_EMAIL: 'admin@example.com',
      ADMIN_PASSWORD: 'plain-password',
      ADMIN_PASSWORD_HASH: 'salt:hash',
      MCP_TOKEN_ENCRYPTION_KEY: 'key',
      DATABASE_URL: 'file:./data/app.db',
      BUILD_JOB_NPM_REGISTRY: 'https://private.example.com',
    });

    expect(env.PATH).toBe('/usr/bin');
    expect(env.HOME).toBe('/home/user');
    expect(env.NODE_ENV).toBe('test');
    expect(env.CI).toBe('1');
    expect(env.npm_config_registry).toBe('https://registry.example.com');
    expect(env.NPM_CONFIG_LOGLEVEL).toBe('warn');
    expect(env.COREPACK_ENABLE_DOWNLOAD_PROMPT).toBe('0');
    expect(env.SystemRoot).toBe('C:\\Windows');

    expect(env.AUTH_SECRET).toBeUndefined();
    expect(env.NEXTAUTH_URL).toBeUndefined();
    expect(env.ADMIN_EMAIL).toBeUndefined();
    expect(env.ADMIN_PASSWORD).toBeUndefined();
    expect(env.ADMIN_PASSWORD_HASH).toBeUndefined();
    expect(env.MCP_TOKEN_ENCRYPTION_KEY).toBeUndefined();
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.BUILD_JOB_NPM_REGISTRY).toBeUndefined();
  });

  test('terminates a timed-out install process and fails the job with a timeout error', async () => {
    const child = new EventEmitter() as EventEmitter & {
      stdout: EventEmitter;
      stderr: EventEmitter;
      kill: ReturnType<typeof vi.fn>;
    };
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = vi.fn(() => {
      queueMicrotask(() => child.emit('close', null));
    });
    spawnMock.mockImplementation(() => child);

    scheduleBuildJob(9);

    await waitUntil(() => {
      expect(txUploadRecordUpdateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 9 },
          data: expect.objectContaining({
            status: 'failed',
            errorMessage: expect.stringContaining('超时'),
          }),
        }),
      );
    });

    expect(child.kill).toHaveBeenCalledWith('SIGTERM');
    expect(spawnMock).toHaveBeenCalledTimes(1);
  });

  test('recovers interrupted build jobs and only fails versions still in building status', async () => {
    uploadRecordFindManyMock.mockResolvedValue([
      {
        id: 11,
        userId: 'user-1',
        productKey: 'crm',
        version: 'v1.0.0',
        versionId: 901,
        fileName: 'crm-v1.zip',
        stepsJson: stringifyJobSteps(buildInitialJobSteps()),
        currentStep: 'install',
        workspacePath: null,
      },
      {
        id: 12,
        userId: 'user-1',
        productKey: 'crm',
        version: 'v1.1.0',
        versionId: 902,
        fileName: 'crm-v1.1.zip',
        stepsJson: stringifyJobSteps(buildInitialJobSteps()),
        currentStep: 'extract',
        workspacePath: null,
      },
    ]);
    txProductVersionUpdateManyMock.mockResolvedValue({ count: 1 });

    const result = await recoverInterruptedBuildJobs();

    expect(result).toEqual({ recoveredJobs: 2, recoveredVersions: 1 });
    expect(txProductVersionUpdateManyMock).toHaveBeenCalledWith({
      where: { id: { in: [901, 902] }, status: 'building' },
      data: { status: 'failed', isDefault: false },
    });
    expect(txUploadRecordUpdateMock).toHaveBeenCalledTimes(2);
    expect(txUploadRecordUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 11 },
        data: expect.objectContaining({
          status: 'failed',
          errorMessage: '服务重启导致构建中断，请重新上传',
        }),
      }),
    );
    expect(removeMock).toHaveBeenCalledWith(path.join('C:/build-jobs', '11', 'workspace', 'extract'));
    expect(removeMock).toHaveBeenCalledWith(path.join('C:/build-jobs', '12', 'workspace', 'extract'));
  });

  test('does not overwrite a version that is no longer building when a stale job fails', async () => {
    extractZipToTempMock.mockRejectedValue(new Error('extract failed'));
    txProductVersionFindUniqueMock.mockResolvedValue({ id: 901, productId: 99, status: 'published' });

    scheduleBuildJob(9);

    await waitUntil(() => {
      expect(txUploadRecordUpdateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 9 },
          data: expect.objectContaining({
            status: 'failed',
            errorMessage: 'extract failed',
          }),
        }),
      );
    });

    expect(txProductVersionUpdateMock).not.toHaveBeenCalled();
    expect(txProductVersionUpdateManyMock).not.toHaveBeenCalled();
  });
});
