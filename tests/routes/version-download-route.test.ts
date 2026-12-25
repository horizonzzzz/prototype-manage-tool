import { beforeEach, describe, expect, test, vi } from 'vitest';

const {
  getVersionSourceArchiveMock,
  statMock,
  createFileWebStreamMock,
} = vi.hoisted(() => ({
  getVersionSourceArchiveMock: vi.fn(),
  statMock: vi.fn(),
  createFileWebStreamMock: vi.fn(),
}));

vi.mock('@/lib/server/api-auth', () => ({
  getApiUser: vi.fn().mockResolvedValue({ id: 'user-1' }),
}));

vi.mock('@/lib/server/upload-service', () => ({
  getVersionSourceArchive: getVersionSourceArchiveMock,
}));

vi.mock('@/lib/server/path-safety', () => ({
  createFileWebStream: createFileWebStreamMock,
}));

vi.mock('node:fs/promises', () => ({
  default: {
    stat: statMock,
  },
  stat: statMock,
}));

import { GET } from '@/app/api/versions/[id]/download/route';

function createStreamFromBuffer(buffer: Buffer) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(buffer));
      controller.close();
    },
  });
}

describe('GET /api/versions/[id]/download', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    statMock.mockResolvedValue({ size: 9, isFile: () => true });
    createFileWebStreamMock.mockImplementation((filePath: string) =>
      createStreamFromBuffer(Buffer.from(`zip:${filePath}`)),
    );
  });

  test('streams the original archive with download and security headers', async () => {
    getVersionSourceArchiveMock.mockResolvedValue({
      fileName: 'crm-v1.0.0.zip',
      filePath: 'C:/archives/crm-v1.0.0.zip',
    });

    const response = await GET(new Request('http://localhost/api/versions/7/download'), {
      params: Promise.resolve({ id: '7' }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/zip');
    expect(response.headers.get('content-disposition')).toContain('crm-v1.0.0.zip');
    expect(response.headers.get('content-length')).toBe('9');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(getVersionSourceArchiveMock).toHaveBeenCalledWith('user-1', 7);
    expect(statMock).toHaveBeenCalledWith('C:/archives/crm-v1.0.0.zip');
    expect(createFileWebStreamMock).toHaveBeenCalledWith('C:/archives/crm-v1.0.0.zip');
    await expect(response.arrayBuffer()).resolves.toEqual(
      Uint8Array.from(Buffer.from('zip:C:/archives/crm-v1.0.0.zip')).buffer,
    );
  });

  test('supports unicode archive names without failing header encoding', async () => {
    getVersionSourceArchiveMock.mockResolvedValue({
      fileName: '产品预览-v1.0.0.zip',
      filePath: 'C:/archives/product-v1.0.0.zip',
    });

    const response = await GET(new Request('http://localhost/api/versions/8/download'), {
      params: Promise.resolve({ id: '8' }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toContain('filename="____-v1.0.0.zip"');
    expect(response.headers.get('content-disposition')).toContain(
      "filename*=UTF-8''%E4%BA%A7%E5%93%81%E9%A2%84%E8%A7%88-v1.0.0.zip",
    );
  });

  test('returns a 404 payload when the original archive is unavailable', async () => {
    getVersionSourceArchiveMock.mockResolvedValue(null);

    const response = await GET(new Request('http://localhost/api/versions/7/download'), {
      params: Promise.resolve({ id: '7' }),
    });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      message: 'Original zip unavailable',
    });
  });

  test('returns a 404 payload when the archive path is not a regular file', async () => {
    getVersionSourceArchiveMock.mockResolvedValue({
      fileName: 'crm-v1.0.0.zip',
      filePath: 'C:/archives/crm-v1.0.0.zip',
    });
    statMock.mockResolvedValue({ size: 0, isFile: () => false });

    const response = await GET(new Request('http://localhost/api/versions/7/download'), {
      params: Promise.resolve({ id: '7' }),
    });

    expect(response.status).toBe(404);
    expect(createFileWebStreamMock).not.toHaveBeenCalled();
  });
});
