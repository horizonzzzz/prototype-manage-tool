import { spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import fse from 'fs-extra';

import { appConfig } from '@/lib/config';
import {
  buildInitialJobSteps,
  detectPackageManager,
  getOpenFileLimitRequirementMessage,
  getInstallCommandArgs,
  getCurrentJobStep,
  normalizeBuildOutputPaths,
  parseJobSteps,
  parseLinuxOpenFileLimit,
  stringifyJobSteps,
  type BuildJobStep,
  type BuildJobStepKey,
  updateJobSteps,
  validateBuildOutput,
} from '@/lib/domain/build-job';
import { normalizeUploadFileName } from '@/lib/domain/upload-validation';
import { prisma } from '@/lib/prisma';
import {
  createBuildJobLogStreamResponse,
  publishBuildJobLogChunk,
  publishBuildJobLogStatus,
} from '@/lib/server/build-job-log-stream';
import { buildSharePageUrl } from '@/lib/domain/annotation';
import { ensureActiveVersionShare } from '@/lib/server/share-service';
import {
  ensureAppDirectories,
  extractZipToTemp,
  findFileRoot,
  findStaticSiteRoot,
  publishExtractedDir,
} from '@/lib/server/fs-utils';
import { cleanupTempFile } from '@/lib/server/multipart-upload';
import { serializeUploadRecord } from '@/lib/server/serializers';
import { createSourceSnapshot, scheduleSourceSnapshotIndexBuild } from '@/lib/server/source-snapshot-service';
import { buildBuildJobStageText, isBuildJobLogStep, isBuildJobLogStreamStep } from '@/lib/ui/build-job-log';
import type { BuildJobLogItem, BuildJobLogStep, BuildJobLogStreamStep } from '@/lib/types';

type BuildJobInput = {
  userId: string;
  productKey: string;
  version: string;
  title?: string;
  remark?: string;
  fileName: string;
  fileSize: number;
  tempArchivePath: string;
};

type ProjectPackageJson = {
  name?: string;
  packageManager?: string;
  scripts?: Record<string, string>;
};

type QueueState = {
  queue: number[];
  active: Set<number>;
  draining: boolean;
};

type RunProcessCommandOptions = {
  onChunk?: (chunk: string) => void;
  timeoutMs?: number;
  timeoutLabel?: string;
};

type BuildJobLiveLogSink = {
  append: (chunk: string) => void;
  close: () => Promise<void>;
};

const DEFAULT_INSTALL_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_BUILD_TIMEOUT_MS = 5 * 60 * 1000;
const TIMEOUT_SIGKILL_DELAY_MS = 3000;
const TIMEOUT_FORCE_SETTLE_DELAY_MS = 1000;
const MAX_LOG_FILE_BYTES = 10 * 1024 * 1024;
const MAX_LOG_READ_BYTES = 512 * 1024;
const MAX_PROCESS_OUTPUT_CHARS = 64 * 1024;
const INTERRUPTED_BUILD_JOB_MESSAGE = '服务重启导致构建中断，请重新上传';

const CHILD_ENV_ALLOWLIST = new Set([
  'PATH',
  'HOME',
  'TMPDIR',
  'TEMP',
  'TMP',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'LC_ALL',
  'NODE_ENV',
  'PNPM_HOME',
  'COREPACK_HOME',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'ALL_PROXY',
  'http_proxy',
  'https_proxy',
  'no_proxy',
  'all_proxy',
  'SystemRoot',
  'ComSpec',
  'PATHEXT',
  'APPDATA',
  'LOCALAPPDATA',
  'USERPROFILE',
]);

const CHILD_ENV_ALLOWED_PREFIXES = ['npm_config_', 'NPM_CONFIG_', 'COREPACK_'];
const CHILD_ENV_ALLOWLIST_UPPER = new Set(Array.from(CHILD_ENV_ALLOWLIST, (key) => key.toUpperCase()));
const CHILD_ENV_ALLOWED_PREFIXES_UPPER = CHILD_ENV_ALLOWED_PREFIXES.map((prefix) => prefix.toUpperCase());

const globalBuildJobState = globalThis as typeof globalThis & {
  __buildJobQueueState__?: QueueState;
  __buildJobActiveChildProcesses__?: Set<ChildProcess>;
};

function getQueueState(): QueueState {
  if (!globalBuildJobState.__buildJobQueueState__) {
    globalBuildJobState.__buildJobQueueState__ = {
      queue: [],
      active: new Set<number>(),
      draining: false,
    };
  }

  return globalBuildJobState.__buildJobQueueState__;
}

function getActiveChildProcesses(): Set<ChildProcess> {
  if (!globalBuildJobState.__buildJobActiveChildProcesses__) {
    globalBuildJobState.__buildJobActiveChildProcesses__ = new Set<ChildProcess>();
  }

  return globalBuildJobState.__buildJobActiveChildProcesses__;
}

export function buildSanitizedChildEnv(sourceEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...sourceEnv, CI: '1' };

  for (const key of Object.keys(env)) {
    // Windows 环境变量名大小写不敏感（如 Path），统一按大写白名单匹配。
    const normalizedKey = key.toUpperCase();
    if (
      !CHILD_ENV_ALLOWLIST_UPPER.has(normalizedKey) &&
      !CHILD_ENV_ALLOWED_PREFIXES_UPPER.some((prefix) => normalizedKey.startsWith(prefix))
    ) {
      delete env[key];
    }
  }

  env.CI = '1';
  return env;
}

