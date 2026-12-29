/**
 * @project AncestorTree
 * @file src/proxy.ts
 * @description Auth middleware for protected routes — Next.js 16 convention
 *              Enforces authentication, MFA (AAL2), suspension, verification,
 *              and role checks with fail-closed semantics.
 * @version 2.0.0
 * @updated 2026-12-29
 */

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { getSupabasePublicUrl, makeDockerAwareFetch } from '@/lib/supabase-fetch';
import { safeNextPath } from '@/lib/auth-redirect';
import { enforceRateLimit } from '@/lib/server-rate-limit';

// ─── Rate Limiting ────────────────────────────────────────────────────────────

interface RateEntry { count: number; windowStart: number; }

const MAX_RATE_LIMIT_ENTRIES = 5_000;
const _rateLimitStore = new Map<string, RateEntry>();

const RATE_LIMITS: Record<string, { max: number; windowMs: number }> = {
  '/login':           { max: 20, windowMs: 60_000 },
  '/register':        { max: 10, windowMs: 60_000 },
  '/forgot-password': { max:  6, windowMs: 300_000 },
  '/reset-password':  { max: 10, windowMs: 60_000 },
  '/register-member': { max:  3, windowMs: 3_600_000 },
};

function _getClientIp(req: NextRequest): string {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    req.headers.get('x-real-ip') ??
    '0.0.0.0'
  );
}

function _pruneRateLimitStore(now: number): void {
  if (_rateLimitStore.size < MAX_RATE_LIMIT_ENTRIES) return;
  for (const [k, entry] of _rateLimitStore.entries()) {
    const pathname = k.slice(k.indexOf(':') + 1);
    const cfg = RATE_LIMITS[pathname];
    if (!cfg || now - entry.windowStart > cfg.windowMs) {
      _rateLimitStore.delete(k);
    }
  }
  while (_rateLimitStore.size >= MAX_RATE_LIMIT_ENTRIES) {
    const oldestKey = _rateLimitStore.keys().next().value;
    if (!oldestKey) break;
    _rateLimitStore.delete(oldestKey);
  }
}

