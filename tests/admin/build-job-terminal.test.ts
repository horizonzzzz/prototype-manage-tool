import { readProjectSource } from '@/tests/support/project-source';
import { describe, expect, test } from 'vitest';

const terminalSource = readProjectSource('components/build-job-terminal.tsx');

describe('BuildJobTerminal source', () => {
  test('writes the latest props after async xterm modules resolve', () => {
    expect(terminalSource).toContain('latestPropsRef');
    expect(terminalSource).toContain('latestPropsRef.current');
    expect(terminalSource).toContain('latestProps.content');
    expect(terminalSource).toContain('latestProps.sessionKey');
  });

  test('tracks host size changes and cleans up safely', () => {
    expect(terminalSource).toContain('ResizeObserver');
    expect(terminalSource).toContain('resizeObserver?.disconnect()');
    expect(terminalSource).toContain("window.addEventListener('resize'");
    expect(terminalSource).toContain('.catch(');
  });
});
