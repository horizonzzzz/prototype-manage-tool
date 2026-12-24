'use client';

import { useTranslations } from 'next-intl';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import type { UserRole } from '@/lib/domain/roles';
import { cn } from '@/lib/utils';

type SystemUserAvatarProps = {
  name: string;
  email: string;
  image: string | null;
  className?: string;
};

export function SystemUserAvatar({ name, email, image, className }: SystemUserAvatarProps) {
  const fallback = (name.trim() || email.trim() || 'U').slice(0, 2).toUpperCase();

  return (
    <Avatar className={cn('size-10', className)}>
      <AvatarImage src={image ?? undefined} alt={name} />
      <AvatarFallback>{fallback}</AvatarFallback>
    </Avatar>
  );
}

type SystemRoleBadgeProps = {
  role: UserRole;
  isEnvManaged?: boolean;
};

export function SystemRoleBadge({ role, isEnvManaged }: SystemRoleBadgeProps) {
  const t = useTranslations('system');

  return (
    <div className="flex items-center gap-1.5">
      <Badge variant={role === 'admin' ? 'default' : 'secondary'}>{t(`role.${role}`)}</Badge>
      {isEnvManaged ? <Badge variant="outline">{t('envManagedBadge')}</Badge> : null}
    </div>
  );
}
