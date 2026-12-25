import { createHash } from 'node:crypto';
import path from 'node:path';

export function buildDefaultDatabaseUrl(rootDir: string) {
  const prismaDir = path.join(rootDir, 'prisma');
  const sqliteFile = path.join(rootDir, 'data', 'sqlite', 'app.db');
  const relativePath = path.relative(prismaDir, sqliteFile).replace(/\\/g, '/');
  return `file:${relativePath}`;
}

export function buildDevelopmentAuthSecret(rootDir: string) {
  const digest = createHash('sha256').update(rootDir).digest('hex');
  return `dev-auth-secret-${digest}`;
}

// 环境变量可能为空字符串或非法文本，统一收敛到正数默认值，避免下游拿到 NaN 或 0。
export function parsePositiveNumber(raw: string | undefined, fallback: number) {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return fallback;
  }

  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const rootDir = process.cwd();
const dataDir = path.resolve(rootDir, process.env.DATA_DIR ?? './data');
const databaseUrl = process.env.DATABASE_URL ?? buildDefaultDatabaseUrl(rootDir);
const authSecret =
  process.env.AUTH_SECRET ??
  process.env.NEXTAUTH_SECRET ??
  (process.env.NODE_ENV === 'production' ? '' : buildDevelopmentAuthSecret(rootDir));

export const appConfig = {
  appUrl: process.env.APP_URL ?? 'http://localhost:3000',
  authSecret,
  mcpTokenEncryptionKey: process.env.MCP_TOKEN_ENCRYPTION_KEY?.trim() || authSecret,
  dataDir,
  prototypesDir: path.join(dataDir, 'prototypes'),
  userAvatarsDir: path.join(dataDir, 'user-avatars'),
  sourceSnapshotsDir: path.join(dataDir, 'source-snapshots'),
  uploadsTempDir: path.join(dataDir, 'uploads-temp'),
  buildJobsDir: path.join(dataDir, 'build-jobs'),
  sqliteDir: path.join(dataDir, 'sqlite'),
  avatarMaxBytes: parsePositiveNumber(process.env.AVATAR_MAX_MB, 2) * 1024 * 1024,
  uploadMaxBytes: parsePositiveNumber(process.env.UPLOAD_MAX_MB, 200) * 1024 * 1024,
  uploadMaxExtractedBytes: parsePositiveNumber(process.env.UPLOAD_MAX_EXTRACTED_MB, 1024) * 1024 * 1024,
  uploadMaxEntries: parsePositiveNumber(process.env.UPLOAD_MAX_ENTRIES, 20_000),
  buildJobInstallTimeoutMs: parsePositiveNumber(process.env.BUILD_JOB_INSTALL_TIMEOUT_MS, 10 * 60 * 1000),
  buildJobBuildTimeoutMs: parsePositiveNumber(process.env.BUILD_JOB_BUILD_TIMEOUT_MS, 5 * 60 * 1000),
  sourceIndexMaxFiles: parsePositiveNumber(process.env.SOURCE_INDEX_MAX_FILES, 5_000),
  sourceIndexMaxTotalBytes: parsePositiveNumber(process.env.SOURCE_INDEX_MAX_TOTAL_MB, 50) * 1024 * 1024,
  sourceIndexTimeoutMs: parsePositiveNumber(process.env.SOURCE_INDEX_TIMEOUT_MS, 2 * 60 * 1000),
  sourceIndexMaxMemoryMb: parsePositiveNumber(process.env.SOURCE_INDEX_MAX_MEMORY_MB, 768),
  adminEmail: process.env.ADMIN_EMAIL?.trim().toLowerCase() || '',
  adminPasswordHash: process.env.ADMIN_PASSWORD_HASH?.trim() || '',
  adminPassword: process.env.ADMIN_PASSWORD ?? '',
  databaseUrl,
};