export function cleanupActiveBuildChildProcesses(): void {
  for (const child of getActiveChildProcesses()) {
    killChildProcess(child, 'SIGKILL');
  }
}

function killChildProcess(child: ChildProcess, signal: NodeJS.Signals) {
  const pid = child.pid;
  if (process.platform !== 'win32' && typeof pid === 'number') {
    try {
      process.kill(-pid, signal);
      return;
    } catch {
      // 进程组可能已退出，退回按单进程杀除。
    }
  }

  try {
    child.kill(signal);
  } catch {
    // 进程可能已经结束。
  }
}

function createTimeoutError(label: string, timeoutMs: number) {
  const seconds = Math.max(1, Math.ceil(timeoutMs / 1000));
  return new Error(`${label}超时（超过 ${seconds} 秒），已终止进程`);
}

function appendTail(current: string, chunk: string, maxChars: number) {
  if (chunk.length >= maxChars) {
    return chunk.slice(chunk.length - maxChars);
  }

  const combined = current + chunk;
  return combined.length > maxChars ? combined.slice(combined.length - maxChars) : combined;
}

function isUniqueConstraintError(error: unknown) {
  return Boolean(
    error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: unknown }).code === 'P2002',
  );
}

function getJobPaths(jobId: number, fileName: string) {
  const jobDir = path.join(appConfig.buildJobsDir, String(jobId));
  return {
    jobDir,
    archivePath: path.join(jobDir, normalizeUploadFileName(fileName)),
    workspacePath: path.join(jobDir, 'workspace'),
    extractPath: path.join(jobDir, 'workspace', 'extract'),
  };
}

async function readProjectPackageJson(projectDir: string) {
  const packageJsonPath = path.join(projectDir, 'package.json');
  const content = await fs.readFile(packageJsonPath, 'utf8');
  return JSON.parse(content) as ProjectPackageJson;
}

async function getOpenFileLimitErrorMessage() {
  try {
    const limitsText = await fs.readFile('/proc/self/limits', 'utf8');
    return getOpenFileLimitRequirementMessage(parseLinuxOpenFileLimit(limitsText));
  } catch {
    return null;
  }
}

function summarizeOutput(output: string, fallback: string, maxLines = 50) {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return fallback;
  }

  const summary = lines.slice(-maxLines).join('\n');
  return summary.length > 4000 ? `${summary.slice(summary.length - 4000)}` : summary;
}

