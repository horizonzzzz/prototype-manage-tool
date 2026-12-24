import { projectFileExists, readProjectSource } from '@/tests/support/project-source';
import { describe, expect, test } from 'vitest';

const globalStyles = readProjectSource('app/globals.css');
const agentsDoc = readProjectSource('AGENTS.md');
const alertSource = readProjectSource('components/ui/alert.tsx');
const badgeSource = readProjectSource('components/ui/badge.tsx');

const standardizedPages = [
  'components/admin/panels/admin-product-list.tsx',
  'components/admin/panels/version-management-panel.tsx',
  'components/admin/panels/version-list-content.tsx',
  'components/admin-dashboard.tsx',
  'components/admin/dialogs/build-history-drawer.tsx',
  'components/admin/forms/form-field.tsx',
  'components/build-job-step-list.tsx',
  'components/file-dropzone.tsx',
  'components/system/system-users-page.tsx',
  'components/system/system-audit-logs-page.tsx',
  'components/system/system-user-detail-page.tsx',
  'components/settings/mcp-keys-settings.tsx',
  'components/settings/profile-settings.tsx',
  'components/preview/preview-product-list.tsx',
  'components/preview/preview-product-card.tsx',
  'components/preview/preview-empty-state.tsx',
] as const;

describe('design system guardrails', () => {
  test('publishes DESIGN.md and registers it in AGENTS.md', () => {
    expect(projectFileExists('DESIGN.md')).toBe(true);
    expect(agentsDoc).toContain('DESIGN.md');
    expect(agentsDoc).toContain('components/patterns');
  });

  test('defines Geist radius, mono font, and low-saturation semantic status tokens', () => {
    expect(globalStyles).toContain('--radius: 0.375rem;');
    expect(globalStyles).toContain('--font-mono:');
    expect(globalStyles).toContain('--success:');
    expect(globalStyles).toContain('--warning:');
    expect(globalStyles).toContain('--info:');
    expect(globalStyles).toContain('--destructive-muted:');
  });

  test('exposes semantic status variants on Alert and Badge primitives', () => {
    expect(alertSource).toContain('bg-info-muted');
    expect(alertSource).toContain('bg-success-muted');
    expect(alertSource).toContain('bg-warning-muted');
    expect(alertSource).toContain('bg-destructive-muted');
    expect(badgeSource).toContain('bg-success-muted');
    expect(badgeSource).toContain('bg-warning-muted');
    expect(badgeSource).toContain('bg-info-muted');
    expect(badgeSource).toContain('bg-destructive-muted');
  });

  test('keeps standardized pages free of hardcoded palette colors and arbitrary 16px radii', () => {
    for (const filePath of standardizedPages) {
      const source = readProjectSource(filePath);
      expect(source, filePath).not.toMatch(/\b(?:bg|text|border)-slate-\d+\b/);
      expect(source, filePath).not.toMatch(/\b(?:bg|text|border)-sky-\d+\b/);
      expect(source, filePath).not.toMatch(/\b(?:bg|text|border)-green-\d+\b/);
      expect(source, filePath).not.toMatch(/\b(?:bg|text|border)-blue-\d+\b/);
      expect(source, filePath).not.toMatch(/\b(?:bg|text|border)-rose-\d+\b/);
      expect(source, filePath).not.toMatch(/\b(?:bg|text|border)-emerald-\d+\b/);
      expect(source, filePath).not.toMatch(/\bbg-white(?:\/\d+)?\b/);
      expect(source, filePath).not.toContain('rounded-[16px]');
    }
  });

  test('routes workspace list and detail surfaces through shared pattern components', () => {
    const patternConsumers = [
      'components/admin/panels/admin-product-list.tsx',
      'components/admin/panels/version-management-panel.tsx',
      'components/admin-dashboard.tsx',
      'components/system/system-users-page.tsx',
      'components/system/system-audit-logs-page.tsx',
      'components/system/system-user-detail-page.tsx',
      'components/settings/mcp-keys-settings.tsx',
      'components/settings/profile-settings.tsx',
      'components/preview/preview-product-list.tsx',
    ];

    for (const filePath of patternConsumers) {
      expect(readProjectSource(filePath), filePath).toContain("from '@/components/patterns'");
    }
  });
});
