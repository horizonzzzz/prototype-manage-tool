'use client';

import { useEffect, useRef, useState } from 'react';

import type {
  BuildJobItem,
  BuildJobLogItem,
  BuildJobLogStep,
  BuildJobLogStreamEvent,
  BuildJobLogStreamStep,
  BuildJobStepItem,
  BuildJobStepKey,
} from '@/lib/types';
import { fetchJson, isApiClientError, withScopeUserId } from '@/lib/ui/api-client';
import {
  applyBuildJobLogStreamEvent,
  buildBuildJobLogStreamUrl,
  getBuildJobTerminalSessionKey,
  mergeBuildJobLogSnapshot,
  resolveBuildJobLogRequest,
  resolveActiveBuildJobLogRequest,
  type BuildJobLogUpdateMode,
} from '@/lib/ui/build-job-log';

export const BUILD_JOB_LOG_POLL_INTERVAL_MS = 1500;
export const BUILD_JOB_LOG_STREAM_MAX_ERRORS = 3;

export function parseBuildJobLogStreamEvent(data: string): BuildJobLogStreamEvent | null {
  try {
    const event = JSON.parse(data) as BuildJobLogStreamEvent | null;
    if (
      !event ||
      typeof event !== 'object' ||
      !['snapshot', 'chunk', 'status', 'heartbeat'].includes((event as { type?: unknown }).type as string)
    ) {
      return null;
    }
    return event;
  } catch {
    return null;
  }
}

type BuildJobLogSubscriptionOptions = {
  enabled: boolean;
  jobId: number | undefined;
  logStep: BuildJobLogStep | null;
  updateMode: BuildJobLogUpdateMode;
  scopeUserId?: string;
};

function useBuildJobLogSubscription({
  enabled,
  jobId,
  logStep,
  updateMode,
  scopeUserId,
}: BuildJobLogSubscriptionOptions): BuildJobLogItem | null {
  const [log, setLog] = useState<BuildJobLogItem | null>(null);
  const sessionKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || !jobId || !logStep) {
      setLog(null);
      sessionKeyRef.current = null;
      return;
    }

    const currentJobId = jobId;
    const currentLogStep = logStep;
    const currentSessionKey = getBuildJobTerminalSessionKey(currentJobId, currentLogStep);

    let cancelled = false;
    let timer: number | null = null;
    let eventSource: EventSource | null = null;

    if (sessionKeyRef.current !== currentSessionKey) {
      sessionKeyRef.current = currentSessionKey;
      setLog(null);
    }

    async function loadLog(): Promise<boolean> {
      try {
        const payload = await fetchJson<BuildJobLogItem>(
          withScopeUserId(`/api/build-jobs/${currentJobId}/logs?step=${currentLogStep}`, scopeUserId),
        );
        if (!cancelled) {
          setLog((current) => mergeBuildJobLogSnapshot(current, payload));
        }
        return true;
      } catch (error) {
        if (!cancelled) {
          setLog((current) =>
            current && current.step === currentLogStep
              ? current
              : { step: currentLogStep, content: '', exists: false, updatedAt: null },
          );
        }
        if (isApiClientError(error) && (error.status === 401 || error.status === 403 || error.status === 404)) {
          return false;
        }
        return true;
      }
    }

    function schedulePoll(delayMs: number): void {
      if (cancelled) {
        return;
      }
      timer = window.setTimeout(() => {
        timer = null;
        void pollOnce();
      }, delayMs);
    }

    async function pollOnce(): Promise<void> {
      if (cancelled) {
        return;
      }
      const shouldContinue = await loadLog();
      if (cancelled || !shouldContinue) {
        return;
      }
      schedulePoll(BUILD_JOB_LOG_POLL_INTERVAL_MS);
    }

    if (updateMode === 'stream' && typeof EventSource !== 'undefined') {
      const streamStep = currentLogStep as BuildJobLogStreamStep;

      async function connectStream(): Promise<void> {
        await loadLog();
        if (cancelled) {
          return;
        }

        const source = new EventSource(buildBuildJobLogStreamUrl(currentJobId, streamStep, scopeUserId));
        eventSource = source;
        let errorCount = 0;

        const handleStreamEvent = (messageEvent: MessageEvent<string>) => {
          if (cancelled || eventSource !== source) {
            return;
          }

          // 单条损坏事件直接忽略，不能中断后续日志流。
          const event = parseBuildJobLogStreamEvent(messageEvent.data);
          if (!event) {
            return;
          }

          errorCount = 0;
          setLog((current) => applyBuildJobLogStreamEvent(current, event));
          if (event.type === 'status' && event.done) {
            source.close();
            eventSource = null;
          }
        };

        source.addEventListener('snapshot', handleStreamEvent as EventListener);
        source.addEventListener('chunk', handleStreamEvent as EventListener);
        source.addEventListener('status', handleStreamEvent as EventListener);
        source.addEventListener('heartbeat', handleStreamEvent as EventListener);
        source.onerror = () => {
          if (cancelled || eventSource !== source) {
            return;
          }
          errorCount += 1;
          // 网关返回 4xx/5xx 或非 SSE 响应时 EventSource 会直接进入 CLOSED 且仅触发 1 次 onerror，必须立即降级。
          const isClosed = typeof EventSource !== 'undefined' && source.readyState === EventSource.CLOSED;
          if (isClosed || errorCount >= BUILD_JOB_LOG_STREAM_MAX_ERRORS) {
            source.close();
            eventSource = null;
            void pollOnce();
          }
        };
      }

      void connectStream();
    } else if (updateMode === 'poll') {
      void pollOnce();
    } else {
      void loadLog();
    }

    return () => {
      cancelled = true;
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      eventSource?.close();
      eventSource = null;
    };
  }, [enabled, jobId, logStep, updateMode, scopeUserId]);

  return log;
}

export function useActiveBuildJobLog(
  activeJobId: number | undefined,
  activeJob: BuildJobItem | null,
  selectedLogStepKey: BuildJobStepKey | null,
  scopeUserId?: string,
): BuildJobLogItem | null {
  const logRequest = resolveActiveBuildJobLogRequest(activeJob, selectedLogStepKey);
  const logStep = logRequest?.logStep ?? null;
  const updateMode: BuildJobLogUpdateMode = logRequest?.shouldStream
    ? 'stream'
    : logRequest?.shouldPoll
      ? 'poll'
      : 'once';

  return useBuildJobLogSubscription({
    enabled: Boolean(activeJobId && logStep),
    jobId: activeJobId,
    logStep,
    updateMode,
    scopeUserId,
  });
}

export function useHistoryBuildJobLog(
  historyDrawerOpen: boolean,
  historyActiveJob: BuildJobItem | null,
  historySelectedStep: BuildJobStepItem | null,
  scopeUserId?: string,
): BuildJobLogItem | null {
  const historyLogRequest = resolveBuildJobLogRequest(historyActiveJob, historySelectedStep?.key ?? null);

  return useBuildJobLogSubscription({
    enabled: historyDrawerOpen,
    jobId: historyActiveJob?.id,
    logStep: historyLogRequest?.logStep ?? null,
    updateMode: historyLogRequest?.updateMode ?? 'once',
    scopeUserId,
  });
}
