import { beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getApiUserMock: vi.fn(),
  userFindUniqueMock: vi.fn(),
  productFindManyMock: vi.fn(),
  productCreateMock: vi.fn(),
  productFindFirstMock: vi.fn(),
  recordAdminAuditLogMock: vi.fn(),
  serializeProductListItemMock: vi.fn(),
  serializeProductDetailMock: vi.fn(),
  deleteProductMock: vi.fn(),
  getVersionDownloadabilityMapMock: vi.fn(),
  createUserMcpApiKeyMock: vi.fn(),
  listUserMcpApiKeysMock: vi.fn(),
  deleteUserMcpApiKeyMock: vi.fn(),
}));

vi.mock('@/lib/server/api-auth', () => ({
  getApiUser: mocks.getApiUserMock,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findUnique: mocks.userFindUniqueMock,
    },
    product: {
      findMany: mocks.productFindManyMock,
      create: mocks.productCreateMock,
      findFirst: mocks.productFindFirstMock,
    },
  },
}));

vi.mock('@/lib/server/admin-audit-log-service', () => ({
  recordAdminAuditLog: mocks.recordAdminAuditLogMock,
}));

vi.mock('@/lib/server/serializers', () => ({
  serializeProductListItem: mocks.serializeProductListItemMock,
  serializeProductDetail: mocks.serializeProductDetailMock,
}));

vi.mock('@/lib/server/upload-service', () => ({
  deleteProduct: mocks.deleteProductMock,
  getVersionDownloadabilityMap: mocks.getVersionDownloadabilityMapMock,
}));

vi.mock('@/lib/server/mcp-api-key-service', () => ({
  createUserMcpApiKey: mocks.createUserMcpApiKeyMock,
  listUserMcpApiKeys: mocks.listUserMcpApiKeysMock,
  deleteUserMcpApiKey: mocks.deleteUserMcpApiKeyMock,
}));

import { GET as GET_PRODUCTS, POST as POST_PRODUCT } from '@/app/api/products/route';
import { DELETE as DELETE_PRODUCT } from '@/app/api/products/[key]/route';
import { GET as GET_MCP_KEYS, POST as POST_MCP_KEY } from '@/app/api/mcp/keys/route';
import { DELETE as DELETE_MCP_KEY } from '@/app/api/mcp/keys/[id]/route';

const regularUser = { id: 'user-1', role: 'user', email: 'owner@example.com' };
const adminUser = { id: 'admin-1', role: 'admin', email: 'admin@example.com' };

