/**
 * @project AncestorTree
 * @file src/lib/server-session.ts
 * @description Request- and action-scoped Supabase session guards enforcing MFA (AAL2) and suspension checks
 * @version 1.0.0
 * @updated 2026-12-29
 */

import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import { getSupabasePublicUrl, makeDockerAwareFetch } from './supabase-fetch';

/**
 * Request-scoped anon client: RLS evaluates the caller's JWT, never service role.
 */
export function requestSupabase(request: NextRequest) {
  const url = getSupabasePublicUrl();
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) {
    throw new Error('Authentication is not configured');
  }
  const dockerFetch = makeDockerAwareFetch();
  const authorization = request.headers.get('authorization');
  if (authorization) {
    if (!/^Bearer \S+$/i.test(authorization)) {
      throw new Error('Invalid authorization header');
    }
    return createClient(url, anon, {
      global: {
        fetch: dockerFetch,
        headers: { Authorization: authorization },
      },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }
  return createServerClient(url, anon, {
    global: { fetch: dockerFetch },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: () => {},
    },
  });
}

/**
 * Fail closed when the MFA/suspension database guard (`has_secure_session`) is unavailable
 * or returns false.
 */
export async function secureRequestUser(request: NextRequest) {
  try {
    const client = requestSupabase(request);
    const authorization = request.headers.get('authorization');
    const bearerToken = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
    const {
      data: { user },
      error,
    } = bearerToken ? await client.auth.getUser(bearerToken) : await client.auth.getUser();
    if (error || !user) return null;
    const guard = await client.rpc('has_secure_session');
    if (guard.error || guard.data !== true) return null;
    return { user, client };
  } catch {
    return null;
  }
}

/**
 * Handler-level guard requiring an active (non-suspended, MFA-verified) admin.
 */
export async function secureRequestAdmin(request: NextRequest) {
  const session = await secureRequestUser(request);
  if (!session) return null;
  const role = await session.client.rpc('is_active_admin');
  return !role.error && role.data === true ? session : null;
}

/**
 * Handler-level guard requiring an active (non-suspended, MFA-verified) admin or editor.
 */
export async function secureRequestAdminOrEditor(request: NextRequest) {
  const session = await secureRequestUser(request);
  if (!session) return null;
  const role = await session.client.rpc('is_active_admin_or_editor');
  return !role.error && role.data === true ? session : null;
}

/**
 * Server Action guard requiring an active (non-suspended, MFA-verified) admin.
 */
export async function secureServerActionAdmin() {
  const url = getSupabasePublicUrl();
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) {
    throw new Error('Authentication is not configured');
  }

  const cookieStore = await cookies();
  const client = createServerClient(url, anon, {
    global: { fetch: makeDockerAwareFetch() },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          cookieStore.set(name, value, options);
        });
      },
    },
  });

  const {
    data: { user },
    error,
  } = await client.auth.getUser();
  if (error || !user) {
    throw new Error('Unauthorized: not authenticated');
  }

  const guard = await client.rpc('has_secure_session');
  if (guard.error || guard.data !== true) {
    throw new Error('Unauthorized: secure MFA session required');
  }

  const role = await client.rpc('is_active_admin');
  if (role.error || role.data !== true) {
    throw new Error('Unauthorized: admin role required');
  }

  return { user, client };
}
