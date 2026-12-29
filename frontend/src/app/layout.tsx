/**
 * @project AncestorTree
 * @file src/app/layout.tsx
 * @description Root layout with providers (Theme, Query, Auth, Tooltip, Toaster),
 *              metadataBase, PWA icons, and viewport theme color.
 * @version 2.1.0
 * @updated 2026-12-29
 */

import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/components/auth/auth-provider";
import { QueryProvider } from "@/components/providers/query-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { CLAN_NAME, CLAN_FULL_NAME } from "@/lib/clan-config";
import { getSiteUrl } from "@/lib/site-url";

const inter = Inter({
  subsets: ["latin", "vietnamese"],
  variable: "--font-inter",
});

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0f172a' },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: {
    default: `Gia Phả Điện Tử - ${CLAN_FULL_NAME}`,
    template: `%s | Gia Phả ${CLAN_NAME}`,
  },
  description: `Phần mềm quản lý gia phả điện tử cho ${CLAN_FULL_NAME}. Lưu trữ thông tin dòng họ, cây gia phả, lịch giỗ chạp.`,
  keywords: ['gia phả', 'gia phả điện tử', CLAN_NAME, 'dòng họ', 'cây gia phả', 'phả hệ'],
  authors: [{ name: CLAN_FULL_NAME }],
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: `Gia Phả ${CLAN_NAME}`,
  },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  openGraph: {
    title: `Gia Phả Điện Tử - ${CLAN_FULL_NAME}`,
    description: 'Gìn giữ tinh hoa - Tiếp bước cha ông',
    type: 'website',
    locale: 'vi_VN',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <body className={`${inter.variable} font-sans antialiased`}>
        <ThemeProvider>
          <QueryProvider>
            <AuthProvider>
              <TooltipProvider>
                {children}
                <Toaster />
              </TooltipProvider>
            </AuthProvider>
          </QueryProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
