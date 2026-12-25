function registerProcessCleanupHooks() {
  const globalState = globalThis as typeof globalThis & {
    __pmtProcessCleanupHooksRegistered?: boolean;
  };
  if (globalState.__pmtProcessCleanupHooksRegistered) {
    return;
  }

  globalState.__pmtProcessCleanupHooksRegistered = true;
  const cleanup = () => {
    void import('@/lib/server/build-job-service')
      .then(({ cleanupActiveBuildChildProcesses }) => {
        cleanupActiveBuildChildProcesses();
      })
      .catch(() => {});
  };

  process.once('SIGTERM', cleanup);
  process.once('SIGINT', cleanup);
}

export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') {
    return;
  }

  try {
    const { bootstrapEnvAdmin } = await import('@/lib/server/admin-bootstrap');
    await bootstrapEnvAdmin();
  } catch (error) {
    console.error('[admin-bootstrap] failed', error);
  }

  try {
    const { recoverInterruptedBuildJobs } = await import('@/lib/server/build-job-service');
    await recoverInterruptedBuildJobs();
  } catch (error) {
    console.error('[build-jobs] failed to recover interrupted jobs', error);
  }

  try {
    const { recoverStuckSourceIndexes } = await import('@/lib/server/source-index-queue');
    await recoverStuckSourceIndexes();
  } catch (error) {
    console.error('[source-index] failed to recover stuck indexes', error);
  }

  registerProcessCleanupHooks();

  const { startSourceIndexBackfillLoop } = await import('@/lib/server/source-index-queue');
  startSourceIndexBackfillLoop();
}
