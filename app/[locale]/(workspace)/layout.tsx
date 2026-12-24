import type { ReactNode } from 'react';

import { auth } from '@/auth';
import { WorkspaceShell } from '@/components/layout/workspace-shell';
import { AuthSessionProvider } from '@/components/providers/auth-session-provider';

interface WorkspaceLayoutProps {
  children: ReactNode;
}

// 在工作区布局内独立读取会话并挂载 SessionProvider，
// 确保从登录页软跳转进入工作区时左侧菜单、头像和预览弹窗都能拿到最新会话。
export default async function WorkspaceLayout({ children }: WorkspaceLayoutProps) {
  const session = await auth();

  return (
    <AuthSessionProvider session={session}>
      <WorkspaceShell>{children}</WorkspaceShell>
    </AuthSessionProvider>
  );
}
