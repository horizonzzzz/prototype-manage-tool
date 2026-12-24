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

  const { startSourceIndexBackfillLoop } = await import('@/lib/server/source-index-queue');
  startSourceIndexBackfillLoop();
}