async function runProcessCommand(
  executable: string,
  args: string[],
  cwd: string,
  options: RunProcessCommandOptions = {},
) {
  return await new Promise<{ code: number; output: string }>((resolve, reject) => {
    let child: ChildProcess;
    try {
      const baseOptions = {
        cwd,
        env: buildSanitizedChildEnv(),
        windowsHide: true,
      };
      if (process.platform === 'win32') {
        // Windows 下 pnpm/npm 是 .cmd 包装脚本，必须经由 shell 解析。
        child = spawn(executable, args, { ...baseOptions, shell: true });
      } else {
        // 独立进程组便于超时或退出时整组回收子进程。
        child = spawn(executable, args, { ...baseOptions, shell: false, detached: true });
      }
    } catch (error) {
      reject(error);
      return;
    }

    const activeChildProcesses = getActiveChildProcesses();
    activeChildProcesses.add(child);

    let output = '';
    let settled = false;
    let timedOut = false;
    let timeoutTimer: NodeJS.Timeout | null = null;
    let killTimer: NodeJS.Timeout | null = null;
    let forceSettleTimer: NodeJS.Timeout | null = null;

    const clearTimers = () => {
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      if (forceSettleTimer) clearTimeout(forceSettleTimer);
      timeoutTimer = null;
      killTimer = null;
      forceSettleTimer = null;
    };

    const cleanupActive = () => activeChildProcesses.delete(child);

    const finishWithError = (error: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimers();
      cleanupActive();
      reject(error);
    };

    const append = (chunk: Buffer | string) => {
      const text = chunk.toString();
      output = appendTail(output, text, MAX_PROCESS_OUTPUT_CHARS);
      options.onChunk?.(text);
    };

    child.stdout?.on('data', append);
    child.stderr?.on('data', append);

    child.on('error', (error) => finishWithError(error));
    child.on('close', (code) => {
      cleanupActive();
      clearTimers();
      if (settled) {
        return;
      }
      settled = true;
      if (timedOut) {
        reject(createTimeoutError(options.timeoutLabel ?? '构建命令', options.timeoutMs ?? 0));
        return;
      }
      resolve({ code: code ?? 1, output });
    });

    if (options.timeoutMs && options.timeoutMs > 0) {
      const timeoutMs = options.timeoutMs;
      timeoutTimer = setTimeout(() => {
        timedOut = true;
        const timeoutError = createTimeoutError(options.timeoutLabel ?? '构建命令', timeoutMs);
        killChildProcess(child, 'SIGTERM');
        if (settled) {
          return;
        }
        killTimer = setTimeout(() => {
          killChildProcess(child, 'SIGKILL');
          if (settled) {
            return;
          }
          forceSettleTimer = setTimeout(() => finishWithError(timeoutError), TIMEOUT_FORCE_SETTLE_DELAY_MS);
          forceSettleTimer.unref?.();
        }, TIMEOUT_SIGKILL_DELAY_MS);
        killTimer.unref?.();
      }, timeoutMs);
    }
  });
}

async function createBuildJobLiveLogSink(jobId: number, workspacePath: string, step: BuildJobLogStreamStep): Promise<BuildJobLiveLogSink> {
  await fse.ensureDir(workspacePath);
  const logPath = path.join(workspacePath, `${step}.log`);
  await fs.writeFile(logPath, '', 'utf8');

  const stream = createWriteStream(logPath, {
    flags: 'a',
    encoding: 'utf8',
  });
  let closed = false;
  let writtenBytes = 0;
  let truncated = false;

  const writeChunk = (text: string) => {
    if (!text) {
      return;
    }
    stream.write(text);
    publishBuildJobLogChunk(jobId, step, text);
  };

  return {
    append(chunk) {
      if (truncated) {
        return;
      }

      const buffer = Buffer.from(chunk, 'utf8');
      const remaining = MAX_LOG_FILE_BYTES - writtenBytes;

      if (buffer.byteLength > remaining) {
        if (remaining > 0) {
          const portion = buffer.subarray(0, remaining).toString('utf8');
          writeChunk(portion);
          writtenBytes += Buffer.byteLength(portion, 'utf8');
        }
        truncated = true;
        writeChunk('\n[日志超过 10MB 上限，后续输出已截断]\n');
        return;
      }

      writtenBytes += buffer.byteLength;
      writeChunk(chunk);
    },
    async close() {
      if (closed) {
        return;
      }

      closed = true;
      await new Promise<void>((resolve, reject) => {
        stream.once('error', reject);
        stream.end(() => resolve());
      }).catch(() => {});
    },
  };
}

async function updateJobRecord(
  jobId: number,
  steps: BuildJobStep[],
  data: Partial<{
    status: string;
    currentStep: string | null;
    logSummary: string | null;
    errorMessage: string | null;
    sourceArchivePath: string | null;
    workspacePath: string | null;
    publishedPath: string | null;
    startedAt: Date | null;
    completedAt: Date | null;
  }>,
) {
  await prisma.uploadRecord.update({
    where: { id: jobId },
    data: {
      stepsJson: stringifyJobSteps(steps),
      ...data,
    },
  });
}

