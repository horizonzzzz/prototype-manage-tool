import { readProjectSource } from '@/tests/support/project-source';
import { describe, expect, test } from 'vitest';

import {
  BUILD_JOB_POLL_MAX_FAILURES,
  BUILD_JOB_POLL_MAX_INTERVAL_MS,
  isAbortError,
  isNonRetryablePollStatus,
  resolveBuildJobPollDelay,
} from '@/components/admin/hooks/use-product-detail';

const productDetailHookSource = readProjectSource('components/admin/hooks/use-product-detail.ts');

describe('product detail polling helpers', () => {
  test('applies exponential backoff with a capped delay', () => {
    expect(resolveBuildJobPollDelay(1)).toBe(1500);
    expect(resolveBuildJobPollDelay(2)).toBe(3000);
    expect(resolveBuildJobPollDelay(3)).toBe(6000);
    expect(resolveBuildJobPollDelay(4)).toBe(12000);
    expect(resolveBuildJobPollDelay(5)).toBe(BUILD_JOB_POLL_MAX_INTERVAL_MS);
    expect(resolveBuildJobPollDelay(0)).toBe(1500);
  });

  test('stops polling immediately on auth and not-found responses', () => {
    expect(isNonRetryablePollStatus(401)).toBe(true);
    expect(isNonRetryablePollStatus(403)).toBe(true);
    expect(isNonRetryablePollStatus(404)).toBe(true);
    expect(isNonRetryablePollStatus(500)).toBe(false);
    expect(isNonRetryablePollStatus(429)).toBe(false);
  });

  test('detects AbortError without depending on DOMException type identity', () => {
    expect(isAbortError({ name: 'AbortError' })).toBe(true);
    expect(isAbortError(new Error('aborted'))).toBe(false);
    expect(isAbortError(null)).toBe(false);
  });

  test('uses bounded retry attempts', () => {
    expect(BUILD_JOB_POLL_MAX_FAILURES).toBe(5);
  });
});

describe('product detail polling and race guards source', () => {
  test('replaces setInterval polling with recursive setTimeout and abort support', () => {
    expect(productDetailHookSource).not.toContain('setInterval');
    expect(productDetailHookSource).toContain('window.setTimeout');
    expect(productDetailHookSource).toContain('window.clearTimeout');
    expect(productDetailHookSource).toContain('AbortController');
    expect(productDetailHookSource).toContain('{ signal }');
  });

  test('guards async writes with request sequence and ignores aborts', () => {
    expect(productDetailHookSource).toContain('requestSeqRef');
    expect(productDetailHookSource).toContain('requestSeqRef.current !== requestSeq');
    expect(productDetailHookSource).toContain('isAbortError');
    expect(productDetailHookSource).toContain('clearProductContext()');
    expect(productDetailHookSource).toContain('pollError');
    expect(productDetailHookSource).toContain('isNonRetryablePollStatus');
  });

  test('keeps active job id in a ref for async syncJobs lookups', () => {
    expect(productDetailHookSource).toContain('activeJobIdRef');
    expect(productDetailHookSource).toContain('selectActiveBuildJob(nextJobs, activeJobIdRef.current)');
  });

  test('forwards failure count through schedulePoll so backoff and retry cap trigger', () => {
    expect(productDetailHookSource).toContain('function schedulePoll(delayMs: number, nextFailureCount = 0)');
    expect(productDetailHookSource).toContain('void pollOnce(nextFailureCount)');
    expect(productDetailHookSource).toContain('schedulePoll(resolveBuildJobPollDelay(nextFailureCount), nextFailureCount)');
  });
});
