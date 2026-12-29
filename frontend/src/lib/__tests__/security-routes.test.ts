/**
 * @project AncestorTree
 * @file src/lib/__tests__/security-routes.test.ts
 * @description Route-level security tests covering authorization, CSRF origin checks,
 *              legacy backup preflight, signed document proxy, rate-limited registration,
 *              debug route hardening, and auth callback/confirm handlers.
 * @version 1.0.0
 * @updated 2026-12-29
 */

import AdmZip from 'adm-zip';
import { NextRequest } from 'next/server';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  secureRequestAdmin: vi.fn(),
  secureRequestAdminOrEditor: vi.fn(),
  secureRequestUser: vi.fn(),
  createServiceRoleClient: vi.fn(),
  enforceRateLimit: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  verifyOtp: vi.fn(),
  getAuthenticatorAssuranceLevel: vi.fn(),
}));

vi.mock('@/lib/server-session', () => ({
  secureRequestAdmin: mocks.secureRequestAdmin,
  secureRequestAdminOrEditor: mocks.secureRequestAdminOrEditor,
  secureRequestUser: mocks.secureRequestUser,
}));

vi.mock('@/lib/supabase', () => ({
  createServiceRoleClient: mocks.createServiceRoleClient,
}));

vi.mock('@/lib/server-rate-limit', () => ({
  enforceRateLimit: mocks.enforceRateLimit,
}));

vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn(() => ({
    auth: {
      exchangeCodeForSession: mocks.exchangeCodeForSession,
      verifyOtp: mocks.verifyOtp,
      mfa: {
        getAuthenticatorAssuranceLevel: mocks.getAuthenticatorAssuranceLevel,
      },
    },
  })),
}));

import { POST as backupPost } from '@/app/api/backup/route';
import { POST as restorePost } from '@/app/api/backup/restore/route';
import { GET as gedcomGet } from '@/app/api/export/gedcom/route';
import { GET as documentFileGet } from '@/app/api/documents/[id]/file/route';
import { POST as registrationsPost } from '@/app/api/registrations/route';
import { GET as debugAuthGet } from '@/app/api/debug/auth/route';
import { GET as authCallbackGet } from '@/app/auth/callback/route';
import { GET as authConfirmGet } from '@/app/auth/confirm/route';
import { GET as cronGet } from '@/app/api/cron/route';
import { fetchAllRows } from '@/lib/supabase-pagination';

const ORIGIN = 'https://app.invalid';
const VALID_UUID = '11111111-1111-4111-8111-111111111111';

const EMPTY_TABLES = Object.fromEntries(
  [
    'people',
    'families',
    'children',
    'contributions',
    'events',
    'media',
    'achievements',
    'fund_transactions',
    'scholarships',
    'clan_articles',
    'cau_duong_pools',
    'cau_duong_assignments',
    'clan_documents',
  ].map((t) => [t, [] as object[]])
);

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.DESKTOP_MODE;
  delete process.env.NEXT_PUBLIC_DESKTOP_MODE;
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://proj.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-test-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-test-key';
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /api/backup', () => {
  it('rejects cross-origin requests with 403', async () => {
    const req = new NextRequest(`${ORIGIN}/api/backup`, {
      method: 'POST',
      headers: { origin: 'https://evil.invalid' },
    });
    const res = await backupPost(req);
    expect(res.status).toBe(403);
    expect(mocks.secureRequestAdmin).not.toHaveBeenCalled();
  });

  it('rejects non-admin callers with 403 before accessing service client', async () => {
    mocks.secureRequestAdmin.mockResolvedValue(null);
    const req = new NextRequest(`${ORIGIN}/api/backup`, {
      method: 'POST',
      headers: { origin: ORIGIN },
    });
    const res = await backupPost(req);
    expect(res.status).toBe(403);
    expect(mocks.createServiceRoleClient).not.toHaveBeenCalled();
  });
});

