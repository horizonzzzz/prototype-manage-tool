import { readProjectSource } from '@/tests/support/project-source';
import { describe, expect, test } from 'vitest';

import {
  BUILD_JOB_LOG_POLL_INTERVAL_MS,
  BUILD_JOB_LOG_STREAM_MAX_ERRORS,
  parseBuildJobLogStreamEvent,
} from '@/components/admin/hooks/use-build-job-log';

const buildJobLogHookSource = readProjectSource('components/admin/hooks/use-build-job-log.ts');

describe('build job log stream event parsing', () => {
  test('parses valid stream events', () => {
    expect(parseBuildJobLogStreamEvent('{"type":"heartbeat","step":"build","updatedAt":null}')).toEqual({
      type: 'heartbeat',
      step: 'build',
      updatedAt: null,
    });
    expect(parseBuildJobLogStreamEvent('{"type":"chunk","step":"build","chunk":"ok\\n","updatedAt":"t"}')).toMatchObject({
      type: 'chunk',
      chunk: 'ok\n',
    });
  });

  test('ignores malformed or non-object payloads', () => {
    expect(parseBuildJobLogStreamEvent('{broken')).toBeNull();
    expect(parseBuildJobLogStreamEvent('')).toBeNull();
    expect(parseBuildJobLogStreamEvent('null')).toBeNull();
    expect(parseBuildJobLogStreamEvent('"text"')).toBeNull();
    expect(parseBuildJobLogStreamEvent('{}')).toBeNull();
    expect(parseBuildJobLogStreamEvent('{"type":"unknown"}')).toBeNull();
  });

  test('exposes polling and stream fallback constants', () => {
    expect(BUILD_JOB_LOG_POLL_INTERVAL_MS).toBe(1500);
    expect(BUILD_JOB_LOG_STREAM_MAX_ERRORS).toBe(3);
  });
});

describe('build job log subscription source', () => {
  test('shares one subscription hook across active and history logs', () => {
    expect(buildJobLogHookSource).toContain('function useBuildJobLogSubscription');
    expect(buildJobLogHookSource.match(/useBuildJobLogSubscription\(/g)?.length).toBeGreaterThanOrEqual(3);
  });

  test('protects JSON parsing and degrades to polling on closed or repeated stream errors', () => {
    expect(buildJobLogHookSource).toContain('parseBuildJobLogStreamEvent(messageEvent.data)');
    expect(buildJobLogHookSource).toContain('source.onerror');
    expect(buildJobLogHookSource).toContain('EventSource.CLOSED');
    expect(buildJobLogHookSource).toContain('BUILD_JOB_LOG_STREAM_MAX_ERRORS');
    expect(buildJobLogHookSource).toContain('source.close()');
    expect(buildJobLogHookSource).toContain('window.clearTimeout');
    expect(buildJobLogHookSource).not.toContain('setInterval');
    expect(buildJobLogHookSource).toContain('isApiClientError(error)');
  });
});
