'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { getErrorMessage } from '@/lib/domain/error-message';
import type { BuildJobItem, ProductDetail } from '@/lib/types';
import { fetchJson, isApiClientError, withScopeUserId } from '@/lib/ui/api-client';
import { resolveProductDetailLoadFailure } from '@/lib/ui/product-detail-load-state';
import { selectActiveBuildJob } from '@/lib/ui/product-detail-view';

export const BUILD_JOB_POLL_INTERVAL_MS = 1500;
export const BUILD_JOB_POLL_MAX_INTERVAL_MS = 12000;
export const BUILD_JOB_POLL_MAX_FAILURES = 5;

export function resolveBuildJobPollDelay(attempt: number): number {
  const normalizedAttempt = Math.max(1, Math.floor(attempt));
  return Math.min(BUILD_JOB_POLL_INTERVAL_MS * 2 ** (normalizedAttempt - 1), BUILD_JOB_POLL_MAX_INTERVAL_MS);
}

export function isNonRetryablePollStatus(status: number): boolean {
  return status === 401 || status === 403 || status === 404;
}

export function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: string }).name === 'AbortError';
}

type UseProductDetailStateResult = {
  activeJob: BuildJobItem | null;
  activeJobId: number | undefined;
  jobs: BuildJobItem[];
  loadError: string | null;
  loading: boolean;
  pollError: string | null;
  productDetail: ProductDetail | null;
  productMissing: boolean;
  activateJob: (job: BuildJobItem) => void;
  refreshCurrent: () => Promise<void>;
};

