import { afterEach, describe, expect, test, vi } from 'vitest';

const CONFIG_ENV_KEYS = [
  'AUTH_SECRET',
  'NEXTAUTH_SECRET',
  'MCP_TOKEN_ENCRYPTION_KEY',
  'AVATAR_MAX_MB',
  'UPLOAD_MAX_MB',
  'UPLOAD_MAX_EXTRACTED_MB',
  'UPLOAD_MAX_ENTRIES',
  'BUILD_JOB_INSTALL_TIMEOUT_MS',
  'BUILD_JOB_BUILD_TIMEOUT_MS',
  'SOURCE_INDEX_MAX_FILES',
  'SOURCE_INDEX_MAX_TOTAL_MB',
  'SOURCE_INDEX_TIMEOUT_MS',
  'SOURCE_INDEX_MAX_MEMORY_MB',
] as const;

const originalEnv = new Map<string, string | undefined>(
  CONFIG_ENV_KEYS.map((key) => [key, process.env[key]]),
);

afterEach(() => {
  for (const key of CONFIG_ENV_KEYS) {
    const value = originalEnv.get(key);
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  vi.resetModules();
});

async function loadAppConfig() {
  vi.resetModules();
  const { appConfig } = await import('@/lib/config');
  return appConfig;
}

describe('mcpTokenEncryptionKey', () => {
  test.each([undefined, '', '   '])('falls back to authSecret when env is %j', async (value) => {
    process.env.AUTH_SECRET = 'test-auth-secret';
    if (value === undefined) {
      delete process.env.MCP_TOKEN_ENCRYPTION_KEY;
    } else {
      process.env.MCP_TOKEN_ENCRYPTION_KEY = value;
    }

    const config = await loadAppConfig();

    expect(config.authSecret).toBe('test-auth-secret');
    expect(config.mcpTokenEncryptionKey).toBe('test-auth-secret');
  });

  test('prefers the trimmed explicit key when provided', async () => {
    process.env.AUTH_SECRET = 'test-auth-secret';
    process.env.MCP_TOKEN_ENCRYPTION_KEY = '  dedicated-encryption-key  ';

    const config = await loadAppConfig();

    expect(config.mcpTokenEncryptionKey).toBe('dedicated-encryption-key');
  });
});

describe('positive numeric configuration', () => {
  test('falls back to defaults for empty and invalid env values', async () => {
    Object.assign(process.env, {
      AVATAR_MAX_MB: '',
      UPLOAD_MAX_MB: 'abc',
      UPLOAD_MAX_EXTRACTED_MB: '0',
      UPLOAD_MAX_ENTRIES: '-1',
      BUILD_JOB_INSTALL_TIMEOUT_MS: 'NaN',
      BUILD_JOB_BUILD_TIMEOUT_MS: '   ',
      SOURCE_INDEX_MAX_FILES: 'not-a-number',
      SOURCE_INDEX_MAX_TOTAL_MB: '0',
      SOURCE_INDEX_TIMEOUT_MS: '',
      SOURCE_INDEX_MAX_MEMORY_MB: '-10',
    });

    const config = await loadAppConfig();

    expect(config.avatarMaxBytes).toBe(2 * 1024 * 1024);
    expect(config.uploadMaxBytes).toBe(200 * 1024 * 1024);
    expect(config.uploadMaxExtractedBytes).toBe(1024 * 1024 * 1024);
    expect(config.uploadMaxEntries).toBe(20_000);
    expect(config.buildJobInstallTimeoutMs).toBe(10 * 60 * 1000);
    expect(config.buildJobBuildTimeoutMs).toBe(5 * 60 * 1000);
    expect(config.sourceIndexMaxFiles).toBe(5_000);
    expect(config.sourceIndexMaxTotalBytes).toBe(50 * 1024 * 1024);
    expect(config.sourceIndexTimeoutMs).toBe(2 * 60 * 1000);
    expect(config.sourceIndexMaxMemoryMb).toBe(768);
  });

  test('honors valid positive overrides', async () => {
    Object.assign(process.env, {
      UPLOAD_MAX_MB: '150',
      UPLOAD_MAX_EXTRACTED_MB: '512',
      UPLOAD_MAX_ENTRIES: '4096',
      BUILD_JOB_INSTALL_TIMEOUT_MS: '900000',
      BUILD_JOB_BUILD_TIMEOUT_MS: '240000',
      SOURCE_INDEX_MAX_FILES: '1200',
      SOURCE_INDEX_MAX_TOTAL_MB: '80',
      SOURCE_INDEX_TIMEOUT_MS: '45000',
      SOURCE_INDEX_MAX_MEMORY_MB: '1024',
    });

    const config = await loadAppConfig();

    expect(config.uploadMaxBytes).toBe(150 * 1024 * 1024);
    expect(config.uploadMaxExtractedBytes).toBe(512 * 1024 * 1024);
    expect(config.uploadMaxEntries).toBe(4096);
    expect(config.buildJobInstallTimeoutMs).toBe(900_000);
    expect(config.buildJobBuildTimeoutMs).toBe(240_000);
    expect(config.sourceIndexMaxFiles).toBe(1200);
    expect(config.sourceIndexMaxTotalBytes).toBe(80 * 1024 * 1024);
    expect(config.sourceIndexTimeoutMs).toBe(45_000);
    expect(config.sourceIndexMaxMemoryMb).toBe(1024);
  });
});