describe('POST /api/backup/restore', () => {
  it('rejects cross-origin and non-admin callers with 403', async () => {
    const cross = await restorePost(
      new NextRequest(`${ORIGIN}/api/backup/restore`, {
        method: 'POST',
        headers: { origin: 'https://evil.invalid' },
      })
    );
    expect(cross.status).toBe(403);

    mocks.secureRequestAdmin.mockResolvedValue(null);
    const nonAdmin = await restorePost(
      new NextRequest(`${ORIGIN}/api/backup/restore`, {
        method: 'POST',
        headers: { origin: ORIGIN },
      })
    );
    expect(nonAdmin.status).toBe(403);
    expect(mocks.createServiceRoleClient).not.toHaveBeenCalled();
  });

  it('rejects legacy public document URLs BEFORE acquiring service client or deleting data', async () => {
    mocks.secureRequestAdmin.mockResolvedValue({ user: { id: 'admin-1' }, client: {} });
    const tables = {
      ...EMPTY_TABLES,
      clan_documents: [{ id: 'doc-1', file_url: 'https://public.invalid/old.pdf' }],
    };
    const zip = new AdmZip();
    zip.addFile('manifest.json', Buffer.from(JSON.stringify({ version: '1.0', tables })));
    const body = new FormData();
    body.set('file', new File([new Uint8Array(zip.toBuffer())], 'legacy.zip'));

    const res = await restorePost(
      new NextRequest(`${ORIGIN}/api/backup/restore`, {
        method: 'POST',
        headers: { origin: ORIGIN },
        body,
      })
    );
    expect(res.status).toBe(400);
    expect(mocks.createServiceRoleClient).not.toHaveBeenCalled();
  });
});

describe('GET /api/export/gedcom', () => {
  it('rejects unauthorized or viewer callers with 403', async () => {
    mocks.secureRequestAdminOrEditor.mockResolvedValue(null);
    const res = await gedcomGet(new NextRequest(`${ORIGIN}/api/export/gedcom`));
    expect(res.status).toBe(403);
    expect(mocks.createServiceRoleClient).not.toHaveBeenCalled();
  });
});

describe('GET /api/documents/[id]/file', () => {
  it('rejects invalid UUID with 400', async () => {
    const res = await documentFileGet(
      new NextRequest(`${ORIGIN}/api/documents/not-a-uuid/file`),
      { params: Promise.resolve({ id: 'not-a-uuid' }) }
    );
    expect(res.status).toBe(400);
  });

  it('rejects unauthenticated users with 401', async () => {
    mocks.secureRequestUser.mockResolvedValue(null);
    const res = await documentFileGet(
      new NextRequest(`${ORIGIN}/api/documents/${VALID_UUID}/file`),
      { params: Promise.resolve({ id: VALID_UUID }) }
    );
    expect(res.status).toBe(401);
  });

  it('returns 409 for legacy public document URLs', async () => {
    mocks.secureRequestUser.mockResolvedValue({
      client: {
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { file_url: 'https://public.invalid/legacy.pdf' },
                error: null,
              }),
            }),
          }),
        }),
      },
    });
    const res = await documentFileGet(
      new NextRequest(`${ORIGIN}/api/documents/${VALID_UUID}/file`),
      { params: Promise.resolve({ id: VALID_UUID }) }
    );
    expect(res.status).toBe(409);
  });

  it('redirects to 60s signed URL with private no-store and no-referrer headers', async () => {
    const createSignedUrl = vi.fn().mockResolvedValue({
      data: { signedUrl: 'https://proj.supabase.co/storage/v1/object/sign/documents/u/a.pdf?token=ok' },
      error: null,
    });
    mocks.secureRequestUser.mockResolvedValue({
      client: {
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { file_url: 'storage://documents/u/a.pdf' },
                error: null,
              }),
            }),
          }),
        }),
      },
    });
    mocks.createServiceRoleClient.mockReturnValue({
      storage: { from: () => ({ createSignedUrl }) },
    });

    const res = await documentFileGet(
      new NextRequest(`${ORIGIN}/api/documents/${VALID_UUID}/file`),
      { params: Promise.resolve({ id: VALID_UUID }) }
    );
    expect(res.status).toBe(307);
    expect(createSignedUrl).toHaveBeenCalledWith('u/a.pdf', 60);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  });
});

