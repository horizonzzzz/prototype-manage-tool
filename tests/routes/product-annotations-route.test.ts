import { beforeEach, describe, expect, test, vi } from 'vitest';

const {
  resolveScopeMock,
  recordAuditLogMock,
  listProductAnnotationsMock,
  batchUpdateProductAnnotationsMock,
  exportProductAnnotationsMarkdownMock,
  updateProductAnnotationMock,
  deleteProductAnnotationMock,
  createProductAnnotationReplyMock,
  updateProductReplyMock,
  deleteProductReplyMock,
  updateVersionShareSettingsMock,
} = vi.hoisted(() => ({
  resolveScopeMock: vi.fn(),
  recordAuditLogMock: vi.fn(),
  listProductAnnotationsMock: vi.fn(),
  batchUpdateProductAnnotationsMock: vi.fn(),
  exportProductAnnotationsMarkdownMock: vi.fn(),
  updateProductAnnotationMock: vi.fn(),
  deleteProductAnnotationMock: vi.fn(),
  createProductAnnotationReplyMock: vi.fn(),
  updateProductReplyMock: vi.fn(),
  deleteProductReplyMock: vi.fn(),
  updateVersionShareSettingsMock: vi.fn(),
}));

vi.mock('@/lib/server/access-scope', () => ({
  resolveApiAccessScope: resolveScopeMock,
}));

vi.mock('@/lib/server/admin-audit-log-service', () => ({
  recordAdminAuditLog: recordAuditLogMock,
}));

vi.mock('@/lib/server/annotation-service', async () => {
  const actual = await vi.importActual<typeof import('@/lib/server/annotation-service')>(
    '@/lib/server/annotation-service',
  );
  return {
    ...actual,
    listProductAnnotations: listProductAnnotationsMock,
    batchUpdateProductAnnotations: batchUpdateProductAnnotationsMock,
    exportProductAnnotationsMarkdown: exportProductAnnotationsMarkdownMock,
    updateProductAnnotation: updateProductAnnotationMock,
    deleteProductAnnotation: deleteProductAnnotationMock,
    createProductAnnotationReply: createProductAnnotationReplyMock,
    updateProductReply: updateProductReplyMock,
    deleteProductReply: deleteProductReplyMock,
    updateVersionShareSettings: updateVersionShareSettingsMock,
  };
});

import { GET as listGet } from '@/app/api/products/[key]/annotations/route';
import { POST as batchPost } from '@/app/api/products/[key]/annotations/batch/route';
import { GET as exportGet } from '@/app/api/products/[key]/annotations/export/route';
import {
  DELETE as annotationDelete,
  PATCH as annotationPatch,
} from '@/app/api/products/[key]/annotations/[annotationId]/route';
import { POST as replyPost } from '@/app/api/products/[key]/annotations/[annotationId]/replies/route';
import {
  DELETE as replyDelete,
  PATCH as replyPatch,
} from '@/app/api/products/[key]/annotations/replies/[replyId]/route';
import { PATCH as sharePatch } from '@/app/api/products/[key]/versions/[version]/share/route';
import { AnnotationServiceError } from '@/lib/server/annotation-service';
import { fail } from '@/lib/api';

