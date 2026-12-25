import type { ApiResponse } from '@/lib/types';

export type ApiClientErrorCode =
  | 'payload_too_large'
  | 'bad_gateway'
  | 'service_unavailable'
  | 'gateway_timeout'
  | 'invalid_json'
  | 'http_error';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code?: ApiClientErrorCode;

  constructor(message: string, status: number, code?: ApiClientErrorCode) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

export function isApiClientError(error: unknown): error is ApiClientError {
  return error instanceof ApiClientError;
}

const GATEWAY_ERROR_MESSAGES: Partial<Record<ApiClientErrorCode, string>> = {
  payload_too_large: 'Request payload is too large',
  bad_gateway: 'Bad gateway',
  service_unavailable: 'Service unavailable',
  gateway_timeout: 'Gateway timeout',
};

function getGatewayErrorCode(status: number): ApiClientErrorCode | null {
  switch (status) {
    case 413:
      return 'payload_too_large';
    case 502:
      return 'bad_gateway';
    case 503:
      return 'service_unavailable';
    case 504:
      return 'gateway_timeout';
    default:
      return null;
  }
}

export function getApiClientErrorFallbackKey(code: ApiClientErrorCode | undefined): string | null {
  switch (code) {
    case 'payload_too_large':
      return 'apiErrors.payloadTooLarge';
    case 'bad_gateway':
      return 'apiErrors.badGateway';
    case 'service_unavailable':
      return 'apiErrors.serviceUnavailable';
    case 'gateway_timeout':
      return 'apiErrors.gatewayTimeout';
    case 'invalid_json':
      return 'apiErrors.invalidJson';
    default:
      return null;
  }
}

export function parseApiResponseText<T>(text: string, status: number): T {
  const httpFailed = status < 200 || status >= 300;
  let payload: ApiResponse<T> | null = null;

  try {
    const parsed: unknown = text ? JSON.parse(text) : null;
    if (parsed && typeof parsed === 'object' && typeof (parsed as { success?: unknown }).success === 'boolean') {
      payload = parsed as ApiResponse<T>;
    }
  } catch {
    // 非 JSON 响应（例如反向代理错误页）在下方转换为带状态码的 ApiClientError。
  }

  if (!payload) {
    const gatewayCode = getGatewayErrorCode(status);
    if (gatewayCode) {
      throw new ApiClientError(GATEWAY_ERROR_MESSAGES[gatewayCode] ?? 'Request failed', status, gatewayCode);
    }
    if (httpFailed) {
      throw new ApiClientError('Request failed', status, 'http_error');
    }
    throw new ApiClientError('Invalid JSON response', status, 'invalid_json');
  }

  if (httpFailed || !payload.success) {
    const gatewayCode = getGatewayErrorCode(status);
    throw new ApiClientError(payload.message || 'Request failed', status, gatewayCode ?? 'http_error');
  }

  return payload.data as T;
}

export function withScopeUserId(url: string, scopeUserId?: string): string {
  if (!scopeUserId) {
    return url;
  }

  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}asUserId=${encodeURIComponent(scopeUserId)}`;
}

export async function fetchJson<T>(input: RequestInfo, init?: RequestInit): Promise<T> {
  const response = await fetch(input, init);
  const text = typeof response.text === 'function' ? await response.text() : JSON.stringify(await response.json());
  return parseApiResponseText<T>(text, response.status);
}
