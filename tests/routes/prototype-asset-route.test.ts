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

function context(token: string, slug: string[]) {
  return { params: Promise.resolve({ token, slug }) };
}

describe('/p/[token]/[...slug]', () => {
  beforeAll(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'pmt-asset-route-'));
    await fs.writeFile(path.join(tempRoot, 'index.html'), '<html><body>preview</body></html>');
  });

  afterAll(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    vi.clearAllMocks();
    resolveShareMock.mockResolvedValue({
      share: { id: 1, token: 'share-token', allowComments: true, revokedAt: null, expiresAt: null },
      version: { id: 10, status: 'published', storagePath: tempRoot },
      product: { id: 5, ownerId: 'owner-1' },
    });
  });

  test('serves static files with content type and no-store cache policy for an active share', async () => {
    const response = await GET(
      new Request('http://localhost/p/share-token/index.html'),
      context('share-token', ['index.html']),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(response.headers.get('cache-control')).toBe('no-store');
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

  test('returns 404 for missing files', async () => {
    const response = await GET(
      new Request('http://localhost/p/share-token/missing.html'),
      context('share-token', ['missing.html']),
    );

    expect(response.status).toBe(404);
  });
});