describe('product annotations workspace API routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveScopeMock.mockResolvedValue({
      scope: { actorId: 'owner-1', targetUserId: 'owner-1', isImpersonating: false },
      user: { id: 'owner-1', name: 'Owner', email: 'owner@example.com', role: 'user' },
      response: null,
    });
    listProductAnnotationsMock.mockResolvedValue({
      product: { id: 1, key: 'crm', name: 'CRM', description: null },
      versions: [],
      selectedVersion: null,
      isReadOnlyArchive: false,
      stats: { total: 0, open: 0, resolved: 0, ownerNote: 0, pageCount: 0, replyCount: 0 },
      pagePaths: [],
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    batchUpdateProductAnnotationsMock.mockResolvedValue({ action: 'resolve', affectedCount: 2 });
    exportProductAnnotationsMarkdownMock.mockResolvedValue({
      markdown: '# CRM (crm) · v1.0.0 批注清单\n',
      filename: 'crm-v1.0.0-annotations.md',
      count: 1,
    });
    updateProductAnnotationMock.mockResolvedValue({ id: 'ann-1', number: 5, status: 'resolved' });
    deleteProductAnnotationMock.mockResolvedValue(undefined);
    createProductAnnotationReplyMock.mockResolvedValue({ id: 'reply-1', content: 'hi' });
    updateProductReplyMock.mockResolvedValue({ id: 'reply-1', content: 'edited' });
    deleteProductReplyMock.mockResolvedValue(undefined);
    updateVersionShareSettingsMock.mockResolvedValue({
      version: 'v1.0.0',
      shareToken: 'tok-1',
      allowComments: false,
    });
  });

  test('propagates auth response from resolveApiAccessScope', async () => {
    resolveScopeMock.mockResolvedValue({
      scope: null,
      user: null,
      response: fail('Unauthorized', 401),
    });

    const response = await listGet(new Request('http://localhost/api/products/crm/annotations'), {
      params: Promise.resolve({ key: 'crm' }),
    });

    expect(response.status).toBe(401);
    expect(listProductAnnotationsMock).not.toHaveBeenCalled();
  });

  test('GET lists annotations with parsed query parameters', async () => {
    const response = await listGet(
      new Request(
        'http://localhost/api/products/crm/annotations?v=v1.0.0&status=open&kind=comment&category=bug&pagePath=/home&q=%235&sort=most_replied&page=2&pageSize=10',
      ),
      { params: Promise.resolve({ key: 'crm' }) },
    );

    expect(response.status).toBe(200);
    expect(listProductAnnotationsMock).toHaveBeenCalledWith(
      'owner-1',
      'crm',
      { userId: 'owner-1', isOwner: true, isAdmin: false, guestTokenHash: null },
      {
        version: 'v1.0.0',
        status: 'open',
        kind: 'comment',
        category: 'bug',
        pagePath: '/home',
        q: '#5',
        sort: 'most_replied',
        page: '2',
        pageSize: '10',
      },
    );
  });

  test('GET export returns Markdown attachment with safe headers', async () => {
    const response = await exportGet(
      new Request('http://localhost/api/products/crm/annotations/export?v=v1.0.0&locale=en&status=open'),
      { params: Promise.resolve({ key: 'crm' }) },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="crm-v1.0.0-annotations.md"',
    );
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.text()).resolves.toContain('# CRM (crm) · v1.0.0');
  });

  test('maps AnnotationServiceError statuses on offline mutations', async () => {
    batchUpdateProductAnnotationsMock.mockRejectedValue(
      new AnnotationServiceError('Offline versions are read-only', 400),
    );

    const response = await batchPost(
      new Request('http://localhost/api/products/crm/annotations/batch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ version: 'v0.9.0', action: 'delete', ids: ['ann-1'] }),
      }),
      { params: Promise.resolve({ key: 'crm' }) },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      message: 'Offline versions are read-only',
    });
    expect(recordAuditLogMock).not.toHaveBeenCalled();
  });

  test('records AdminAuditLog on all impersonated mutations', async () => {
    resolveScopeMock.mockResolvedValue({
      scope: { actorId: 'admin-1', targetUserId: 'user-2', isImpersonating: true },
      user: { id: 'admin-1', name: 'Admin', email: 'admin@example.com', role: 'admin' },
      response: null,
    });

    await batchPost(
      new Request('http://localhost/api/products/crm/annotations/batch?asUserId=user-2', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ version: 'v1.0.0', action: 'resolve', ids: ['ann-1', 'ann-2'] }),
      }),
      { params: Promise.resolve({ key: 'crm' }) },
    );
    await annotationPatch(
      new Request('http://localhost/api/products/crm/annotations/ann-1?asUserId=user-2', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'resolved' }),
      }),
      { params: Promise.resolve({ key: 'crm', annotationId: 'ann-1' }) },
    );
    await annotationDelete(
      new Request('http://localhost/api/products/crm/annotations/ann-1?asUserId=user-2', {
        method: 'DELETE',
      }),
      { params: Promise.resolve({ key: 'crm', annotationId: 'ann-1' }) },
    );
    await replyPost(
      new Request('http://localhost/api/products/crm/annotations/ann-1/replies?asUserId=user-2', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: 'reply' }),
      }),
      { params: Promise.resolve({ key: 'crm', annotationId: 'ann-1' }) },
    );
    await replyPatch(
      new Request('http://localhost/api/products/crm/annotations/replies/reply-1?asUserId=user-2', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: 'edited' }),
      }),
      { params: Promise.resolve({ key: 'crm', replyId: 'reply-1' }) },
    );
    await replyDelete(
      new Request('http://localhost/api/products/crm/annotations/replies/reply-1?asUserId=user-2', {
        method: 'DELETE',
      }),
      { params: Promise.resolve({ key: 'crm', replyId: 'reply-1' }) },
    );
    await sharePatch(
      new Request('http://localhost/api/products/crm/versions/v1.0.0/share?asUserId=user-2', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ allowComments: false }),
      }),
      { params: Promise.resolve({ key: 'crm', version: 'v1.0.0' }) },
    );

    const actions = recordAuditLogMock.mock.calls.map(([entry]) => entry.action);
    expect(actions).toEqual([
      'annotation.batch',
      'annotation.update',
      'annotation.delete',
      'annotation.reply.create',
      'annotation.reply.update',
      'annotation.reply.delete',
      'version.share.update',
    ]);
  });
});