describe('POST /api/registrations', () => {
  it('rejects cross-origin requests with 403', async () => {
    const res = await registrationsPost(
      new NextRequest(`${ORIGIN}/api/registrations`, {
        method: 'POST',
        headers: { origin: 'https://evil.invalid' },
        body: JSON.stringify({ full_name: 'Nguyễn Văn A', gender: 1 }),
      })
    );
    expect(res.status).toBe(403);
  });

  it('returns 429 when rate limiter rejects', async () => {
    const limited = new Response(JSON.stringify({ error: 'Too many' }), { status: 429 });
    mocks.enforceRateLimit.mockResolvedValue(limited);
    const res = await registrationsPost(
      new NextRequest(`${ORIGIN}/api/registrations`, {
        method: 'POST',
        headers: { origin: ORIGIN },
        body: JSON.stringify({ full_name: 'Nguyễn Văn A', gender: 1 }),
      })
    );
    expect(res.status).toBe(429);
  });

  it('silently accepts honeypot submissions without inserting to DB', async () => {
    mocks.enforceRateLimit.mockResolvedValue(null);
    const res = await registrationsPost(
      new NextRequest(`${ORIGIN}/api/registrations`, {
        method: 'POST',
        headers: { origin: ORIGIN },
        body: JSON.stringify({ full_name: 'Bot User', gender: 1, honeypot: 'http://spam.invalid' }),
      })
    );
    expect(res.status).toBe(201);
    expect(mocks.createServiceRoleClient).not.toHaveBeenCalled();
  });

  it('inserts valid registration with status pending', async () => {
    mocks.enforceRateLimit.mockResolvedValue(null);
    const insert = vi.fn().mockResolvedValue({ error: null });
    mocks.createServiceRoleClient.mockReturnValue({
      from: () => ({ insert }),
    });
    const res = await registrationsPost(
      new NextRequest(`${ORIGIN}/api/registrations`, {
        method: 'POST',
        headers: { origin: ORIGIN },
        body: JSON.stringify({ full_name: 'Trần Minh Quân', gender: 1, birth_year: 1998 }),
      })
    );
    expect(res.status).toBe(201);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        full_name: 'Trần Minh Quân',
        gender: 1,
        birth_year: 1998,
        status: 'pending',
      })
    );
  });
});

describe('GET /api/debug/auth', () => {
  it('returns 404 in production even if DEBUG_AUTH=true', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DEBUG_AUTH', 'true');
    const res = await debugAuthGet(new NextRequest(`${ORIGIN}/api/debug/auth`));
    expect(res.status).toBe(404);
  });
});

