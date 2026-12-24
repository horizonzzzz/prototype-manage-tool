import { describe, expect, test } from 'vitest';

import { buildBuildJobLogStreamUrl } from '@/lib/ui/build-job-log';

describe('build job log stream urls', () => {
  test('builds the stream url without scope when no scopeUserId is provided', () => {
    expect(buildBuildJobLogStreamUrl(12, 'install')).toBe('/api/build-jobs/12/logs/stream?step=install');
  });

  test('appends the scope user id query parameter when provided', () => {
    expect(buildBuildJobLogStreamUrl(12, 'build', 'user-1')).toBe('/api/build-jobs/12/logs/stream?step=build&asUserId=user-1');
  });
});
