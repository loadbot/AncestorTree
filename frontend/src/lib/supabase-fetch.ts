/**
 * @project AncestorTree
 * @file src/lib/supabase-fetch.ts
 * @description Docker-aware fetch helper for server-side Supabase requests
 * @version 1.0.0
 * @updated 2026-12-29
 */

/**
 * Returns the public Supabase URL used for deriving `@supabase/ssr` cookie names.
 */
export function getSupabasePublicUrl(): string {
  return process.env.NEXT_PUBLIC_SUPABASE_URL || '';
}

/**
 * Creates a fetch wrapper that rewrites `NEXT_PUBLIC_SUPABASE_URL` to
 * `SUPABASE_INTERNAL_URL` for container-to-host networking in Docker while
 * preserving the public hostname for cookie storage keys.
 */
export function makeDockerAwareFetch(): typeof fetch {
  const publicUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const internalUrl = process.env.SUPABASE_INTERNAL_URL;

  if (!publicUrl || !internalUrl || internalUrl === publicUrl) {
    return fetch;
  }

  return async function dockerFetch(
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> {
    if (typeof input === 'string' && input.startsWith(publicUrl)) {
      input = input.replace(publicUrl, internalUrl);
    } else if (input instanceof URL && input.href.startsWith(publicUrl)) {
      input = input.href.replace(publicUrl, internalUrl);
    } else if (typeof Request !== 'undefined' && input instanceof Request && input.url.startsWith(publicUrl)) {
      input = new Request(input.url.replace(publicUrl, internalUrl), input);
    }
    return fetch(input, init);
  };
}
