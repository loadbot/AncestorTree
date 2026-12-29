/**
 * @project AncestorTree
 * @file src/app/manifest.ts
 * @description Web App Manifest for mobile PWA install support
 * @version 1.0.0
 * @updated 2026-12-29
 */

import type { MetadataRoute } from 'next';
import { CLAN_NAME, CLAN_FULL_NAME } from '@/lib/clan-config';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `Gia Phả Điện Tử - ${CLAN_FULL_NAME}`,
    short_name: `Gia Phả ${CLAN_NAME}`,
    description: `Ứng dụng quản lý gia phả điện tử cho ${CLAN_FULL_NAME}. Lưu trữ thông tin dòng họ, cây gia phả và lịch giỗ chạp.`,
    start_url: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#1e293b',
    lang: 'vi',
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
    ],
  };
}
