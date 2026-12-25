import type { Metadata } from 'next';
import { Toaster } from 'sonner';
import { ThemeScript } from '@/components/layout/theme-script';

import './globals.css';

export const metadata: Metadata = {
  title: '原型管理系统',
  description: '按产品与版本发布、预览和批注前端原型的自托管平台',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body>
        <ThemeScript />
        {children}
        <Toaster position="top-right" richColors />
      </body>
    </html>
  );
}