function _checkRateLimit(ip: string, pathname: string): { allowed: boolean; retryAfterSec: number } {
  const cfg = RATE_LIMITS[pathname];
  if (!cfg) return { allowed: true, retryAfterSec: 0 };

  const now = Date.now();
  const key = `${ip}:${pathname}`;
  const entry = _rateLimitStore.get(key);

  if (!entry || now - entry.windowStart > cfg.windowMs) {
    _pruneRateLimitStore(now);
    _rateLimitStore.set(key, { count: 1, windowStart: now });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (entry.count >= cfg.max) {
    const retryAfterSec = Math.ceil((cfg.windowMs - (now - entry.windowStart)) / 1000);
    return { allowed: false, retryAfterSec };
  }

  entry.count++;
  return { allowed: true, retryAfterSec: 0 };
}

async function _checkSharedPostRateLimit(request: NextRequest, pathname: string): Promise<NextResponse | null> {
  if (request.method !== 'POST' || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  const cfg = RATE_LIMITS[pathname];
  if (!cfg) return null;

  try {
    const res = await Promise.race([
      enforceRateLimit(request, {
        scope: `auth:${pathname}`,
        max: cfg.max,
        seconds: Math.max(1, Math.ceil(cfg.windowMs / 1000)),
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);
    // Only reject on explicit 429; fail open to in-memory limiter if DB is slow/unavailable
    if (res && res.status === 429) {
      return res;
    }
    return null;
  } catch {
    return null;
  }
}

// Public paths: accessible without authentication (auth pages + landing + public APIs)
const publicPaths = [
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/welcome',
  '/council',
  '/ancestral-hall',
  '/register-member',
  '/auth/callback',
  '/auth/confirm',
  '/api/registrations',
  '/api/debug',
  '/api/cron',
];

// Auth pages only: authenticated users (with completed MFA) are redirected away.
// Note: '/reset-password' is intentionally excluded so users arriving via
// /auth/confirm?next=/reset-password can complete their password reset.
const authPagePaths = ['/login', '/register', '/forgot-password'];

// Accessible when authenticated but NOT yet verified by admin
const pendingVerificationPath = '/pending-verification';

// All main app routes require authentication to protect personal data.
const authRequiredPaths = [
  '/',
  '/people', '/tree', '/directory', '/events',
  '/achievements', '/charter', '/cau-duong', '/contributions',
  '/documents', '/fund', '/admin', '/help', '/settings',
  '/relationship', '/stats', '/feed', '/notifications',
];

const LOG_ENABLED = process.env.MIDDLEWARE_LOG === 'true' || process.env.NODE_ENV === 'development';

function mwLog(level: 'INFO' | 'WARN' | 'ERROR', event: string, data: Record<string, unknown>) {
  if (!LOG_ENABLED) return;
  const entry = JSON.stringify({ ts: new Date().toISOString(), level, event, ...data });
  if (level === 'ERROR') {
    console.error(`[MW] ${entry}`);
  } else {
    console.log(`[MW] ${entry}`);
  }
}

const dockerFetch = makeDockerAwareFetch();

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Desktop mode: bypass all auth — single-user admin, no Supabase Auth
  if (process.env.NEXT_PUBLIC_DESKTOP_MODE === 'true') {
    mwLog('INFO', 'desktop_bypass', { pathname });
    return NextResponse.next({ request: { headers: request.headers } });
  }

  // Rate limiting — secondary layer for auth page enumeration protection.
  if (pathname in RATE_LIMITS) {
    const sharedLimitResponse = await _checkSharedPostRateLimit(request, pathname);
    if (sharedLimitResponse) {
      mwLog('WARN', 'shared_rate_limit_exceeded', { pathname });
      return sharedLimitResponse;
    }

    const ip = _getClientIp(request);
    const { allowed, retryAfterSec } = _checkRateLimit(ip, pathname);
    if (!allowed) {
      mwLog('WARN', 'rate_limit_exceeded', { pathname, ip, retryAfterSec });
      return new NextResponse(
        JSON.stringify({ error: 'Quá nhiều yêu cầu. Vui lòng thử lại sau.', retryAfter: retryAfterSec }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': String(retryAfterSec),
            'X-RateLimit-Limit': String(RATE_LIMITS[pathname]?.max ?? 0),
            'X-RateLimit-Remaining': '0',
          },
        }
      );
    }
  }

  let response = NextResponse.next({
    request: { headers: request.headers },
  });

  const redirectWithCookies = (path: string) => {
    const target = NextResponse.redirect(new URL(path, request.url));
    response.cookies.getAll().forEach((cookie) => target.cookies.set(cookie));
    return target;
  };

  const supabasePublicUrl = getSupabasePublicUrl();
  const allCookies = request.cookies.getAll();
  const authCookies = allCookies.filter(
    (c) => c.name.includes('auth') || c.name.includes('supabase') || c.name.startsWith('sb-')
  );

  const supabase = createServerClient(
    supabasePublicUrl,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { fetch: dockerFetch },
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({
            request: { headers: request.headers },
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Race getUser() with a 5-second timeout: on timeout treat user as unauthenticated.
  let user: { id: string } | null = null;
  let authMethod = 'ok';
  const t0 = Date.now();
  let timedOut = false;
  try {
    const timeoutFlag = Symbol('timeout');
    const result = await Promise.race([
      supabase.auth.getUser().then((r) => r.data.user),
      new Promise<typeof timeoutFlag>((resolve) => setTimeout(() => resolve(timeoutFlag), 5000)),
    ]);
    if (result === timeoutFlag) {
      timedOut = true;
      authMethod = 'timeout';
      user = null;
    } else {
      user = result as { id: string } | null;
      authMethod = user ? 'ok' : 'no_session';
    }
  } catch (err) {
    authMethod = `error:${err instanceof Error ? err.message : String(err)}`;
    user = null;
  }

  mwLog(user ? 'INFO' : 'WARN', 'auth_check', {
    pathname,
    userId: user?.id ?? null,
    authMethod,
    timedOut,
    elapsedMs: Date.now() - t0,
    hasAuthCookie: authCookies.length > 0,
  });

  const isPublic = publicPaths.some((path) => pathname === path || pathname.startsWith(path + '/'));
  const isApi = pathname.startsWith('/api/');

  // Enforce MFA (AAL2) for users who have verified TOTP factors
  let needsMfa = false;
  if (user) {
    const { data: assurance, error: assuranceError } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (assuranceError && !isPublic) {
      return NextResponse.json({ error: 'Không xác minh được phiên đăng nhập.' }, { status: 503 });
    }
    needsMfa = !!assurance && assurance.nextLevel === 'aal2' && assurance.currentLevel !== 'aal2';
    if (needsMfa && !isPublic) {
      if (isApi) {
        return NextResponse.json(
          { error: 'Cần xác thực hai bước.', reason: 'mfa' },
          { status: 403 }
        );
      }
      const next = safeNextPath(pathname + request.nextUrl.search);
      return redirectWithCookies(`/login?mfa=1&next=${encodeURIComponent(next)}`);
    }
  }

  // Public paths — always allow
  if (isPublic) {
    if (
      user &&
      !needsMfa &&
      !request.nextUrl.searchParams.has('error') &&
      authPagePaths.some((p) => pathname === p || pathname.startsWith(p + '/'))
    ) {
      const dest = safeNextPath(request.nextUrl.searchParams.get('next'));
      mwLog('INFO', 'redirect', { pathname, destination: dest, reason: 'authenticated_on_auth_page' });
      return redirectWithCookies(dest);
    }
    mwLog('INFO', 'allow', { pathname, reason: 'public_path' });
    return response;
  }

  // Redirect unauthenticated users from protected pages (401 JSON for APIs)
  if (!user && authRequiredPaths.some((path) => pathname.startsWith(path))) {
    if (isApi) {
      return NextResponse.json({ error: 'Cần đăng nhập.' }, { status: 401 });
    }
    if (pathname === '/') {
      mwLog('INFO', 'redirect', { pathname, destination: '/welcome', reason: 'unauthenticated_root' });
      return redirectWithCookies('/welcome');
    }
    mwLog('WARN', 'redirect', { pathname, destination: '/login', reason: 'unauthenticated', authMethod });
    return redirectWithCookies('/login');
  }

  // Profile verification, suspension & role checks — fail closed (no role-only fallback)
  if (
    user &&
    (authRequiredPaths.some((path) => pathname.startsWith(path)) || pathname === pendingVerificationPath)
  ) {
    try {
      const { data: profile, error } = await supabase
        .from('profiles')
        .select('role, is_verified, is_suspended')
        .eq('user_id', user.id)
        .single();

      if (error || !profile) {
        if (isApi) {
          return NextResponse.json({ error: 'Không xác minh được quyền truy cập.' }, { status: 403 });
        }
        return pathname === pendingVerificationPath
          ? response
          : redirectWithCookies(pendingVerificationPath);
      }

      if (profile.is_suspended === true) {
        if (isApi) {
          return NextResponse.json({ error: 'Tài khoản bị khóa.' }, { status: 403 });
        }
        mwLog('WARN', 'redirect', { pathname, destination: '/login?error=suspended', reason: 'suspended', userId: user.id });
        return redirectWithCookies('/login?error=suspended');
      }

      if (
        profile.is_verified !== true &&
        profile.role !== 'admin' &&
        profile.role !== 'editor'
      ) {
        if (isApi) {
          return NextResponse.json({ error: 'Tài khoản chưa được xác minh.' }, { status: 403 });
        }
        if (pathname !== pendingVerificationPath) {
          mwLog('WARN', 'redirect', { pathname, destination: pendingVerificationPath, reason: 'unverified', userId: user.id });
          return redirectWithCookies(pendingVerificationPath);
        }
        return response;
      }

      if (pathname === pendingVerificationPath) {
        mwLog('INFO', 'redirect', { pathname, destination: '/', reason: 'already_verified' });
        return redirectWithCookies('/');
      }

      if (pathname.startsWith('/admin')) {
        mwLog('INFO', 'admin_check', { pathname, userId: user.id, role: profile.role ?? null });
        if (profile.role !== 'admin' && profile.role !== 'editor') {
          mwLog('WARN', 'redirect', { pathname, destination: '/', reason: 'insufficient_role', role: profile.role });
          return redirectWithCookies('/');
        }
      }
    } catch (err) {
      if (isApi) {
        return NextResponse.json({ error: 'Không xác minh được quyền truy cập.' }, { status: 503 });
      }
      mwLog('ERROR', 'profile_check_failed', { pathname, error: err instanceof Error ? err.message : String(err) });
      if (pathname !== pendingVerificationPath) {
        return redirectWithCookies(pendingVerificationPath);
      }
    }
  }

  mwLog('INFO', 'allow', { pathname, userId: user?.id ?? null });
  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|_vercel/insights(?:/|$)|favicon.ico|manifest\\.webmanifest|robots\\.txt|sitemap\\.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
