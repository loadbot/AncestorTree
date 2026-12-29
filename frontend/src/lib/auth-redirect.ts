/**
 * @project AncestorTree
 * @file src/lib/auth-redirect.ts
 * @description Sanitize post-authentication redirect targets to prevent open redirects
 * @version 1.0.0
 * @updated 2026-12-29
 */

/**
 * Return only same-origin relative application paths, including after OAuth/MFA/email links.
 */
export function safeNextPath(input: string | null | undefined, fallback = '/'): string {
  const safeFallback =
    fallback.startsWith('/') && !fallback.startsWith('//') ? fallback : '/';
  if (!input || !input.startsWith('/') || input.startsWith('//')) return safeFallback;
  try {
    const decoded = decodeURIComponent(input);
    if (decoded.startsWith('//') || /[\\\u0000-\u0020]/.test(decoded)) {
      return safeFallback;
    }
    const url = new URL(input, 'https://app.invalid');
    if (
      url.origin !== 'https://app.invalid' ||
      url.pathname.startsWith('/auth/') ||
      url.pathname === '/login'
    ) {
      return safeFallback;
    }
    return url.pathname + url.search + url.hash;
  } catch {
    return safeFallback;
  }
}
