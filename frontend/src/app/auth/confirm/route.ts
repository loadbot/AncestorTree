/**
 * @project AncestorTree
 * @file src/app/auth/confirm/route.ts
 * @description Server-side handler for Supabase email links (magic link, OTP, recovery, invite).
 *              Verifies token_hash (works across browsers/devices) or exchanges a PKCE code,
 *              enforces MFA AAL2 redirect when needed, writes session cookies, and redirects.
 * @version 1.0.0
 * @updated 2026-12-29
 */

import { createServerClient, type CookieOptions } from '@supabase/ssr';
import type { EmailOtpType } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { safeNextPath } from '@/lib/auth-redirect';
import { getSupabasePublicUrl, makeDockerAwareFetch } from '@/lib/supabase-fetch';

export const dynamic = 'force-dynamic';

const ALLOWED_OTP_TYPES: readonly EmailOtpType[] = [
  'magiclink',
  'email',
  'recovery',
  'invite',
  'signup',
  'email_change',
];

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const tokenHash = searchParams.get('token_hash');
  const typeParam = searchParams.get('type');
  const code = searchParams.get('code');
  const type = ALLOWED_OTP_TYPES.includes(typeParam as EmailOtpType)
    ? (typeParam as EmailOtpType)
    : null;

  const fallback = type === 'recovery' ? '/reset-password' : '/';
  const next = safeNextPath(searchParams.get('next'), fallback);
  const url = getSupabasePublicUrl();
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const failure = () => {
    const res = NextResponse.redirect(new URL('/login?error=magic_link', request.url));
    res.headers.set('Cache-Control', 'no-store');
    return res;
  };

  if (!url || !anon || (!code && !(tokenHash && type))) {
    return failure();
  }

  const pendingCookies: { name: string; value: string; options: CookieOptions }[] = [];

  try {
    const client = createServerClient(url, anon, {
      global: { fetch: makeDockerAwareFetch() },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet) => {
          pendingCookies.push(...cookiesToSet);
        },
      },
    });

    if (tokenHash && type) {
      const { error } = await client.auth.verifyOtp({ token_hash: tokenHash, type });
      if (error) return failure();
    } else if (code) {
      const { error } = await client.auth.exchangeCodeForSession(code);
      if (error) return failure();
    }

    let destination = next;
    if (type !== 'recovery') {
      const { data: assurance, error: assuranceError } =
        await client.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assuranceError) return failure();
      if (assurance?.nextLevel === 'aal2' && assurance.currentLevel !== 'aal2') {
        destination = `/login?mfa=1&next=${encodeURIComponent(next)}`;
      }
    }

    const response = NextResponse.redirect(new URL(destination, request.url));
    for (const { name, value, options } of pendingCookies) {
      response.cookies.set(name, value, options);
    }
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch {
    return failure();
  }
}
