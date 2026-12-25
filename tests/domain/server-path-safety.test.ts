import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import {
  assertNoSymlink,
  isSymbolicLinkSync,
  resolveRealChildPath,
} from '@/lib/server/path-safety';

describe('server path safety', () => {
  let tempRoot: string;
  let rootDir: string;
  let outsideDir: string;

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'server-path-safety-'));
    rootDir = path.join(tempRoot, 'root');
    outsideDir = path.join(tempRoot, 'outside');
    await fs.mkdir(path.join(rootDir, 'nested'), { recursive: true });
    await fs.mkdir(outsideDir, { recursive: true });
    await fs.writeFile(path.join(rootDir, 'nested', 'file.txt'), 'inside');
    await fs.writeFile(path.join(outsideDir, 'secret.txt'), 'outside');
  });

  afterEach(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  test('resolves a real child path inside the root', async () => {
    const resolved = await resolveRealChildPath(rootDir, 'nested', 'file.txt');

    await expect(fs.realpath(path.join(rootDir, 'nested', 'file.txt'))).resolves.toBe(resolved);
  });

  test('rejects lexical directory traversal', async () => {
    await expect(resolveRealChildPath(rootDir, '..', 'outside', 'secret.txt')).rejects.toThrow(
      'Resolved child path escapes root directory',
    );
  });

  test('rejects a symlink that points outside the root', async () => {
    const linkPath = path.join(rootDir, 'outside-link.txt');
    await fs.symlink(path.join(outsideDir, 'secret.txt'), linkPath);

    await expect(resolveRealChildPath(rootDir, 'outside-link.txt')).rejects.toThrow(
      'Symbolic links are not allowed',
    );
  });

  test('rejects a dangling symlink', async () => {
    const linkPath = path.join(rootDir, 'dangling-link.txt');
    await fs.symlink(path.join(outsideDir, 'missing.txt'), linkPath);

    await expect(resolveRealChildPath(rootDir, 'dangling-link.txt')).rejects.toThrow(
      'Symbolic links are not allowed',
    );
  });

  test('rejects a path reached through a parent directory symlink outside the root', async () => {
    const linkedDir = path.join(rootDir, 'linked-outside');
    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    await fs.symlink(outsideDir, linkedDir, linkType);

    await expect(resolveRealChildPath(rootDir, 'linked-outside', 'secret.txt')).rejects.toThrow(
      'Resolved path escapes root directory',
    );
  });

  test('detects symlinks with sync and async helpers', async () => {
    const linkPath = path.join(rootDir, 'detect-link.txt');
    await fs.symlink(path.join(outsideDir, 'secret.txt'), linkPath);

    await expect(assertNoSymlink(linkPath)).rejects.toThrow('Symbolic links are not allowed');
    expect(isSymbolicLinkSync(linkPath)).toBe(true);
    expect(isSymbolicLinkSync(path.join(rootDir, 'nested', 'file.txt'))).toBe(false);
    expect(isSymbolicLinkSync(path.join(rootDir, 'missing.txt'))).toBe(false);
  });
});
