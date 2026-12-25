import {
  ANNOTATION_CATEGORIES,
  ANNOTATION_KINDS,
  ANNOTATION_STATUSES,
  type AnnotationCategory,
  type AnnotationKind,
  type AnnotationStatus,
} from '@/lib/domain/annotation';
import type {
  AnnotationItem,
  AnnotationManagementSort,
  AnnotationReplyItem,
  BatchAnnotationAction,
  BatchAnnotationActionResponse,
  ProductAnnotationsManagementResponse,
  UpdateVersionShareSettingsResponse,
} from '@/lib/types';
import { ApiClientError, fetchJson } from '@/lib/ui/api-client';

export const ANNOTATION_MANAGEMENT_PAGE_SIZE = 20;

export const ANNOTATION_MANAGEMENT_SORTS: readonly AnnotationManagementSort[] = [
  'newest',
  'updated',
  'number_asc',
  'most_replied',
];

export type AnnotationManagementStatusFilter = 'all' | AnnotationStatus;
export type AnnotationManagementKindFilter = 'all' | AnnotationKind;
export type AnnotationManagementCategoryFilter = 'all' | AnnotationCategory;

export type AnnotationManagementQueryState = {
  v: string;
  status: AnnotationManagementStatusFilter;
  kind: AnnotationManagementKindFilter;
  category: AnnotationManagementCategoryFilter;
  pagePath: string;
  q: string;
  sort: AnnotationManagementSort;
  page: number;
};

export const DEFAULT_ANNOTATION_MANAGEMENT_QUERY: AnnotationManagementQueryState = {
  v: '',
  status: 'all',
  kind: 'all',
  category: 'all',
  pagePath: '',
  q: '',
  sort: 'newest',
  page: 1,
};

function takeFirst(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

const VALID_STATUS_FILTERS = new Set<string>(['all', ...ANNOTATION_STATUSES]);
const VALID_KIND_FILTERS = new Set<string>(['all', ...ANNOTATION_KINDS]);
const VALID_CATEGORY_FILTERS = new Set<string>(['all', ...ANNOTATION_CATEGORIES]);
const VALID_SORTS = new Set<string>(ANNOTATION_MANAGEMENT_SORTS);

export function parseAnnotationManagementQuery(
  input: Record<string, string | string[] | undefined>,
): AnnotationManagementQueryState {
  const rawVersion = (takeFirst(input.v) ?? takeFirst(input.version) ?? '').trim();
  const rawStatus = (takeFirst(input.status) ?? '').trim();
  const rawKind = (takeFirst(input.kind) ?? '').trim();
  const rawCategory = (takeFirst(input.category) ?? '').trim();
  const rawPagePath = (takeFirst(input.pagePath) ?? '').trim();
  const rawQ = takeFirst(input.q) ?? '';
  const rawSort = (takeFirst(input.sort) ?? '').trim();
  const rawPage = Number.parseInt(takeFirst(input.page) ?? '1', 10);

  return {
    v: rawVersion,
    status: VALID_STATUS_FILTERS.has(rawStatus) ? (rawStatus as AnnotationManagementStatusFilter) : 'all',
    kind: VALID_KIND_FILTERS.has(rawKind) ? (rawKind as AnnotationManagementKindFilter) : 'all',
    category: VALID_CATEGORY_FILTERS.has(rawCategory)
      ? (rawCategory as AnnotationManagementCategoryFilter)
      : 'all',
    pagePath: rawPagePath === 'all' ? '' : rawPagePath,
    q: rawQ,
    sort: VALID_SORTS.has(rawSort) ? (rawSort as AnnotationManagementSort) : 'newest',
    page: Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1,
  };
}

export function buildAnnotationManagementSearchParams(
  state: AnnotationManagementQueryState,
  options?: {
    includePage?: boolean;
    includePageSize?: boolean;
    includeDefaultStatus?: boolean;
    locale?: string;
  },
): URLSearchParams {
  const params = new URLSearchParams();
  const trimmedVersion = state.v.trim();
  const trimmedQuery = state.q.trim();
  const trimmedPagePath = state.pagePath.trim();

  if (trimmedVersion) {
    params.set('v', trimmedVersion);
  }
  if (options?.includeDefaultStatus || state.status !== 'all') {
    params.set('status', state.status);
  }
  if (state.kind !== 'all') {
    params.set('kind', state.kind);
  }
  if (state.category !== 'all') {
    params.set('category', state.category);
  }
  if (trimmedPagePath && trimmedPagePath !== 'all') {
    params.set('pagePath', trimmedPagePath);
  }
  if (trimmedQuery) {
    params.set('q', trimmedQuery);
  }
  if (state.sort !== 'newest') {
    params.set('sort', state.sort);
  }
  if (options?.includePage !== false && state.page > 1) {
    params.set('page', String(state.page));
  }
  if (options?.includePageSize) {
    params.set('pageSize', String(ANNOTATION_MANAGEMENT_PAGE_SIZE));
  }
  if (options?.locale) {
    params.set('locale', options.locale);
  }

  return params;
}

export function buildAnnotationManagementHref(
  productKey: string,
  state: AnnotationManagementQueryState,
): string {
  const params = buildAnnotationManagementSearchParams(state, { includePage: true });
  const query = params.toString();
  const basePath = `/preview/${encodeURIComponent(productKey)}/annotations`;
  return query ? `${basePath}?${query}` : basePath;
}

export function buildLocateInPrototypeHref(
  productKey: string,
  version: string,
  annotationId: string,
): string {
  return `/preview/${encodeURIComponent(productKey)}?v=${encodeURIComponent(version)}&annotationId=${encodeURIComponent(annotationId)}`;
}

export function buildViewPrototypeHref(productKey: string, version: string): string {
  return `/preview/${encodeURIComponent(productKey)}?v=${encodeURIComponent(version)}`;
}

export function hasActiveAnnotationFilters(state: AnnotationManagementQueryState): boolean {
  return (
    state.status !== 'all' ||
    state.kind !== 'all' ||
    state.category !== 'all' ||
    Boolean(state.pagePath.trim()) ||
    Boolean(state.q.trim()) ||
    state.sort !== 'newest'
  );
}

export function computeResolutionRate(resolved: number, total: number): number {
  if (!Number.isFinite(resolved) || !Number.isFinite(total) || total <= 0) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round((resolved / total) * 100)));
}

