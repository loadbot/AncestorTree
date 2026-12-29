/**
 * @project AncestorTree
 * @file src/lib/site-url.ts
 * @description Canonical site URL resolver for metadataBase, sitemap, and robots.
 * @version 1.0.0
 * @updated 2026-12-29
 */

const DEFAULT_SITE_URL = 'https://giapha.la.id.vn';

export function getSiteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!configured) return DEFAULT_SITE_URL;
  return configured.replace(/\/+$/, '');
}
