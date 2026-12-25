'use client';

import { useEffect, useState, type ChangeEvent } from 'react';
import dayjs from 'dayjs';
import { Check } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { AdminProductListPage } from '@/components/admin/pages/admin-product-list-page';
import { PageHeader, PageShell } from '@/components/patterns';
import { McpKeysSettings } from '@/components/settings/mcp-keys-settings';
import { SystemRoleBadge, SystemUserAvatar } from '@/components/system/system-user-avatar';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { SystemUserDetail } from '@/lib/types';
import { fetchJson, getApiClientErrorFallbackKey, isApiClientError } from '@/lib/ui/api-client';
import { resolveSettingsErrorTranslationKey } from '@/lib/ui/settings-errors';


type DetailTab = 'profile' | 'mcp' | 'products';

type AdminProfileResponse = {
  id: string;
  name: string;
  email: string;
  image: string | null;
};

interface SystemUserDetailPageProps {
  initialDetail: SystemUserDetail;
  mcpEndpointUrl: string;
}

const TABS: DetailTab[] = ['profile', 'mcp', 'products'];

export function SystemUserDetailPage({ initialDetail, mcpEndpointUrl }: SystemUserDetailPageProps) {
  const t = useTranslations('system.userDetail');
  const tSystem = useTranslations('system');
  const tSettings = useTranslations('settings');
  const tCommon = useTranslations('common');
  const [detail, setDetail] = useState(initialDetail);
  const [activeTab, setActiveTab] = useState<DetailTab>('profile');

  const [name, setName] = useState(initialDetail.name);
  const [selectedAvatar, setSelectedAvatar] = useState<File | null>(null);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(initialDetail.image);
  const [profilePending, setProfilePending] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordPending, setPasswordPending] = useState(false);

  useEffect(() => {
    if (!selectedAvatar) {
      setAvatarPreviewUrl(detail.image);
      return;
    }

    const objectUrl = URL.createObjectURL(selectedAvatar);
    setAvatarPreviewUrl(objectUrl);

    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [selectedAvatar, detail.image]);

  function resolveErrorMessage(error: unknown, fallback: string): string {
    const message = error instanceof Error ? error.message : undefined;
    const settingsKey = resolveSettingsErrorTranslationKey(message);
    if (settingsKey) {
      return tSettings(settingsKey as never);
    }

    if (isApiClientError(error)) {
      const fallbackKey = getApiClientErrorFallbackKey(error.code);
      if (fallbackKey) {
        return tCommon(fallbackKey as never);
      }
    }

    return message || fallback;
  }

  function handleAvatarChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setSelectedAvatar(file);
    event.target.value = '';
  }

  async function submitProfile() {
    try {
      setProfilePending(true);
      const formData = new FormData();
      formData.set('name', name);
      if (selectedAvatar) {
        formData.set('avatar', selectedAvatar);
      }

      const saved = await fetchJson<AdminProfileResponse>(
        `/api/system/users/${encodeURIComponent(detail.id)}/profile`,
        {
          method: 'POST',
          body: formData,
        },
      );

      setDetail((current) => ({
        ...current,
        name: saved.name,
        email: saved.email,
        image: saved.image,
      }));
      setName(saved.name);
      setSelectedAvatar(null);
      toast.success(t('profile.saved'));
    } catch (error) {
      toast.error(resolveErrorMessage(error, t('profile.saveError')));
    } finally {
      setProfilePending(false);
    }
  }

  async function submitPassword() {
    try {
      setPasswordPending(true);
      await fetchJson<null>(`/api/system/users/${encodeURIComponent(detail.id)}/password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword, confirmPassword }),
      });
      setNewPassword('');
      setConfirmPassword('');
      toast.success(t('password.saved'));
    } catch (error) {
      toast.error(resolveErrorMessage(error, t('password.saveError')));
    } finally {
      setPasswordPending(false);
    }
  }

  return (
    <PageShell>
      <PageHeader
        title={detail.name}
        description={t('description', { email: detail.email })}
        backHref="/system"
        backLabel={tSystem('backToUsers')}
        leading={<SystemUserAvatar name={detail.name} email={detail.email} image={detail.image} className="size-11" />}
        meta={<SystemRoleBadge role={detail.role} isEnvManaged={detail.isEnvManaged} />}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">{t('stats.products')}</div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">{detail.productCount}</div>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">{t('stats.publishedVersions')}</div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">{detail.publishedVersionCount}</div>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">{t('stats.mcpKeys')}</div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">{detail.mcpKeyCount}</div>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">{t('stats.createdAt')}</div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
            {dayjs(detail.createdAt).format('YYYY-MM-DD')}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-border pb-3">
        {TABS.map((tab) => (
          <Button
            key={tab}
            type="button"
            variant={activeTab === tab ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveTab(tab)}
          >
            {t(`tabs.${tab}`)}
          </Button>
        ))}
      </div>

      {activeTab === 'profile' ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5">
            <div>
              <h2 className="text-base font-semibold leading-none tracking-tight">{t('profile.title')}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t('profile.description')}</p>
            </div>

            <div className="flex items-center gap-4">
              <span className="inline-flex size-16 shrink-0 overflow-hidden rounded-full border bg-muted">
                {avatarPreviewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatarPreviewUrl} alt={detail.name} className="size-full object-cover" />
                ) : (
                  <span className="flex size-full items-center justify-center text-lg font-medium text-muted-foreground">
                    {(detail.name.trim() || detail.email.trim() || 'U').slice(0, 2).toUpperCase()}
                  </span>
                )}
              </span>
              <div className="grid gap-1.5">
                <Label htmlFor="system-user-avatar">{t('profile.avatarLabel')}</Label>
                <Input
                  id="system-user-avatar"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={handleAvatarChange}
                />
                <p className="text-xs text-muted-foreground">{t('profile.avatarHint')}</p>
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="system-user-name">{t('profile.displayNameLabel')}</Label>
              <Input
                id="system-user-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                disabled={profilePending}
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="system-user-email">{t('profile.emailLabel')}</Label>
              <Input id="system-user-email" value={detail.email} readOnly disabled />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="system-user-role">{t('profile.roleLabel')}</Label>
              <Input id="system-user-role" value={tSystem(`role.${detail.role}`)} readOnly disabled />
            </div>

            <div>
              <Button type="button" onClick={() => void submitProfile()} disabled={profilePending}>
                <Check />
                {profilePending ? t('profile.saving') : t('profile.save')}
              </Button>
            </div>
          </section>

          <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5">
            <div>
              <h2 className="text-base font-semibold leading-none tracking-tight">{t('password.title')}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t('password.description')}</p>
            </div>

            {detail.isEnvManaged ? (
              <Alert variant="warning">
                <AlertTitle>{tSettings('passwordManagedByEnvTitle')}</AlertTitle>
                <AlertDescription>{tSettings('passwordManagedByEnvDescription')}</AlertDescription>
              </Alert>
            ) : (
              <>
                <div className="grid gap-2">
                  <Label htmlFor="system-user-new-password">{t('password.newPasswordLabel')}</Label>
                  <Input
                    id="system-user-new-password"
                    type="password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    disabled={passwordPending}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="system-user-confirm-password">{t('password.confirmPasswordLabel')}</Label>
                  <Input
                    id="system-user-confirm-password"
                    type="password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    disabled={passwordPending}
                  />
                </div>
                <p className="text-xs text-muted-foreground">{t('password.hint')}</p>
                <div>
                  <Button type="button" onClick={() => void submitPassword()} disabled={passwordPending}>
                    {passwordPending ? t('password.saving') : t('password.save')}
                  </Button>
                </div>
              </>
            )}
          </section>
        </div>
      ) : null}

      {activeTab === 'mcp' ? (
        <McpKeysSettings
          title={t('mcp.title')}
          description={t('mcp.description', { email: detail.email })}
          initialKeys={detail.mcpKeys}
          availableProducts={detail.availableProducts}
          mcpEndpointUrl={mcpEndpointUrl}
          scopeUserId={detail.id}
          embedded
        />
      ) : null}

      {activeTab === 'products' ? (
        <AdminProductListPage
          initialProducts={detail.products}
          scopeUserId={detail.id}
          embedded
          detailHrefBuilder={(productKey: string) =>
            `/system/users/${encodeURIComponent(detail.id)}/products/${encodeURIComponent(productKey)}`
          }
        />
      ) : null}
    </PageShell>
  );
}
