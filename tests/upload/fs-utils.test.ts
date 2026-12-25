import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { extractZipToTemp, findFileRoot, findStaticSiteRoot, publishExtractedDir } from '@/lib/server/fs-utils';

const testState = vi.hoisted(() => ({
  prototypesDir: '',
}));

vi.mock('@/lib/config', () => ({
  appConfig: {
    get prototypesDir() {
      return testState.prototypesDir;
    },
    uploadMaxExtractedBytes: 1024 * 1024 * 1024,
    uploadMaxEntries: 20000,
  },
}));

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

  test('ignores HTML files inside node_modules, .git, and __MACOSX', async () => {
    const tempDir = await createTempDir();
    const siteDir = path.join(tempDir, 'prototype');
    await fs.mkdir(path.join(siteDir, 'node_modules', 'pkg'), { recursive: true });
    await fs.mkdir(path.join(siteDir, '.git'), { recursive: true });
    await fs.mkdir(path.join(siteDir, '__MACOSX'), { recursive: true });
    await fs.writeFile(path.join(siteDir, 'node_modules', 'pkg', 'demo.html'), '<!doctype html>');
    await fs.writeFile(path.join(siteDir, '.git', 'doc.html'), '<!doctype html>');
    await fs.writeFile(path.join(siteDir, '__MACOSX', '._index.html'), '<!doctype html>');
    await fs.writeFile(path.join(siteDir, 'index.html'), '<!doctype html>');

    await expect(findStaticSiteRoot(tempDir)).resolves.toEqual({
      rootDir: siteDir,
      entryPath: path.join(siteDir, 'index.html'),
    });
  });
});

describe('findFileRoot', () => {
  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((tempDir) => fs.rm(tempDir, { recursive: true, force: true })));
  });

  test('ignores package.json inside node_modules', async () => {
    const tempDir = await createTempDir();
    await fs.mkdir(path.join(tempDir, 'node_modules', 'dep'), { recursive: true });
    await fs.writeFile(path.join(tempDir, 'node_modules', 'dep', 'package.json'), '{}');

    await expect(findFileRoot(tempDir, 'package.json')).resolves.toBeNull();
  });
});

describe('extractZipToTemp', () => {
  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((tempDir) => fs.rm(tempDir, { recursive: true, force: true })));
  });

  test('skips node_modules, .git, __MACOSX, and OS metadata entries while extracting normal files', async () => {
    const tempDir = await createTempDir();
    const zipPath = path.join(tempDir, 'source.zip');
    const extractDir = path.join(tempDir, 'extract');
    const archive = zipSync({
      'app/index.html': strToU8('<!doctype html><h1>hi</h1>'),
      'app/assets/main.js': strToU8('console.log(1)'),
      'app/node_modules/pkg/index.js': strToU8('module.exports = {}'),
      'app/.git/HEAD': strToU8('ref: refs/heads/main'),
      '__MACOSX/app/._index.html': strToU8('meta'),
      'app/.DS_Store': strToU8('meta'),
    });
    await fs.writeFile(zipPath, archive);

    await extractZipToTemp(zipPath, extractDir);

    await expect(fs.readFile(path.join(extractDir, 'app/index.html'), 'utf8')).resolves.toContain('<h1>hi</h1>');
    await expect(fs.readFile(path.join(extractDir, 'app/assets/main.js'), 'utf8')).resolves.toContain('console.log(1)');
    await expect(fs.access(path.join(extractDir, 'app/node_modules'))).rejects.toThrow();
    await expect(fs.access(path.join(extractDir, 'app/.git'))).rejects.toThrow();
    await expect(fs.access(path.join(extractDir, '__MACOSX'))).rejects.toThrow();
    await expect(fs.access(path.join(extractDir, 'app/.DS_Store'))).rejects.toThrow();
  });

  test('rejects archives whose extracted bytes exceed the total limit', async () => {
    const tempDir = await createTempDir();
    const zipPath = path.join(tempDir, 'bomb.zip');
    const extractDir = path.join(tempDir, 'extract');
    const archive = zipSync({
      'a.txt': strToU8('12345'),
      'b.txt': strToU8('67890'),
    });
    await fs.writeFile(zipPath, archive);

    await expect(
      extractZipToTemp(zipPath, extractDir, { maxExtractedBytes: 8, maxCompressionRatio: 1000 }),
    ).rejects.toThrow('Archive exceeds maximum allowed extracted size');
    await expect(fs.access(extractDir)).rejects.toThrow();
  });

  test('rejects archives with too many entries', async () => {
    const tempDir = await createTempDir();
    const zipPath = path.join(tempDir, 'entries.zip');
    const extractDir = path.join(tempDir, 'extract');
    const archive = zipSync({
      'a.txt': strToU8('a'),
      'b.txt': strToU8('b'),
    });
    await fs.writeFile(zipPath, archive);

    await expect(extractZipToTemp(zipPath, extractDir, { maxEntries: 1 })).rejects.toThrow(
      'Archive exceeds maximum allowed entry count',
    );
    await expect(fs.access(extractDir)).rejects.toThrow();
  });

  test('rejects archives containing a POSIX symbolic link entry', async () => {
    const tempDir = await createTempDir();
    const zipPath = path.join(tempDir, 'symlink.zip');
    const extractDir = path.join(tempDir, 'extract');
    const archive = zipSync({
      'link.txt': [strToU8('/etc/passwd'), { attrs: (0o120777 << 16) >>> 0 }],
    });
    await fs.writeFile(zipPath, archive);

    await expect(extractZipToTemp(zipPath, extractDir)).rejects.toThrow(
      'Archive contains symbolic link entry',
    );
    await expect(fs.access(extractDir)).rejects.toThrow();
  });
});

describe('publishExtractedDir', () => {
  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((tempDir) => fs.rm(tempDir, { recursive: true, force: true })));
  });

  test('refuses to publish directories that contain symbolic links', async () => {
    const tempDir = await createTempDir();
    const sourceDir = path.join(tempDir, 'dist');
    const outsideFile = path.join(tempDir, 'outside.txt');
    await fs.mkdir(sourceDir, { recursive: true });
    await fs.writeFile(path.join(sourceDir, 'index.html'), '<!doctype html>');
    await fs.writeFile(outsideFile, 'secret');
    await fs.symlink(outsideFile, path.join(sourceDir, 'leak.txt'));
    testState.prototypesDir = path.join(tempDir, 'prototypes');

    await expect(publishExtractedDir('user-1', 'crm', 'v1.0.0', sourceDir)).rejects.toThrow(
      'Refusing to publish symbolic link',
    );
  });
});
