/**
 * @project AncestorTree
 * @file src/app/robots.ts
 * @description Dynamic robots.txt using canonical site URL
 * @version 1.0.0
 * @updated 2026-12-29
 */

import type { MetadataRoute } from 'next';
import { getSiteUrl } from '@/lib/site-url';

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/council', '/ancestral-hall', '/register-member'],
        disallow: [
          '/api/',
          '/people',
          '/tree',
          '/directory',
          '/events',
          '/admin',
          '/login',
          '/register',
          '/forgot-password',
          '/reset-password',
          '/pending-verification',
          '/achievements',
          '/charter',
          '/cau-duong',
          '/contributions',
          '/documents',
          '/fund',
          '/feed',
          '/notifications',
          '/settings',
          '/relationship',
          '/stats',
          '/setup',
        ],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