describe('GET /auth/callback', () => {
  it('redirects to MFA step when user has verified TOTP factor (aal1 -> aal2)', async () => {
    mocks.exchangeCodeForSession.mockResolvedValue({ error: null });
    mocks.getAuthenticatorAssuranceLevel.mockResolvedValue({
      data: { currentLevel: 'aal1', nextLevel: 'aal2' },
      error: null,
    });

    const res = await authCallbackGet(
      new NextRequest(`${ORIGIN}/auth/callback?code=pkce-code&next=/tree`)
    );
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe(`${ORIGIN}/login?mfa=1&next=%2Ftree`);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('sanitizes open-redirect next target to /', async () => {
    mocks.exchangeCodeForSession.mockResolvedValue({ error: null });
    mocks.getAuthenticatorAssuranceLevel.mockResolvedValue({
      data: { currentLevel: 'aal1', nextLevel: 'aal1' },
      error: null,
    });

    const res = await authCallbackGet(
      new NextRequest(`${ORIGIN}/auth/callback?code=pkce-code&next=//evil.invalid`)
    );
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe(`${ORIGIN}/`);
  });
});

describe('GET /auth/confirm', () => {
  it('verifies recovery token_hash and redirects directly to /reset-password', async () => {
    mocks.verifyOtp.mockResolvedValue({ error: null });
    const res = await authConfirmGet(
      new NextRequest(`${ORIGIN}/auth/confirm?token_hash=abc123&type=recovery`)
    );
    expect(res.status).toBe(307);
    expect(mocks.verifyOtp).toHaveBeenCalledWith({ token_hash: 'abc123', type: 'recovery' });
    expect(res.headers.get('location')).toBe(`${ORIGIN}/reset-password`);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('enforces MFA step on magiclink confirm when nextLevel is aal2', async () => {
    mocks.verifyOtp.mockResolvedValue({ error: null });
    mocks.getAuthenticatorAssuranceLevel.mockResolvedValue({
      data: { currentLevel: 'aal1', nextLevel: 'aal2' },
      error: null,
    });
    const res = await authConfirmGet(
      new NextRequest(`${ORIGIN}/auth/confirm?token_hash=magic123&type=magiclink&next=/admin`)
    );
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe(`${ORIGIN}/login?mfa=1&next=%2Fadmin`);
  });

  it('rejects unsupported otp types with /login?error=magic_link', async () => {
    const res = await authConfirmGet(
      new NextRequest(`${ORIGIN}/auth/confirm?token_hash=x&type=invalid_type`)
    );
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe(`${ORIGIN}/login?error=magic_link`);
  });
});

describe('POST /api/backup/restore dry-run', () => {
  it('validates manifest and returns table counts without calling service role client', async () => {
    mocks.secureRequestAdmin.mockResolvedValue({ user: { id: 'admin-1' }, client: {} });
    const zip = new AdmZip();
    zip.addFile(
      'manifest.json',
      Buffer.from(
        JSON.stringify({
          version: '2.0',
          exported_at: '2026-12-29T00:00:00Z',
          tables: {
            people: [{ id: 'p-1', handle: 'P001', display_name: 'Cụ Tổ' }],
            families: [{ id: 'f-1', handle: 'F001', father_id: 'p-1' }],
            children: [],
            clan_settings: [{ id: 's-1', clan_name: 'Họ Hồ', clan_full_name: 'Họ Hồ Việt Nam' }],
          },
        })
      )
    );
    const body = new FormData();
    body.set('dry_run', 'true');
    body.set('file', new File([new Uint8Array(zip.toBuffer())], 'preview.zip'));

    const res = await restorePost(
      new NextRequest(`${ORIGIN}/api/backup/restore`, {
        method: 'POST',
        headers: { origin: ORIGIN },
        body,
      })
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.dry_run).toBe(true);
    expect(json.total_rows).toBe(3);
    expect(json.tables.people).toBe(1);
    expect(json.tables.clan_settings).toBe(1);
    expect(mocks.createServiceRoleClient).not.toHaveBeenCalled();
  });
});

describe('fetchAllRows pagination', () => {
  it('fetches multiple pages past the 1,000-row PostgREST cap', async () => {
    const dataset = Array.from({ length: 1250 }, (_, i) => ({ id: `id-${i}` }));
    const rangeCalls: Array<[number, number]> = [];
    const fakeClient = {
      from: () => ({
        select: () => ({
          order: () => ({
            range: async (from: number, to: number) => {
              rangeCalls.push([from, to]);
              return { data: dataset.slice(from, to + 1), error: null };
            },
          }),
          range: async (from: number, to: number) => {
            rangeCalls.push([from, to]);
            return { data: dataset.slice(from, to + 1), error: null };
          },
        }),
      }),
    };

    const rows = await fetchAllRows<{ id: string }>(fakeClient, 'people', 'id', { pageSize: 1000 });
    expect(rows).toHaveLength(1250);
    expect(rangeCalls).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
  });
});

describe('GET /api/cron', () => {
  it('rejects missing or invalid CRON_SECRET with 401', async () => {
    vi.stubEnv('CRON_SECRET', 'super-secret-cron');
    const missing = await cronGet(new Request(`${ORIGIN}/api/cron`));
    expect(missing.status).toBe(401);

    const wrong = await cronGet(
      new Request(`${ORIGIN}/api/cron`, {
        headers: { authorization: 'Bearer wrong-secret' },
      })
    );
    expect(wrong.status).toBe(401);
  });
});
