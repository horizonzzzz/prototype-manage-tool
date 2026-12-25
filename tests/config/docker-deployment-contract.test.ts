import { readProjectSource } from '@/tests/support/project-source';
import { describe, expect, test } from 'vitest';

function getStageBlock(dockerfile: string, stageName: string) {
  const pattern = new RegExp(`FROM\\s+.+\\s+AS\\s+${stageName}\\s*([\\s\\S]*?)(?=\\nFROM\\s+|$)`, 'i');
  return dockerfile.match(pattern)?.[1] ?? '';
}

describe('Docker deployment contract', () => {
  test('runner image keeps prisma config required for db:push commands', () => {
    const dockerfile = readProjectSource('Dockerfile');
    const runnerStage = getStageBlock(dockerfile, 'runner');

    expect(readProjectSource('prisma.config.ts')).toContain("defineConfig({");
    expect(readProjectSource('package.json')).toContain('"db:push": "prisma db push"');
    expect(runnerStage).toContain('COPY --from=builder /app/prisma.config.ts ./prisma.config.ts');
  });

  test('docker publish workflow follows the master release branch', () => {
    const workflow = readProjectSource('.github/workflows/docker-publish.yml');

    expect(workflow).toContain('      - master');
    expect(workflow).toContain("github.ref == 'refs/heads/master'");
    expect(workflow).not.toContain("github.ref == 'refs/heads/main'");
  });

  test('docker example environment recommends a versioned image tag', () => {
    const envExample = readProjectSource('.env.docker.example');

    expect(envExample).toMatch(/^IMAGE_TAG=v.+$/m);
    expect(envExample).not.toContain('IMAGE_TAG=latest');
  });

  test('runner image normalizes entrypoint line endings before execution', () => {
    const dockerfile = readProjectSource('Dockerfile');
    const runnerStage = getStageBlock(dockerfile, 'runner');

    expect(readProjectSource('docker/entrypoint.sh')).toContain('#!/bin/sh');
    expect(runnerStage).toContain("sed -i 's/\\r$//' /entrypoint.sh");
  });

  test('runner image preinstalls the pinned pnpm version for entrypoint db commands', () => {
    const dockerfile = readProjectSource('Dockerfile');
    const runnerStage = getStageBlock(dockerfile, 'runner');

    expect(readProjectSource('package.json')).toContain('"packageManager": "pnpm@10.33.0"');
    expect(runnerStage).toContain('corepack prepare pnpm@10.33.0 --activate');
  });

  test('entrypoint initializes the schema automatically and gates demo seeding behind an opt-in env flag', () => {
    const entrypoint = readProjectSource('docker/entrypoint.sh');

    expect(entrypoint).toContain('pnpm db:push');
    expect(entrypoint).toContain('SEED_DEMO_ON_START');
    expect(entrypoint).toContain('pnpm db:seed');
    expect(entrypoint.indexOf('pnpm db:push')).toBeLessThan(entrypoint.indexOf('pnpm db:seed'));
    expect(entrypoint.indexOf('pnpm db:seed')).toBeLessThan(entrypoint.indexOf('exec "$@"'));
  });

  test('compose keeps only the app service and passes required runtime environment variables', () => {
    const compose = readProjectSource('compose.yml');
    const envExample = readProjectSource('.env.docker.example');
    const appBlock = compose.match(/^\s{2}app:\s*([\s\S]*?)(?=^\s{2}[a-z-]+:|(?![\s\S]))/im)?.[1] ?? '';

    expect(compose).not.toMatch(/^\s{2}db-init:/m);
    expect(compose).not.toMatch(/^\s{2}seed-demo:/m);
    expect(appBlock).toContain('AUTH_TRUST_HOST: ${AUTH_TRUST_HOST:-true}');
    expect(appBlock).toContain('APP_URL: ${APP_URL:-http://localhost:${APP_PORT:-3000}}');
    expect(appBlock).toContain('AUTH_URL: ${AUTH_URL:-}');
    expect(appBlock).toContain('SEED_DEMO_ON_START: ${SEED_DEMO_ON_START:-false}');
    expect(envExample).toMatch(/^AUTH_TRUST_HOST=true$/m);
    expect(envExample).toMatch(/^APP_URL=http:\/\/localhost:3000$/m);
    expect(envExample).toMatch(/^AUTH_URL=http:\/\/localhost:3000$/m);
    expect(envExample).toMatch(/^SEED_DEMO_ON_START=false$/m);
  });

  test('compose requires a runtime AUTH_SECRET and caps container memory', () => {
    const compose = readProjectSource('compose.yml');
    const appBlock = compose.match(/^\s{2}app:\s*([\s\S]*?)(?=^\s{2}[a-z-]+:|(?![\s\S]))/im)?.[1] ?? '';

    expect(appBlock).toContain('AUTH_SECRET: ${AUTH_SECRET:?AUTH_SECRET is required}');
    expect(appBlock).toContain('mem_limit: ${APP_MEM_LIMIT:-2g}');
    expect(appBlock).toContain('MCP_TOKEN_ENCRYPTION_KEY: ${MCP_TOKEN_ENCRYPTION_KEY:-}');
  });

  test('runner image installs su-exec and makes corepack cache readable before dropping privileges', () => {
    const dockerfile = readProjectSource('Dockerfile');
    const runnerStage = getStageBlock(dockerfile, 'runner');

    expect(runnerStage).toContain('su-exec');
    expect(runnerStage).toContain('ENV COREPACK_HOME="/pnpm/corepack"');
    expect(runnerStage.indexOf('ENV COREPACK_HOME="/pnpm/corepack"')).toBeLessThan(
      runnerStage.indexOf('corepack prepare pnpm@10.33.0 --activate'),
    );
    expect(runnerStage).toContain('chmod -R a+rX /pnpm');
    expect(runnerStage).not.toMatch(/^USER\s+node\s*$/m);
  });

  test('entrypoint rejects weak AUTH_SECRET values before anything else', () => {
    const entrypoint = readProjectSource('docker/entrypoint.sh');

    expect(entrypoint).toContain('AUTH_SECRET="${AUTH_SECRET:-}"');
    expect(entrypoint).toContain('[ -z "$AUTH_SECRET" ]');
    expect(entrypoint).toContain('replace-with-a-long-random-string');
    expect(entrypoint).toContain('"${#AUTH_SECRET}" -lt 32');
    expect(entrypoint).toContain('exit 1');
  });

  test('entrypoint drops privileges to node when started as root', () => {
    const entrypoint = readProjectSource('docker/entrypoint.sh');

    expect(entrypoint).toContain('[ "$(id -u)" -eq 0 ]');
    expect(entrypoint).toContain('chown -R node:node /app/data');
    expect(entrypoint).toContain('su-exec node pnpm db:push');
    expect(entrypoint).toContain('su-exec node pnpm db:seed');
    expect(entrypoint).toContain('exec su-exec node "$@"');
  });
});
