/**
 * @project AncestorTree
 * @file src/app/auth/callback/route.ts
 * @description OAuth (Google) PKCE callback handler with safe redirect and MFA AAL2 enforcement
 * @version 1.0.0
 * @updated 2026-12-29
 */

import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { safeNextPath } from '@/lib/auth-redirect';
import { getSupabasePublicUrl, makeDockerAwareFetch } from '@/lib/supabase-fetch';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const next = safeNextPath(request.nextUrl.searchParams.get('next'));
  const url = getSupabasePublicUrl();
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const failure = () => {
    const res = NextResponse.redirect(new URL('/login?error=oauth', request.url));
    res.headers.set('Cache-Control', 'no-store');
    return res;
  };

  if (!code || !url || !anon || request.nextUrl.searchParams.has('error')) {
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

    const { error } = await client.auth.exchangeCodeForSession(code);
    if (error) return failure();

    const { data: assurance, error: assuranceError } =
      await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (assuranceError) return failure();

    const destination =
      assurance?.nextLevel === 'aal2' && assurance.currentLevel !== 'aal2'
        ? `/login?mfa=1&next=${encodeURIComponent(next)}`
        : next;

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
