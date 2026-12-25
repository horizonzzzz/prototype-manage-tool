import { afterEach, describe, expect, test, vi } from 'vitest';
import { ApiClientError, fetchJson, isApiClientError, parseApiResponseText, withScopeUserId } from '@/lib/ui/api-client';

describe('api-client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('throws an ApiClientError with status and message for non-2xx responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        json: async () => ({
          success: false,
          message: 'Product not found',
        }),
      }),
    );

    await expect(fetchJson('/api/products/crm')).rejects.toMatchObject({
      name: 'ApiClientError',
      message: 'Product not found',
      status: 404,
    });
  });

  test('throws an ApiClientError when the response payload marks the request unsuccessful', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          success: false,
          message: 'Build jobs unavailable',
        }),
      }),
    );

    await expect(fetchJson('/api/products/crm/build-jobs')).rejects.toMatchObject({
      name: 'ApiClientError',
      message: 'Build jobs unavailable',
      status: 200,
    });
  });

  test('identifies ApiClientError instances reliably', () => {
    expect(isApiClientError(new ApiClientError('failed', 500))).toBe(true);
    expect(isApiClientError(new Error('failed'))).toBe(false);
  });

  test('appends an encoded asUserId scope query parameter when scopeUserId is provided', () => {
    expect(withScopeUserId('/api/products', 'user-1')).toBe('/api/products?asUserId=user-1');
    expect(withScopeUserId('/api/products?x=1', 'user 1/a')).toBe('/api/products?x=1&asUserId=user%201%2Fa');
  });

  test('returns the original url when scopeUserId is absent', () => {
    expect(withScopeUserId('/api/products')).toBe('/api/products');
  });
  test('maps non-JSON gateway responses to ApiClientError codes with their HTTP status', async () => {
    const cases = [
      [413, 'payload_too_large'],
      [502, 'bad_gateway'],
      [503, 'service_unavailable'],
      [504, 'gateway_timeout'],
    ] as const;

    for (const [status, code] of cases) {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: false,
          status,
          text: async () => '<html><body>gateway error</body></html>',
        }),
      );

      await expect(fetchJson('/api/products')).rejects.toMatchObject({
        name: 'ApiClientError',
        status,
        code,
      });
    }
  });

  test('reports invalid JSON success responses with the invalid_json code', () => {
    expect(() => parseApiResponseText('<html>not json</html>', 200)).toThrowError(
      expect.objectContaining({ name: 'ApiClientError', status: 200, code: 'invalid_json' }),
    );
  });
});
