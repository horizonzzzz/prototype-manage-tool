import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, test } from 'vitest';

import { findStaticSiteRoot } from '@/lib/server/fs-utils';

const tempDirs: string[] = [];

async function createTempDir() {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'static-site-test-'));
  tempDirs.push(tempDir);
  return tempDir;
}

describe('findStaticSiteRoot', () => {
  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((tempDir) => fs.rm(tempDir, { recursive: true, force: true })));
  });

  test('finds an index.html site root', async () => {
    const tempDir = await createTempDir();
    const siteDir = path.join(tempDir, 'prototype');
    await fs.mkdir(path.join(siteDir, 'assets'), { recursive: true });
    await fs.writeFile(path.join(siteDir, 'index.html'), '<!doctype html>');

    await expect(findStaticSiteRoot(tempDir)).resolves.toEqual({
      rootDir: siteDir,
      entryPath: path.join(siteDir, 'index.html'),
    });
  });

  test('finds a uniquely named HTML entry', async () => {
    const tempDir = await createTempDir();
    const siteDir = path.join(tempDir, 'prototype');
    await fs.mkdir(path.join(siteDir, 'assets'), { recursive: true });
    await fs.writeFile(path.join(siteDir, 'prototype-preview.html'), '<!doctype html>');

    await expect(findStaticSiteRoot(tempDir)).resolves.toEqual({
      rootDir: siteDir,
      entryPath: path.join(siteDir, 'prototype-preview.html'),
    });
  });

  test('rejects ambiguous HTML entries', async () => {
    const tempDir = await createTempDir();
    await fs.writeFile(path.join(tempDir, 'first.html'), '<!doctype html>');
    await fs.writeFile(path.join(tempDir, 'second.html'), '<!doctype html>');

    await expect(findStaticSiteRoot(tempDir)).rejects.toThrow('多个 HTML 文件');
  });
});