async function markStep(jobId: number, steps: BuildJobStep[], stepKey: BuildJobStepKey, status: 'running' | 'success' | 'failed', message: string) {
  const nextSteps = updateJobSteps(steps, stepKey, status, message);
  const currentStep = getCurrentJobStep(nextSteps);

  await updateJobRecord(jobId, nextSteps, {
    status: status === 'failed' ? 'failed' : status === 'running' ? 'running' : undefined,
    currentStep: currentStep?.key ?? stepKey,
    logSummary: message,
    errorMessage: status === 'failed' ? message : null,
    startedAt: status === 'running' ? new Date() : undefined,
    completedAt: status === 'failed' ? new Date() : undefined,
  });

  return nextSteps;
}

async function finalizeBuildJobSuccess(jobId: number, publishedPath: string, steps: BuildJobStep[]) {
  await prisma.$transaction(async (transaction) => {
    const job = await transaction.uploadRecord.findUniqueOrThrow({ where: { id: jobId } });
    const targetVersion = job.versionId
      ? await transaction.productVersion.findUnique({ where: { id: job.versionId } })
      : null;

    if (!targetVersion || targetVersion.status !== 'building') {
      await transaction.uploadRecord.update({
        where: { id: jobId },
        data: {
          status: 'failed',
          currentStep: getCurrentJobStep(steps)?.key ?? 'publish',
          stepsJson: stringifyJobSteps(steps),
          logSummary: '版本已不存在或已被重新创建，发布已中止',
          errorMessage: 'Version is no longer available for publishing',
          completedAt: new Date(),
        },
      });
      return;
    }

    await transaction.productVersion.updateMany({
      where: { productId: targetVersion.productId },
      data: { isDefault: false },
    });

    const share = await ensureActiveVersionShare(targetVersion.id, job.userId, transaction);

    await transaction.productVersion.update({
      where: { id: targetVersion.id },
      data: {
        status: 'published',
        storagePath: publishedPath,
        entryUrl: buildSharePageUrl(share.token),
        isDefault: true,
      },
    });

    await transaction.uploadRecord.update({
      where: { id: jobId },
      data: {
        status: 'success',
        currentStep: getCurrentJobStep(steps)?.key ?? 'publish',
        stepsJson: stringifyJobSteps(steps),
        logSummary: '源码包已成功构建并发布',
        errorMessage: null,
        publishedPath,
        completedAt: new Date(),
      },
    });
  });
}

async function finalizeBuildJobFailure(jobId: number, message: string, steps: BuildJobStep[]) {
  const job = await prisma.uploadRecord.findUnique({ where: { id: jobId } });
  if (!job) {
    return;
  }

  await prisma.$transaction(async (transaction) => {
    if (job.versionId) {
      const version = await transaction.productVersion.findUnique({ where: { id: job.versionId } });
      // 只标记本次任务创建的仍处于 building 的版本，避免覆盖已重建的新版本。
      if (version && version.status === 'building') {
        await transaction.productVersion.update({
          where: { id: version.id },
          data: { status: 'failed', isDefault: false },
        });
      }
    }

    await transaction.uploadRecord.update({
      where: { id: jobId },
      data: {
        status: 'failed',
        currentStep: getCurrentJobStep(steps)?.key ?? job.currentStep,
        stepsJson: stringifyJobSteps(steps),
        logSummary: message,
        errorMessage: message,
        completedAt: new Date(),
      },
    });
  });
}

function getWorkspaceCleanupPaths(jobId: number, fileName: string, workspacePath?: string | null) {
  const defaultPaths = getJobPaths(jobId, fileName);
  const workspace = workspacePath || defaultPaths.workspacePath;
  return [
    path.join(workspace, 'extract'),
    path.join(defaultPaths.jobDir, 'pnpm-store'),
    path.join(defaultPaths.jobDir, 'npm-cache'),
  ];
}

async function cleanupJobWorkspace(jobId: number, fileName: string, workspacePath?: string | null) {
  try {
    const targets = getWorkspaceCleanupPaths(jobId, fileName, workspacePath);
    // 保留归档与 workspace/*.log 供下载和排障。
    await Promise.all(targets.map((target) => fse.remove(target).catch(() => {})));
  } catch {
    // 清理失败不能改变构建任务终态。
  }
}

