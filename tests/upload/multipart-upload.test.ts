import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, test } from 'vitest';

import { cleanupTempFile, parseMultipartUpload, UploadTooLargeError } from '@/lib/server/multipart-upload';

const tempDirs: string[] = [];

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'multipart-upload-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('parseMultipartUpload', () => {
  test('streams fields and file into a temporary file', async () => {
    const tempDir = await createTempDir();
    const form = new FormData();
    form.set('productKey', 'crm');
    form.set('version', 'v1.0.0');
    form.set('remark', '首次上传');
    form.set('file', new File(['zip-bytes'], 'demo.zip', { type: 'application/zip' }));

    const request = new Request('http://localhost/api/versions/upload', {
      method: 'POST',
      body: form,
    });

    const parsed = await parseMultipartUpload(request, {
      maxBytes: 1024 * 1024,
      tempDir,
    });

    expect(parsed.fields).toEqual({
      productKey: 'crm',
      version: 'v1.0.0',
      remark: '首次上传',
    });
    expect(parsed.file?.fileName).toBe('demo.zip');
    expect(parsed.file?.fileSize).toBe(Buffer.byteLength('zip-bytes'));
    expect(parsed.file?.tempPath.startsWith(tempDir)).toBe(true);
    await expect(fs.readFile(parsed.file!.tempPath, 'utf8')).resolves.toBe('zip-bytes');

    await cleanupTempFile(parsed.file!.tempPath);
    await expect(fs.stat(parsed.file!.tempPath)).rejects.toThrow();
  });

  test('rejects uploads whose Content-Length exceeds the limit with a 413 error', async () => {
    const tempDir = await createTempDir();
    const request = new Request('http://localhost/api/versions/upload', {
      method: 'POST',
      headers: {
        'content-type': 'multipart/form-data; boundary=----test',
        'content-length': String(4 * 1024 * 1024),
      },
      body: new ReadableStream(),
      duplex: 'half',
    } as RequestInit);

    const error = await parseMultipartUpload(request, {
      maxBytes: 1024,
      tempDir,
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(UploadTooLargeError);
    expect((error as UploadTooLargeError).status).toBe(413);
    await expect(fs.readdir(tempDir)).resolves.toEqual([]);
  });

  test('aborts streaming once bytes exceed the limit and removes the temporary file', async () => {
    const tempDir = await createTempDir();
    const form = new FormData();
    form.set('productKey', 'crm');
    form.set('file', new File([new Uint8Array(4096).fill(1)], 'big.zip', { type: 'application/zip' }));

    const request = new Request('http://localhost/api/versions/upload', {
      method: 'POST',
      body: form,
    });

    const error = await parseMultipartUpload(request, {
      maxBytes: 64,
      tempDir,
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(UploadTooLargeError);
    expect((error as UploadTooLargeError).status).toBe(413);
    await expect(fs.readdir(tempDir)).resolves.toEqual([]);
  });
});
