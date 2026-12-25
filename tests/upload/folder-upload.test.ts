import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, test } from 'vitest';
import yauzl from 'yauzl';

import { extractZipToTemp } from '@/lib/server/fs-utils';
import {
  collectEntriesFromDirectoryEntry,
  collectEntriesFromFileList,
  extractFolderName,
  FolderUploadError,
  packageFolderEntriesToZip,
  resolveDropSelection,
  sanitizeFolderArchiveBaseName,
  shouldIgnoreUploadPath,
} from '@/lib/ui/folder-upload';

const tempDirs: string[] = [];

async function createTempDir() {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'folder-upload-test-'));
  tempDirs.push(tempDir);
  return tempDir;
}

function createTextFile(name: string, content: string, relativePath?: string): File {
  const file = new File([content], name, { type: 'text/plain' });
  if (relativePath !== undefined) {
    Object.defineProperty(file, 'webkitRelativePath', { value: relativePath });
  }
  return file;
}

async function listZipEntryNames(buffer: Buffer): Promise<string[]> {
  const zipFile = await new Promise<yauzl.ZipFile>((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, opened) => {
      if (error || !opened) {
        reject(error ?? new Error('Failed to open zip buffer'));
        return;
      }
      resolve(opened);
    });
  });

  const names: string[] = [];
  await new Promise<void>((resolve, reject) => {
    zipFile.readEntry();
    zipFile.on('entry', (entry) => {
      names.push(entry.fileName);
      zipFile.readEntry();
    });
    zipFile.on('end', () => resolve());
    zipFile.on('error', reject);
  });

  return names;
}