export function parseContentDispositionFilename(header: string | null, fallback: string): string {
  if (!header) {
    return fallback;
  }

  const utf8Match = header.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      const decoded = decodeURIComponent(utf8Match[1].trim().replace(/^"(.*)"$/, '$1'));
      if (decoded) {
        return decoded;
      }
    } catch {
      // 忽略无效的百分号编码，继续尝试普通 filename 参数。
    }
  }

  const plainMatch = header.match(/filename\s*=\s*(?:"([^"]+)"|([^;\s]+))/i);
  const candidate = (plainMatch?.[1] ?? plainMatch?.[2] ?? '').trim();
  return candidate || fallback;
}

export async function fetchProductAnnotations(
  productKey: string,
  state: AnnotationManagementQueryState,
  signal?: AbortSignal,
): Promise<ProductAnnotationsManagementResponse> {
  const params = buildAnnotationManagementSearchParams(state, {
    includePage: true,
    includePageSize: true,
    includeDefaultStatus: true,
  });
  return fetchJson<ProductAnnotationsManagementResponse>(
    `/api/products/${encodeURIComponent(productKey)}/annotations?${params.toString()}`,
    { signal },
  );
}

export async function runBatchAnnotationAction(
  productKey: string,
  payload: {
    version: string;
    action: BatchAnnotationAction;
    ids: string[];
  },
): Promise<BatchAnnotationActionResponse> {
  return fetchJson<BatchAnnotationActionResponse>(
    `/api/products/${encodeURIComponent(productKey)}/annotations/batch`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export function buildAnnotationsExportUrl(
  productKey: string,
  state: AnnotationManagementQueryState,
  locale: string,
): string {
  const params = buildAnnotationManagementSearchParams(state, {
    includePage: false,
    includePageSize: false,
    includeDefaultStatus: true,
    locale,
  });
  return `/api/products/${encodeURIComponent(productKey)}/annotations/export?${params.toString()}`;
}

export async function exportProductAnnotationsMarkdown(
  productKey: string,
  state: AnnotationManagementQueryState,
  locale: string,
): Promise<{ filename: string }> {
  const url = buildAnnotationsExportUrl(productKey, state, locale);
  const response = await fetch(url);

  if (!response.ok) {
    let message = 'Export failed';
    try {
      const text = await response.text();
      if (text) {
        const parsed = JSON.parse(text) as { message?: unknown };
        if (typeof parsed.message === 'string' && parsed.message.trim()) {
          message = parsed.message;
        }
      }
    } catch {
      // 保留默认错误信息。
    }
    throw new ApiClientError(message, response.status, 'http_error');
  }

  const blob = await response.blob();
  const fallbackName = `${productKey}-${state.v || 'annotations'}-annotations.md`;
  const filename = parseContentDispositionFilename(response.headers.get('content-disposition'), fallbackName);

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);

  return { filename };
}

export async function updateManagedAnnotation(
  productKey: string,
  annotationId: string,
  body: {
    content?: string;
    category?: AnnotationCategory;
    kind?: AnnotationKind;
    status?: AnnotationStatus;
  },
): Promise<AnnotationItem> {
  return fetchJson<AnnotationItem>(
    `/api/products/${encodeURIComponent(productKey)}/annotations/${encodeURIComponent(annotationId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
}

export async function deleteManagedAnnotation(
  productKey: string,
  annotationId: string,
): Promise<{ id: string }> {
  return fetchJson<{ id: string }>(
    `/api/products/${encodeURIComponent(productKey)}/annotations/${encodeURIComponent(annotationId)}`,
    {
      method: 'DELETE',
    },
  );
}

export async function createManagedAnnotationReply(
  productKey: string,
  annotationId: string,
  body: { content: string },
): Promise<AnnotationReplyItem> {
  return fetchJson<AnnotationReplyItem>(
    `/api/products/${encodeURIComponent(productKey)}/annotations/${encodeURIComponent(annotationId)}/replies`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
}

export async function updateManagedAnnotationReply(
  productKey: string,
  replyId: string,
  body: { content: string },
): Promise<AnnotationReplyItem> {
  return fetchJson<AnnotationReplyItem>(
    `/api/products/${encodeURIComponent(productKey)}/annotations/replies/${encodeURIComponent(replyId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
}

export async function deleteManagedAnnotationReply(
  productKey: string,
  replyId: string,
): Promise<{ id: string }> {
  return fetchJson<{ id: string }>(
    `/api/products/${encodeURIComponent(productKey)}/annotations/replies/${encodeURIComponent(replyId)}`,
    {
      method: 'DELETE',
    },
  );
}

export async function updateVersionShareSettings(
  productKey: string,
  version: string,
  body: { allowComments: boolean },
): Promise<UpdateVersionShareSettingsResponse> {
  return fetchJson<UpdateVersionShareSettingsResponse>(
    `/api/products/${encodeURIComponent(productKey)}/versions/${encodeURIComponent(version)}/share`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
}