export function useProductDetailState(
  productKey: string,
  loadErrorFallback = 'Failed to load product detail',
  scopeUserId?: string,
): UseProductDetailStateResult {
  const [productDetail, setProductDetail] = useState<ProductDetail | null>(null);
  const [jobs, setJobs] = useState<BuildJobItem[]>([]);
  const [activeJobId, setActiveJobId] = useState<number>();
  const [activeJob, setActiveJob] = useState<BuildJobItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const [productMissing, setProductMissing] = useState(false);

  const requestSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeJobIdRef = useRef<number | undefined>(activeJobId);

  function clearProductContext(): void {
    setProductDetail(null);
    setJobs([]);
    activeJobIdRef.current = undefined;
    setActiveJobId(undefined);
    setActiveJob(null);
    setLoadError(null);
    setPollError(null);
    setProductMissing(false);
  }

  function syncJobs(nextJobs: BuildJobItem[]): void {
    setJobs(nextJobs);
    const nextActive = selectActiveBuildJob(nextJobs, activeJobIdRef.current);

    activeJobIdRef.current = nextActive?.id;
    setActiveJobId(nextActive?.id);
    setActiveJob(nextActive ?? null);
  }

  function handleLoadFailure(error: unknown, requestSeq: number) {
    const { message, productMissing: missing } = resolveProductDetailLoadFailure(error, loadErrorFallback);

    // 被新请求覆盖的旧请求不能再写入错误状态。
    if (requestSeqRef.current !== requestSeq) {
      return { message, productMissing: missing };
    }

    if (missing) {
      setProductDetail(null);
      syncJobs([]);
      setLoadError(null);
      setProductMissing(true);
      return { message, productMissing: missing };
    }

    setLoadError(message);
    setProductMissing(false);
    return { message, productMissing: missing };
  }

  async function loadProductDetail(targetProductKey: string, requestSeq: number, signal: AbortSignal): Promise<void> {
    if (requestSeqRef.current !== requestSeq) {
      return;
    }

    setLoading(true);
    setLoadError(null);

    try {
      const detail = await fetchJson<ProductDetail>(withScopeUserId(`/api/products/${targetProductKey}`, scopeUserId), {
        signal,
      });
      if (requestSeqRef.current !== requestSeq) {
        return;
      }

      const buildJobs = await fetchJson<BuildJobItem[]>(
        withScopeUserId(`/api/products/${targetProductKey}/build-jobs`, scopeUserId),
        { signal },
      );
      if (requestSeqRef.current !== requestSeq) {
        return;
      }

      setProductDetail(detail);
      syncJobs(buildJobs);
      setProductMissing(false);
      setPollError(null);
    } finally {
      if (requestSeqRef.current === requestSeq) {
        setLoading(false);
      }
    }
  }

  function beginProductDetailRequest(): { requestSeq: number; signal: AbortSignal } {
    abortControllerRef.current?.abort();
    const requestSeq = ++requestSeqRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    return { requestSeq, signal: controller.signal };
  }

  async function refreshCurrent(): Promise<void> {
    if (!productKey) {
      return;
    }

    const { requestSeq, signal } = beginProductDetailRequest();
    try {
      await loadProductDetail(productKey, requestSeq, signal);
    } catch (error) {
      if (isAbortError(error) || requestSeqRef.current !== requestSeq) {
        return;
      }
      handleLoadFailure(error, requestSeq);
      throw error;
    }
  }

  function activateJob(job: BuildJobItem): void {
    activeJobIdRef.current = job.id;
    setActiveJobId(job.id);
    setActiveJob(job);
  }

  useEffect(() => {
    abortControllerRef.current?.abort();
    const requestSeq = ++requestSeqRef.current;

    if (!productKey) {
      abortControllerRef.current = null;
      clearProductContext();
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    clearProductContext();

    void loadProductDetail(productKey, requestSeq, controller.signal).catch((error) => {
      if (isAbortError(error) || requestSeqRef.current !== requestSeq) {
        return;
      }

      const failure = handleLoadFailure(error, requestSeq);
      if (!failure.productMissing) {
        toast.error(failure.message);
      }
    });

    return () => {
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadErrorFallback, productKey, scopeUserId]);

  useEffect(() => {
    if (!activeJobId) {
      return;
    }

    const currentJobId = activeJobId;
    let cancelled = false;
    let timer: number | null = null;
    let pollController: AbortController | null = null;

    function schedulePoll(delayMs: number, nextFailureCount = 0): void {
      if (cancelled) {
        return;
      }
      timer = window.setTimeout(() => {
        timer = null;
        void pollOnce(nextFailureCount);
      }, delayMs);
    }

    async function refreshAfterJobFinished(targetProductKey: string): Promise<void> {
      const { requestSeq, signal } = beginProductDetailRequest();
      try {
        await loadProductDetail(targetProductKey, requestSeq, signal);
      } catch (error) {
        if (isAbortError(error) || requestSeqRef.current !== requestSeq) {
          return;
        }
        const failure = handleLoadFailure(error, requestSeq);
        if (!failure.productMissing) {
          toast.error(failure.message);
        }
      }
    }

    async function pollOnce(failureCount = 0): Promise<void> {
      if (cancelled) {
        return;
      }

      pollController = new AbortController();
      try {
        const job = await fetchJson<BuildJobItem>(withScopeUserId(`/api/build-jobs/${currentJobId}`, scopeUserId), {
          signal: pollController.signal,
        });
        if (cancelled) {
          return;
        }

        setPollError(null);
        setActiveJob(job);
        if (activeJobIdRef.current === job.id) {
          activeJobIdRef.current = job.id;
        }
        setJobs((current) => current.map((item) => (item.id === job.id ? job : item)));

        if (!['queued', 'running'].includes(job.status)) {
          if (productKey === job.productKey) {
            await refreshAfterJobFinished(job.productKey);
          }
          return;
        }

        schedulePoll(BUILD_JOB_POLL_INTERVAL_MS);
      } catch (error) {
        if (cancelled || isAbortError(error)) {
          return;
        }

        const nextFailureCount = failureCount + 1;
        const message = getErrorMessage(error, loadErrorFallback);
        if (isApiClientError(error) && isNonRetryablePollStatus(error.status)) {
          setPollError(message);
          return;
        }

        if (nextFailureCount >= BUILD_JOB_POLL_MAX_FAILURES) {
          setPollError(message);
          return;
        }

        schedulePoll(resolveBuildJobPollDelay(nextFailureCount), nextFailureCount);
      }
    }

    void pollOnce();

    return () => {
      cancelled = true;
      pollController?.abort();
      if (timer !== null) {
        window.clearTimeout(timer);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJobId, productKey, scopeUserId]);

  return {
    activeJob,
    activeJobId,
    jobs,
    loadError,
    loading,
    pollError,
    productDetail,
    productMissing,
    activateJob,
    refreshCurrent,
  };
}