describe('folder-upload helpers', () => {
  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((tempDir) => fs.rm(tempDir, { recursive: true, force: true })));
  });

  test('ignores node_modules, .git, __MACOSX, and OS metadata files without affecting normal files', () => {
    expect(shouldIgnoreUploadPath('demo/node_modules/pkg/index.js')).toBe(true);
    expect(shouldIgnoreUploadPath('node_modules/pkg/index.js')).toBe(true);
    expect(shouldIgnoreUploadPath('demo/.git/HEAD')).toBe(true);
    expect(shouldIgnoreUploadPath('__MACOSX/demo/._index.html')).toBe(true);
    expect(shouldIgnoreUploadPath('demo/.DS_Store')).toBe(true);
    expect(shouldIgnoreUploadPath('demo/assets/Thumbs.db')).toBe(true);
    expect(shouldIgnoreUploadPath('demo/docs/node_modules-guide.md')).toBe(false);
    expect(shouldIgnoreUploadPath('demo/src/app.tsx')).toBe(false);
  });

  test('sanitizes and extracts folder archive base names', () => {
    expect(sanitizeFolderArchiveBaseName('  my:prototype/v1  ')).toBe('my-prototype-v1');
    expect(sanitizeFolderArchiveBaseName('..')).toBe('prototype');
    expect(
      extractFolderName([
        { relativePath: 'crm-demo/index.html', file: createTextFile('index.html', '<html></html>') },
        { relativePath: 'crm-demo/assets/app.js', file: createTextFile('app.js', 'console.log(1)') },
      ]),
    ).toBe('crm-demo');
  });

  test('collects entries from a FileList preserving webkitRelativePath', () => {
    const entries = collectEntriesFromFileList([
      createTextFile('index.html', '<html></html>', 'proto/index.html'),
      createTextFile('style.css', 'body{}', 'proto/assets/style.css'),
    ]);

    expect(entries.map((item) => item.relativePath)).toEqual(['proto/index.html', 'proto/assets/style.css']);
  });

  test('packages filtered folder entries into a zip readable by yauzl and extractZipToTemp', async () => {
    const result = await packageFolderEntriesToZip([
      { relativePath: 'my-proto/index.html', file: createTextFile('index.html', '<!doctype html><h1>ok</h1>') },
      { relativePath: 'my-proto/assets/app.js', file: createTextFile('app.js', 'console.log("ok")') },
      { relativePath: 'my-proto/node_modules/react/index.js', file: createTextFile('index.js', 'ignored') },
      { relativePath: 'my-proto/.git/config', file: createTextFile('config', 'ignored') },
      { relativePath: 'my-proto/.DS_Store', file: createTextFile('.DS_Store', 'ignored') },
    ]);

    expect(result.folderName).toBe('my-proto');
    expect(result.zipFile.name).toBe('my-proto.zip');
    expect(result.fileCount).toBe(2);
    expect(result.skippedCount).toBe(3);

    const buffer = Buffer.from(await result.zipFile.arrayBuffer());
    const entryNames = await listZipEntryNames(buffer);
    expect(entryNames.sort()).toEqual(['my-proto/assets/app.js', 'my-proto/index.html']);

    const tempDir = await createTempDir();
    const zipPath = path.join(tempDir, result.zipFile.name);
    const extractDir = path.join(tempDir, 'extract');
    await fs.writeFile(zipPath, buffer);
    await extractZipToTemp(zipPath, extractDir);

    await expect(fs.readFile(path.join(extractDir, 'my-proto/index.html'), 'utf8')).resolves.toContain('<h1>ok</h1>');
    await expect(fs.readFile(path.join(extractDir, 'my-proto/assets/app.js'), 'utf8')).resolves.toContain('console.log("ok")');
  });

  test('rejects empty folders and folders with only ignored files', async () => {
    await expect(packageFolderEntriesToZip([])).rejects.toMatchObject({
      name: 'FolderUploadError',
      code: 'empty_folder',
    });

    await expect(
      packageFolderEntriesToZip([
        { relativePath: 'my-proto/node_modules/pkg/index.js', file: createTextFile('index.js', 'ignored') },
        { relativePath: 'my-proto/.DS_Store', file: createTextFile('.DS_Store', 'ignored') },
      ]),
    ).rejects.toMatchObject({
      name: 'FolderUploadError',
      code: 'no_uploadable_files',
    });
  });

  test('rejects folders exceeding maxBytes, maxFiles, or maxDepth', async () => {
    await expect(
      packageFolderEntriesToZip(
        [{ relativePath: 'demo/a.txt', file: createTextFile('a.txt', 'hello world') }],
        { maxBytes: 10 },
      ),
    ).rejects.toMatchObject({
      code: 'exceeds_max_size',
    });

    await expect(
      packageFolderEntriesToZip(
        [
          { relativePath: 'demo/a.txt', file: createTextFile('a.txt', 'a') },
          { relativePath: 'demo/b.txt', file: createTextFile('b.txt', 'b') },
        ],
        { maxFiles: 1 },
      ),
    ).rejects.toMatchObject({
      code: 'too_many_files',
    });

    await expect(
      packageFolderEntriesToZip(
        [{ relativePath: 'demo/a/b/c.txt', file: createTextFile('c.txt', 'c') }],
        { maxDepth: 3 },
      ),
    ).rejects.toMatchObject({
      code: 'max_depth_exceeded',
    });
  });

  test('reads batched directory entries and skips ignored directories without descending', async () => {
    let ignoredReaderCalled = false;
    const filesBatch1 = Array.from({ length: 2 }, (_, idx) => ({
      isFile: true,
      isDirectory: false,
      name: `file-${idx}.txt`,
      file: (cb: (file: File) => void) => cb(createTextFile(`file-${idx}.txt`, `content-${idx}`)),
    }));
    const filesBatch2 = [
      {
        isFile: false,
        isDirectory: true,
        name: 'node_modules',
        createReader: () => {
          ignoredReaderCalled = true;
          return { readEntries: (cb: (entries: unknown[]) => void) => cb([]) };
        },
      },
      {
        isFile: true,
        isDirectory: false,
        name: 'index.html',
        file: (cb: (file: File) => void) => cb(createTextFile('index.html', '<!doctype html>')),
      },
    ];

    const batches = [filesBatch1, filesBatch2, []];
    const rootEntry = {
      isFile: false,
      isDirectory: true,
      name: 'demo-app',
      createReader: () => ({
        readEntries: (cb: (entries: unknown[]) => void) => cb((batches.shift() ?? []) as never[]),
      }),
    };

    const collected = await collectEntriesFromDirectoryEntry(rootEntry as never);
    expect(ignoredReaderCalled).toBe(false);
    expect(collected.folderName).toBe('demo-app');
    expect(collected.skippedCount).toBe(1);
    expect(collected.entries.map((item) => item.relativePath)).toEqual([
      'demo-app/file-0.txt',
      'demo-app/file-1.txt',
      'demo-app/index.html',
    ]);
  });

  test('rejects multiple dropped items and non-zip single files', () => {
    const multipleTransfer = {
      items: [
        { kind: 'file', getAsFile: () => createTextFile('a.zip', 'a') },
        { kind: 'file', getAsFile: () => createTextFile('b.zip', 'b') },
      ],
      files: [],
    } as unknown as DataTransfer;

    expect(() => resolveDropSelection(multipleTransfer)).toThrow(FolderUploadError);
    expect(() => resolveDropSelection(multipleTransfer)).toThrow(/single zip/i);

    const nonZipTransfer = {
      items: [{ kind: 'file', getAsFile: () => createTextFile('notes.txt', 'hello') }],
      files: [],
    } as unknown as DataTransfer;

    expect(() => resolveDropSelection(nonZipTransfer)).toThrow(/Only zip/i);

    const dirEntry = { isFile: false, isDirectory: true, name: 'proto' };
    const dirTransfer = {
      items: [{ kind: 'file', webkitGetAsEntry: () => dirEntry, getAsFile: () => null }],
      files: [],
    } as unknown as DataTransfer;

    expect(resolveDropSelection(dirTransfer)).toEqual({ kind: 'directory', entry: dirEntry });
  });
  test('supports abort signals and reports packaging progress', async () => {
    const entries = [
      { relativePath: 'my-proto/index.html', file: createTextFile('index.html', '<!doctype html>') },
      { relativePath: 'my-proto/assets/app.js', file: createTextFile('app.js', 'console.log(1)') },
    ];
    const progress: Array<{ phase: string; completed: number; total: number }> = [];
    const result = await packageFolderEntriesToZip(entries, { onProgress: (item) => progress.push(item) });

    expect(result.zipFile.name).toBe('my-proto.zip');
    const readingProgress = progress.filter((item) => item.phase === 'reading');
    expect(readingProgress.length).toBeGreaterThan(0);
    expect(readingProgress.at(-1)?.completed).toBe(readingProgress.at(-1)?.total);
    expect(progress.some((item) => item.phase === 'compressing')).toBe(true);

    const controller = new AbortController();
    controller.abort();
    await expect(packageFolderEntriesToZip(entries, { signal: controller.signal })).rejects.toMatchObject({
      name: 'FolderUploadError',
      code: 'aborted',
    });
  });
});
