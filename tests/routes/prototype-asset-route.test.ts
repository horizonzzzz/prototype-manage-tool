import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

const { resolveShareMock } = vi.hoisted(() => ({
  resolveShareMock: vi.fn(),
}));

vi.mock('@/lib/server/share-service', () => ({
  resolveActiveShareByToken: resolveShareMock,
}));

import { GET } from '@/app/p/[token]/[...slug]/route';

let tempRoot = '';
let outsideRoot = '';

function context(token: string, slug: string[]) {
  return { params: Promise.resolve({ token, slug }) };
}

describe('/p/[token]/[...slug]', () => {
  beforeAll(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'pmt-asset-route-'));
    outsideRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'pmt-asset-outside-'));
    await fs.writeFile(
      path.join(tempRoot, 'index.html'),
      '<html><head><title>preview</title></head><body>preview</body></html>',
    );
    await fs.writeFile(path.join(outsideRoot, 'secret.txt'), 'secret');
  });

  afterAll(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
    await fs.rm(outsideRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    vi.clearAllMocks();
    resolveShareMock.mockResolvedValue({
      share: { id: 1, token: 'share-token', allowComments: true, revokedAt: null, expiresAt: null },
      version: { id: 10, status: 'published', storagePath: tempRoot },
      product: { id: 5, ownerId: 'owner-1' },
    });
  });

  test('serves static files with content type, no-store cache policy, and security headers for an active share', async () => {
    const response = await GET(
      new Request('http://localhost/p/share-token/index.html'),
      context('share-token', ['index.html']),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-length')).toBe(
      String((await fs.stat(path.join(tempRoot, 'index.html'))).size),
    );
    await expect(response.text()).resolves.toContain('preview');
  });

  test('returns 404 when the share is inactive, expired, revoked, or unpublished', async () => {
    resolveShareMock.mockResolvedValue(null);

    const response = await GET(
      new Request('http://localhost/p/share-token/index.html'),
      context('share-token', ['index.html']),
    );

    expect(response.status).toBe(404);
  });

  test('rejects path traversal outside the published storage root', async () => {
    const secretPath = path.join(path.dirname(tempRoot), 'secret.txt');
    await fs.writeFile(secretPath, 'secret');
    try {
      const response = await GET(
        new Request('http://localhost/p/share-token/secret.txt'),
        context('share-token', ['..', path.basename(secretPath)]),
      );
      expect(response.status).toBe(404);
    } finally {
      await fs.rm(secretPath, { force: true });
    }
  });

  test('returns 404 when a symlink escapes the published storage root', async () => {
    const symlinkPath = path.join(tempRoot, 'escape-link.txt');
    await fs.symlink(path.join(outsideRoot, 'secret.txt'), symlinkPath);
    try {
      const response = await GET(
        new Request('http://localhost/p/share-token/escape-link.txt'),
        context('share-token', ['escape-link.txt']),
      );
      expect(response.status).toBe(404);
    } finally {
      await fs.rm(symlinkPath, { force: true });
    }
  });

  test('returns 404 for missing files', async () => {
    const response = await GET(
      new Request('http://localhost/p/share-token/missing.html'),
      context('share-token', ['missing.html']),
    );

    expect(response.status).toBe(404);
  });

  test('falls back to index.html for history routes and injects a base tag only in the response', async () => {
    const response = await GET(
      new Request('http://localhost/p/share-token/orders/42', {
        headers: { Accept: 'text/html,application/xhtml+xml' },
      }),
      context('share-token', ['orders', '42']),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');

    const body = await response.text();
    expect(body).toContain('<base href="/p/share-token/">');
    expect(body).toContain('<title>preview</title>');

    const diskHtml = await fs.readFile(path.join(tempRoot, 'index.html'), 'utf8');
    expect(diskHtml).not.toContain('<base');
  });

  test('keeps an existing base tag unchanged during SPA fallback', async () => {
    const customRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'pmt-asset-base-'));
    try {
      await fs.writeFile(
        path.join(customRoot, 'index.html'),
        '<html><head><base href="/custom/"></head><body>custom</body></html>',
      );
      resolveShareMock.mockResolvedValue({
        share: { id: 1, token: 'share-token', allowComments: true, revokedAt: null, expiresAt: null },
        version: { id: 10, status: 'published', storagePath: customRoot },
        product: { id: 5, ownerId: 'owner-1' },
      });

      const response = await GET(
        new Request('http://localhost/p/share-token/orders/42', { headers: { Accept: 'text/html' } }),
        context('share-token', ['orders', '42']),
      );

      expect(response.status).toBe(200);
      const body = await response.text();
      expect(body).toContain('<base href="/custom/">');
      expect(body).not.toContain('/p/share-token/');
    } finally {
      await fs.rm(customRoot, { recursive: true, force: true });
    }
  });

  test('does not fall back for missing asset paths, non-HTML requests, traversal, or symlink components', async () => {
    const missingAsset = await GET(
      new Request('http://localhost/p/share-token/missing.js', { headers: { Accept: 'text/html' } }),
      context('share-token', ['missing.js']),
    );
    expect(missingAsset.status).toBe(404);

    const nonHtml = await GET(
      new Request('http://localhost/p/share-token/orders/42', {
        headers: { Accept: 'application/json' },
      }),
      context('share-token', ['orders', '42']),
    );
    expect(nonHtml.status).toBe(404);

    const traversal = await GET(
      new Request('http://localhost/p/share-token/orders', { headers: { Accept: 'text/html' } }),
      context('share-token', ['..', 'orders']),
    );
    expect(traversal.status).toBe(404);

    const symlinkDir = path.join(tempRoot, 'escape-dir');
    await fs.symlink(outsideRoot, symlinkDir);
    try {
      const symlinked = await GET(
        new Request('http://localhost/p/share-token/orders', { headers: { Accept: 'text/html' } }),
        context('share-token', ['escape-dir', 'orders']),
      );
      expect(symlinked.status).toBe(404);
    } finally {
      await fs.rm(symlinkDir, { force: true });
    }
  });
});