describe('scoped api routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getApiUserMock.mockResolvedValue(regularUser);
    mocks.userFindUniqueMock.mockResolvedValue({ id: 'user-2' });
    mocks.serializeProductListItemMock.mockImplementation((product) => product);
    mocks.serializeProductDetailMock.mockImplementation((product) => product);
    mocks.getVersionDownloadabilityMapMock.mockResolvedValue({});
  });

  test('rejects regular users scoping to another user on reads and mutations', async () => {
    const listResponse = await GET_PRODUCTS(
      new Request('http://localhost/api/products?asUserId=user-2'),
    );
    expect(listResponse.status).toBe(403);
    expect(mocks.productFindManyMock).not.toHaveBeenCalled();

    const createKeyResponse = await POST_MCP_KEY(
      new Request('http://localhost/api/mcp/keys?asUserId=user-2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Scoped Key', productIds: [1] }),
      }),
    );
    expect(createKeyResponse.status).toBe(403);
    expect(mocks.createUserMcpApiKeyMock).not.toHaveBeenCalled();
  });

  test('returns 404 when an admin targets a missing user', async () => {
    mocks.getApiUserMock.mockResolvedValue(adminUser);
    mocks.userFindUniqueMock.mockResolvedValue(null);

    const response = await GET_PRODUCTS(
      new Request('http://localhost/api/products?asUserId=missing'),
    );
    expect(response.status).toBe(404);
  });

  test('lets an admin read another user products', async () => {
    mocks.getApiUserMock.mockResolvedValue(adminUser);
    mocks.productFindManyMock.mockResolvedValue([]);

    const response = await GET_PRODUCTS(
      new Request('http://localhost/api/products?asUserId=user-2'),
    );

    expect(response.status).toBe(200);
    expect(mocks.productFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ownerId: 'user-2' } }),
    );
    expect(mocks.recordAdminAuditLogMock).not.toHaveBeenCalled();
  });

  test('audits impersonated product mutations', async () => {
    mocks.getApiUserMock.mockResolvedValue(adminUser);
    mocks.productCreateMock.mockResolvedValue({
      id: 12,
      key: 'crm',
      name: 'CRM',
      description: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      versions: [],
    });

    const response = await POST_PRODUCT(
      new Request('http://localhost/api/products?asUserId=user-2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'crm', name: 'CRM' }),
      }),
    );

    expect(response.status).toBe(200);
    expect(mocks.productCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ ownerId: 'user-2' }) }),
    );
    expect(mocks.recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'admin-1',
        targetUserId: 'user-2',
        action: 'product.create',
        targetType: 'product',
        targetId: '12',
      }),
    );
  });

  test('audits impersonated product deletion', async () => {
    mocks.getApiUserMock.mockResolvedValue(adminUser);
    mocks.deleteProductMock.mockResolvedValue(undefined);

    const response = await DELETE_PRODUCT(
      new Request('http://localhost/api/products/crm?asUserId=user-2', { method: 'DELETE' }),
      { params: Promise.resolve({ key: 'crm' }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.deleteProductMock).toHaveBeenCalledWith('user-2', 'crm');
    expect(mocks.recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'admin-1',
        targetUserId: 'user-2',
        action: 'product.delete',
        targetType: 'product',
        targetId: 'crm',
      }),
    );
  });

  test('lets an admin manage another user mcp keys and audits mutations', async () => {
    mocks.getApiUserMock.mockResolvedValue(adminUser);
    mocks.listUserMcpApiKeysMock.mockResolvedValue([]);
    mocks.createUserMcpApiKeyMock.mockResolvedValue({
      id: 5,
      name: 'Scoped Key',
      token: 'token',
      tokenPreview: 'token',
      expiresAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      products: [],
    });
    mocks.deleteUserMcpApiKeyMock.mockResolvedValue(undefined);

    const listResponse = await GET_MCP_KEYS(
      new Request('http://localhost/api/mcp/keys?asUserId=user-2'),
    );
    expect(listResponse.status).toBe(200);
    expect(mocks.listUserMcpApiKeysMock).toHaveBeenCalledWith('user-2');

    const createResponse = await POST_MCP_KEY(
      new Request('http://localhost/api/mcp/keys?asUserId=user-2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Scoped Key', productIds: [1] }),
      }),
    );
    expect(createResponse.status).toBe(200);
    expect(mocks.createUserMcpApiKeyMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-2' }),
    );
    expect(mocks.recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'admin-1',
        targetUserId: 'user-2',
        action: 'mcp_key.create',
        targetType: 'mcp_api_key',
        targetId: '5',
      }),
    );

    const deleteResponse = await DELETE_MCP_KEY(
      new Request('http://localhost/api/mcp/keys/5?asUserId=user-2', { method: 'DELETE' }),
      { params: Promise.resolve({ id: '5' }) },
    );
    expect(deleteResponse.status).toBe(200);
    expect(mocks.deleteUserMcpApiKeyMock).toHaveBeenCalledWith('user-2', 5);
    expect(mocks.recordAdminAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'admin-1',
        targetUserId: 'user-2',
        action: 'mcp_key.delete',
        targetType: 'mcp_api_key',
        targetId: '5',
      }),
    );
  });

  test('does not audit or scope regular user mutations', async () => {
    mocks.productCreateMock.mockResolvedValue({
      id: 21,
      key: 'erp',
      name: 'ERP',
      description: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      versions: [],
    });

    const response = await POST_PRODUCT(
      new Request('http://localhost/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'erp', name: 'ERP' }),
      }),
    );

    expect(response.status).toBe(200);
    expect(mocks.productCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ ownerId: 'user-1' }) }),
    );
    expect(mocks.recordAdminAuditLogMock).not.toHaveBeenCalled();
  });
});