async function cleanupPublishedPathIfOwned(
  job: { userId: string; productKey: string; version: string; versionId: number | null },
  publishedPath: string,
) {
  if (job.versionId) {
    const ownerVersion = await prisma.productVersion.findUnique({
      where: { id: job.versionId },
      select: { id: true },
    });
    if (ownerVersion) {
      await fse.remove(publishedPath).catch(() => {});
      return;
    }
  }

  const replacementVersion = await prisma.productVersion.findFirst({
    where: {
      product: { key: job.productKey, ownerId: job.userId },
      version: job.version,
    },
    select: { id: true },
  });
  if (replacementVersion && replacementVersion.id !== job.versionId) {
    return;
  }

  await fse.remove(publishedPath).catch(() => {});
}

async function runBuildJob(jobId: number) {
  const job = await prisma.uploadRecord.findUnique({ where: { id: jobId } });
  if (!job) {
    return;
  }

  const { archivePath, extractPath, jobDir, workspacePath } = getJobPaths(job.id, job.fileName);
  let steps = parseJobSteps(job.stepsJson);
  let publishedPath: string | null = null;
  let snapshotVersionId: number | null = null;
  let activeLogStep: BuildJobLogStreamStep | null = null;
  let activeLogSink: BuildJobLiveLogSink | null = null;

  try {
    steps = await markStep(jobId, steps, 'extract', 'running', '正在解压源码包');
    await fse.ensureDir(extractPath);
    await extractZipToTemp(archivePath, extractPath);

    const packageRoot = await findFileRoot(extractPath, 'package.json');
    const staticSite = packageRoot ? null : await findStaticSiteRoot(extractPath);
    const projectRoot = packageRoot ?? staticSite?.rootDir;
    if (!projectRoot) {
      throw new Error('源码包中必须包含 package.json 和 build 脚本，或一个 HTML 入口');
    }

    const isStaticSite = packageRoot === null;
    if (staticSite && path.basename(staticSite.entryPath) !== 'index.html') {
      await fs.copyFile(staticSite.entryPath, path.join(staticSite.rootDir, 'index.html'));
    }

    const targetVersion = job.versionId
      ? await prisma.productVersion.findUnique({
          where: { id: job.versionId },
          select: { id: true, status: true },
        })
      : null;
    if (!targetVersion || targetVersion.status !== 'building') {
      throw new Error('Version not found');
    }
    snapshotVersionId = targetVersion.id;
    await createSourceSnapshot({
      userId: job.userId,
      versionId: targetVersion.id,
      productKey: job.productKey,
      version: job.version,
      sourceDir: projectRoot,
    });

    if (isStaticSite) {
      steps = await markStep(jobId, steps, 'extract', 'success', '已识别纯 HTML 静态站点');
      steps = await markStep(jobId, steps, 'install', 'success', '纯 HTML 静态站点无需安装依赖');
      steps = await markStep(jobId, steps, 'build', 'success', '纯 HTML 静态站点无需执行构建');
    } else {
      const packageManager = await detectPackageManager(projectRoot);
      const packageJson = await readProjectPackageJson(projectRoot);
      steps = await markStep(
        jobId,
        steps,
        'extract',
        'success',
        `已识别项目 ${packageJson.name || '未命名项目'}，使用 ${packageManager}`,
      );

      // 删除已有的 node_modules，确保全新安装（避免跨平台或不完整的依赖）
      const nodeModulesPath = path.join(projectRoot, 'node_modules');
      await fse.remove(nodeModulesPath).catch(() => {});
      const packageManagerCacheDir = path.join(jobDir, packageManager === 'pnpm' ? 'pnpm-store' : 'npm-cache');

      steps = await markStep(jobId, steps, 'install', 'running', `正在使用 ${packageManager} 安装依赖`);
      activeLogStep = 'install';
      activeLogSink = await createBuildJobLiveLogSink(jobId, workspacePath, 'install');
      const installCommand = await getInstallCommandArgs(projectRoot, packageManager, {
        cacheDir: packageManagerCacheDir,
        registry: process.env.BUILD_JOB_NPM_REGISTRY,
      });
      const installResult = await runProcessCommand(installCommand.command, installCommand.args, projectRoot, {
        onChunk: (chunk) => activeLogSink?.append(chunk),
        timeoutMs: appConfig.buildJobInstallTimeoutMs ?? DEFAULT_INSTALL_TIMEOUT_MS,
        timeoutLabel: '依赖安装',
      });
      await activeLogSink.close();
      activeLogSink = null;

      if (installResult.code !== 0) {
        const installMessage = `依赖安装失败\n${summarizeOutput(installResult.output, '依赖安装失败')}`;
        publishBuildJobLogStatus(jobId, 'install', 'failed', installMessage);
        activeLogStep = null;
        throw new Error(installMessage);
      }
      steps = await markStep(jobId, steps, 'install', 'success', summarizeOutput(installResult.output, '依赖安装完成'));
      publishBuildJobLogStatus(jobId, 'install', 'success');
      activeLogStep = null;

      const openFileLimitError = await getOpenFileLimitErrorMessage();
      if (openFileLimitError) {
        throw new Error(openFileLimitError);
      }

      steps = await markStep(jobId, steps, 'build', 'running', '正在执行构建脚本');
      activeLogStep = 'build';
      activeLogSink = await createBuildJobLiveLogSink(jobId, workspacePath, 'build');
      const buildResult = await runProcessCommand(packageManager, ['run', 'build'], projectRoot, {
        onChunk: (chunk) => activeLogSink?.append(chunk),
        timeoutMs: appConfig.buildJobBuildTimeoutMs ?? DEFAULT_BUILD_TIMEOUT_MS,
        timeoutLabel: '项目构建',
      });
      await activeLogSink.close();
      activeLogSink = null;

      if (buildResult.code !== 0) {
        const buildMessage = `项目构建失败\n${summarizeOutput(buildResult.output, '项目构建失败')}`;
        publishBuildJobLogStatus(jobId, 'build', 'failed', buildMessage);
        activeLogStep = null;
        throw new Error(buildMessage);
      }
      steps = await markStep(jobId, steps, 'build', 'success', summarizeOutput(buildResult.output, '项目构建完成'));
      publishBuildJobLogStatus(jobId, 'build', 'success');
      activeLogStep = null;
    }

    const outputLabel = isStaticSite ? '静态站点' : 'dist';
    steps = await markStep(jobId, steps, 'normalize', 'running', `正在规范化 ${outputLabel} 资源路径`);
    const distDir = isStaticSite ? projectRoot : path.join(projectRoot, 'dist');
    const normalizeResult = await normalizeBuildOutputPaths(distDir);
    const normalizeMessage = normalizeResult.rewritten
      ? `已自动修正 ${normalizeResult.rewrittenFilesCount} 个文件中的 ${normalizeResult.rewrittenCount} 处资源路径`
      : '未发现需要修正的资源路径';
    steps = await markStep(jobId, steps, 'normalize', 'success', normalizeMessage);

    steps = await markStep(jobId, steps, 'validate', 'running', `正在校验 ${outputLabel} 产物`);
    await validateBuildOutput(distDir);
    steps = await markStep(jobId, steps, 'validate', 'success', `${isStaticSite ? 'index.html' : 'dist/index.html'} 校验通过`);

    steps = await markStep(jobId, steps, 'publish', 'running', `正在发布 ${outputLabel} 目录`);
    publishedPath = await publishExtractedDir(job.userId, job.productKey, job.version, distDir);
    steps = await markStep(jobId, steps, 'publish', 'success', `${outputLabel} 已发布到预览目录`);

    await finalizeBuildJobSuccess(jobId, publishedPath, steps);
    if (snapshotVersionId !== null && typeof scheduleSourceSnapshotIndexBuild === 'function') {
      try {
        scheduleSourceSnapshotIndexBuild(snapshotVersionId);
      } catch {
        // Index scheduling is async best-effort and must not retroactively fail a published build.
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : '后台构建失败';
    if (activeLogSink) {
      await activeLogSink.close();
      activeLogSink = null;
    }
    if (activeLogStep) {
      publishBuildJobLogStatus(jobId, activeLogStep, 'failed', message);
    }
    const currentStep = getCurrentJobStep(steps)?.key ?? 'extract';
    steps = updateJobSteps(steps, currentStep, 'failed', message);
    if (publishedPath) {
      await cleanupPublishedPathIfOwned(job, publishedPath).catch(() => {});
    }
    await finalizeBuildJobFailure(jobId, message, steps);
  } finally {
    if (activeLogSink) {
      await activeLogSink.close();
      activeLogSink = null;
    }
    await cleanupJobWorkspace(jobId, job.fileName, workspacePath);
  }
}

export async function recoverInterruptedBuildJobs(): Promise<{ recoveredJobs: number; recoveredVersions: number }> {
  const jobs = await prisma.uploadRecord.findMany({
    where: { status: { in: ['queued', 'running'] } },
  });
  if (jobs.length === 0) {
    return { recoveredJobs: 0, recoveredVersions: 0 };
  }

  const versionIds = Array.from(
    new Set(
      jobs
        .map((job) => job.versionId)
        .filter((id): id is number => typeof id === 'number'),
    ),
  );
  let recoveredVersions = 0;

  await prisma.$transaction(async (transaction) => {
    if (versionIds.length > 0) {
      const versionResult = await transaction.productVersion.updateMany({
        where: { id: { in: versionIds }, status: 'building' },
        data: { status: 'failed', isDefault: false },
      });
      recoveredVersions = versionResult.count;
    }

    for (const job of jobs) {
      const currentSteps = parseJobSteps(job.stepsJson);
      const failedStepKey = getCurrentJobStep(currentSteps)?.key ?? 'extract';
      const failedSteps = updateJobSteps(currentSteps, failedStepKey, 'failed', INTERRUPTED_BUILD_JOB_MESSAGE);
      await transaction.uploadRecord.update({
        where: { id: job.id },
        data: {
          status: 'failed',
          currentStep: getCurrentJobStep(failedSteps)?.key ?? failedStepKey,
          stepsJson: stringifyJobSteps(failedSteps),
          logSummary: INTERRUPTED_BUILD_JOB_MESSAGE,
          errorMessage: INTERRUPTED_BUILD_JOB_MESSAGE,
          completedAt: new Date(),
        },
      });
    }
  });

  await Promise.all(jobs.map((job) => cleanupJobWorkspace(job.id, job.fileName, job.workspacePath)));

  return { recoveredJobs: jobs.length, recoveredVersions };
}

async function drainQueue() {
  const state = getQueueState();
  if (state.draining) {
    return;
  }

  state.draining = true;
  try {
    while (state.queue.length > 0) {
      const jobId = state.queue.shift();
      if (!jobId || state.active.has(jobId)) {
        continue;
      }

      state.active.add(jobId);
      try {
        await runBuildJob(jobId);
      } finally {
        state.active.delete(jobId);
      }
    }
  } finally {
    state.draining = false;
  }
}

export function scheduleBuildJob(jobId: number) {
  const state = getQueueState();
  if (state.active.has(jobId) || state.queue.includes(jobId)) {
    return;
  }

  state.queue.push(jobId);
  setTimeout(() => {
    void drainQueue();
  }, 0);
}

export async function createBuildJob(input: BuildJobInput) {
  try {
    await ensureAppDirectories();

    const safeFileName = normalizeUploadFileName(input.fileName);
    const uploadMaxBytes = appConfig.uploadMaxBytes ?? 200 * 1024 * 1024;
    if (input.fileSize > uploadMaxBytes) {
      throw new Error(`Zip file exceeds ${process.env.UPLOAD_MAX_MB ?? '200'}MB limit`);
    }

    const product = await prisma.product.findFirst({
      where: { key: input.productKey, ownerId: input.userId },
      include: { versions: true },
    });

    if (!product) {
      throw new Error('Product not found');
    }

    if (product.versions.some((item) => item.version === input.version)) {
      throw new Error('Version already exists under this product');
    }

    const steps = buildInitialJobSteps();

    const jobRecord = await prisma
      .$transaction(async (transaction) => {
        const versionRecord = await transaction.productVersion.create({
          data: {
            productId: product.id,
            version: input.version,
            title: input.title || null,
            remark: input.remark || null,
            storagePath: '',
            entryUrl: '',
            status: 'building',
            isDefault: false,
          },
        });

        return await transaction.uploadRecord.create({
          data: {
            userId: input.userId,
            productKey: input.productKey,
            version: input.version,
            versionId: versionRecord.id,
            fileName: safeFileName,
            fileSize: input.fileSize,
            status: 'queued',
            currentStep: 'extract',
            stepsJson: stringifyJobSteps(steps),
            logSummary: '任务已创建，等待后台执行',
          },
        });
      })
      .catch((error) => {
        if (isUniqueConstraintError(error)) {
          throw new Error('Version already exists under this product');
        }
        throw error;
      });

    const { archivePath, workspacePath, jobDir } = getJobPaths(jobRecord.id, safeFileName);

    try {
      await fse.ensureDir(jobDir);
      await fse.move(input.tempArchivePath, archivePath, { overwrite: true });
      await prisma.uploadRecord.update({
        where: { id: jobRecord.id },
        data: {
          sourceArchivePath: archivePath,
          workspacePath,
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '源码包保存失败';
      const failedSteps = updateJobSteps(steps, 'extract', 'failed', message);
      await finalizeBuildJobFailure(jobRecord.id, message, failedSteps).catch(() => {});
      throw error;
    }

    scheduleBuildJob(jobRecord.id);
    return await getBuildJob(input.userId, jobRecord.id);
  } finally {
    await cleanupTempFile(input.tempArchivePath);
  }
}

export async function getBuildJob(userId: string, jobId: number) {
  const record = await prisma.uploadRecord.findFirst({ where: { id: jobId, userId } });
  if (!record) {
    throw new Error('Build job not found');
  }

  return serializeUploadRecord(record);
}

export async function getBuildJobLog(userId: string, jobId: number, step: string): Promise<BuildJobLogItem> {
  if (!isBuildJobLogStep(step)) {
    throw new Error('Unsupported log step');
  }

  const record = await prisma.uploadRecord.findFirst({ where: { id: jobId, userId } });
  if (!record) {
    throw new Error('Build job not found');
  }

  const job = serializeUploadRecord(record);
  const selectedStep = job.steps.find((item) => item.key === step);
  if (!selectedStep) {
    throw new Error('Build job step not found');
  }

  if (step !== 'install' && step !== 'build') {
    return {
      step: step as BuildJobLogStep,
      content: buildBuildJobStageText(job, selectedStep),
      exists: true,
      updatedAt: selectedStep.completedAt ?? selectedStep.startedAt ?? record.completedAt?.toISOString() ?? record.startedAt?.toISOString() ?? record.createdAt.toISOString(),
    };
  }

  const workspacePath = record.workspacePath ?? getJobPaths(record.id, record.fileName).workspacePath;
  const logPath = path.join(workspacePath, `${step}.log`);

  try {
    const stats = await fs.stat(logPath);
    const startOffset = Math.max(0, stats.size - MAX_LOG_READ_BYTES);
    let content: string;

    if (stats.size === 0) {
      content = '';
    } else if (startOffset === 0) {
      content = await fs.readFile(logPath, 'utf8');
    } else {
      const handle = await fs.open(logPath, 'r');
      try {
        const length = stats.size - startOffset;
        const buffer = Buffer.alloc(length);
        await handle.read(buffer, 0, length, startOffset);
        content = buffer.toString('utf8');
      } finally {
        await handle.close();
      }
    }

    return {
      step: step as BuildJobLogStep,
      content,
      exists: true,
      updatedAt: stats.mtime.toISOString(),
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return {
        step: step as BuildJobLogStep,
        content: '',
        exists: false,
        updatedAt: null,
      };
    }

    throw error;
  }
}

export async function getBuildJobLogStreamResponse(userId: string, jobId: number, step: string, signal?: AbortSignal) {
  if (!isBuildJobLogStreamStep(step)) {
    throw new Error('Unsupported realtime log step');
  }

  const record = await prisma.uploadRecord.findFirst({ where: { id: jobId, userId } });
  if (!record) {
    throw new Error('Build job not found');
  }

  const job = serializeUploadRecord(record);
  const selectedStep = job.steps.find((item) => item.key === step);
  if (!selectedStep) {
    throw new Error('Build job step not found');
  }

  return createBuildJobLogStreamResponse(jobId, step, signal, await getBuildJobLog(userId, jobId, step));
}

export async function listBuildJobs(userId: string, productKey: string) {
  const records = await prisma.uploadRecord.findMany({
    where: { userId, productKey },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });

  return records.map(serializeUploadRecord);
}
