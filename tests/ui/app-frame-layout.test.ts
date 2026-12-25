import { projectFileExists, readProjectSource } from '@/tests/support/project-source';
import { describe, expect, test } from 'vitest';

const rootLayoutSource = readProjectSource('app/layout.tsx');
const localeLayoutSource = readProjectSource('app/[locale]/layout.tsx');
const authLayoutSource = readProjectSource('app/[locale]/(auth)/layout.tsx');
const workspaceLayoutSource = readProjectSource('app/[locale]/(workspace)/layout.tsx');
const workspaceShellSource = readProjectSource('components/layout/workspace-shell.tsx');
const authShellSource = readProjectSource('components/layout/auth-shell.tsx');
const userNavSource = readProjectSource('components/layout/user-nav.tsx');
const navigationSource = readProjectSource('lib/ui/navigation.ts');

describe('route group layout boundaries', () => {
  test('keeps the root layout locale-agnostic so client locale switches can remount the localized shell', () => {
    expect(rootLayoutSource).not.toContain("import { AppFrame } from '@/components/layout/app-frame';");
    expect(rootLayoutSource).not.toContain('NextIntlClientProvider');
    expect(rootLayoutSource).not.toContain('getLocale');
    expect(rootLayoutSource).not.toContain('getMessages');
  });

  test('keeps locale layout focused on i18n without sharing SessionProvider across auth and workspace routes', () => {
    expect(projectFileExists('i18n/routing.ts')).toBe(true);
    expect(projectFileExists('i18n/request.ts')).toBe(true);
    expect(projectFileExists('proxy.ts')).toBe(true);
    expect(projectFileExists('messages/zh.json')).toBe(true);
    expect(projectFileExists('messages/en.json')).toBe(true);
    expect(localeLayoutSource).toContain('setRequestLocale');
    expect(localeLayoutSource).toContain('NextIntlClientProvider');
    expect(localeLayoutSource).not.toContain('AuthSessionProvider');
    expect(localeLayoutSource).not.toContain('AppFrame');
    expect(localeLayoutSource).not.toContain("from '@/auth'");
    expect(rootLayoutSource).toContain('<ThemeScript />');
  });

  test('mounts AuthShell and WorkspaceShell through dedicated route group server layouts', () => {
    expect(projectFileExists('components/layout/app-frame.tsx')).toBe(false);
    expect(projectFileExists('components/layout/workspace-shell.tsx')).toBe(true);
    expect(projectFileExists('components/layout/auth-shell.tsx')).toBe(true);
    expect(authLayoutSource).toContain('<AuthShell>{children}</AuthShell>');
    expect(workspaceLayoutSource).toContain('await auth()');
    expect(workspaceLayoutSource).toContain('<AuthSessionProvider session={session}>');
    expect(workspaceLayoutSource).toContain('<WorkspaceShell>{children}</WorkspaceShell>');
  });

  test('places authenticated preview routes inside the workspace layout while keeping share links standalone', () => {
    expect(projectFileExists('app/[locale]/(workspace)/preview/page.tsx')).toBe(true);
    expect(projectFileExists('app/[locale]/(workspace)/preview/[productKey]/page.tsx')).toBe(true);
    expect(projectFileExists('app/[locale]/(workspace)/preview/[productKey]/[version]/page.tsx')).toBe(true);
    expect(projectFileExists('app/[locale]/(preview)/preview/page.tsx')).toBe(false);
    expect(projectFileExists('app/[locale]/(preview)/s/[token]/page.tsx')).toBe(true);
  });

  test('keeps workspace shell composition aligned with dashboard prototype', () => {
    expect(workspaceShellSource).toContain('<aside className="hidden w-64 flex-col border-r bg-card md:flex">');
    expect(workspaceShellSource).not.toContain('Admin Pro');
    expect(workspaceShellSource).toContain("useTranslations('brand')");
    expect(workspaceShellSource).toContain('<ThemeToggle />');
    expect(workspaceShellSource).toContain('<UserNav />');
    expect(workspaceShellSource).not.toContain('readLanguagePreference');
    expect(workspaceShellSource).toContain('useTranslations');
    expect(navigationSource).toContain("href: '/mcp'");
    expect(localeLayoutSource).toContain('generateMetadata');
    expect(projectFileExists('app/icon.svg')).toBe(true);
  });

  test('keeps auth shell and user nav aligned with auth/dashboard prototype', () => {
    expect(authShellSource).toContain('min-h-screen');
    expect(authShellSource).toContain('<LanguageSwitcher />');
    expect(userNavSource).toContain("useTranslations('userNav')");
    expect(userNavSource).toContain("from '@/i18n/navigation'");
    expect(userNavSource).toContain("router.push('/settings')");
    expect(userNavSource).not.toContain("t('profile')");
  });
});
