/**
 * @project AncestorTree
 * @file src/lib/__tests__/security-enforcement.test.ts
 * @description Unit tests for security helpers: redirects, document storage,
 *              path traversal / Zip Slip, registration schema, upload validation,
 *              and Vietnamese diacritic normalization.
 * @version 1.0.0
 * @updated 2026-12-29
 */

import { createHash } from 'node:crypto';
import fs from 'fs';
import path from 'path';
import { describe, it, expect, afterEach } from 'vitest';
import { safeNextPath } from '@/lib/auth-redirect';
import {
  DOCUMENT_PREFIX,
  privateDocumentPath,
  documentFileUrl,
} from '@/lib/document-storage';
import { resolveSafePath } from '@/lib/path-safety';
import { registrationSchema } from '@/lib/registration-schema';
import {
  MAX_DOCUMENT_SIZE,
  validateDocumentFile,
} from '@/lib/supabase-data-documents';
import { removeVietnameseDiacritics } from '@/lib/format-utils';
import { generateGoogleNoncePair } from '@/lib/google-nonce';
import { timingSafeSecretEquals } from '@/lib/timing-safe';
import { getSiteUrl } from '@/lib/site-url';

describe('safeNextPath', () => {
  it('allows valid internal relative paths with query and hash', () => {
    expect(safeNextPath('/tree?root=123#top')).toBe('/tree?root=123#top');
    expect(safeNextPath('/people/abc')).toBe('/people/abc');
    expect(safeNextPath('/reset-password')).toBe('/reset-password');
  });

  it('rejects open redirects, protocol-relative URLs, backslashes, and auth loops', () => {
    expect(safeNextPath('https://evil.example/steal')).toBe('/');
    expect(safeNextPath('//evil.example/steal')).toBe('/');
    expect(safeNextPath('/%2f/evil.example')).toBe('/');
    expect(safeNextPath('/\\evil.example')).toBe('/');
    expect(safeNextPath('/auth/callback?code=1')).toBe('/');
    expect(safeNextPath('/login')).toBe('/');
    expect(safeNextPath(null, '/reset-password')).toBe('/reset-password');
    expect(safeNextPath('//evil.example', '/reset-password')).toBe('/reset-password');
  });
});

describe('document storage helpers', () => {
  const originalMode = process.env.NEXT_PUBLIC_DESKTOP_MODE;

  afterEach(() => {
    if (originalMode === undefined) {
      delete process.env.NEXT_PUBLIC_DESKTOP_MODE;
    } else {
      process.env.NEXT_PUBLIC_DESKTOP_MODE = originalMode;
    }
  });

  it('accepts valid private storage locators', () => {
    expect(privateDocumentPath(`${DOCUMENT_PREFIX}user-1/abc-file.pdf`)).toBe(
      'user-1/abc-file.pdf'
    );
  });

  it('rejects legacy public URLs and traversal paths', () => {
    expect(privateDocumentPath('https://x.supabase.co/storage/v1/object/public/media/a.pdf')).toBeNull();
    expect(privateDocumentPath(`${DOCUMENT_PREFIX}../secret.pdf`)).toBeNull();
    expect(privateDocumentPath(`${DOCUMENT_PREFIX}a/./b.pdf`)).toBeNull();
    expect(privateDocumentPath(`${DOCUMENT_PREFIX}a\\b.pdf`)).toBeNull();
    expect(privateDocumentPath(`${DOCUMENT_PREFIX}a//b.pdf`)).toBeNull();
    expect(privateDocumentPath('')).toBeNull();
  });

  it('returns proxy URL in web mode and stored URL in desktop mode', () => {
    delete process.env.NEXT_PUBLIC_DESKTOP_MODE;
    expect(documentFileUrl('id-1', `${DOCUMENT_PREFIX}u/f.pdf`)).toBe(
      '/api/documents/id-1/file'
    );

    process.env.NEXT_PUBLIC_DESKTOP_MODE = 'true';
    expect(documentFileUrl('id-1', '/api/media/documents/f.pdf')).toBe(
      '/api/media/documents/f.pdf'
    );
  });
});

describe('resolveSafePath (Zip Slip guard)', () => {
  const root = path.resolve('/tmp/ancestortree-media');

  it('allows normal nested paths inside root', () => {
    const resolved = resolveSafePath(root, 'photos/2026/avatar.png');
    expect(resolved).toBe(path.join(root, 'photos', '2026', 'avatar.png'));
  });

  it('blocks traversal attempts escaping root', () => {
    expect(resolveSafePath(root, '../../etc/passwd')).toBeNull();
    expect(resolveSafePath(root, '../ancestortree-media-evil/file.png')).toBeNull();
    expect(resolveSafePath(root, 'safe\0bad.png')).toBeNull();
  });
});

describe('registrationSchema', () => {
  it('accepts valid payload', () => {
    const res = registrationSchema.safeParse({
      full_name: 'Nguyễn Văn A',
      gender: 1,
      birth_year: 1995,
      email: 'test@example.com',
      generation: 5,
    });
    expect(res.success).toBe(true);
  });

  it('rejects strict unknown fields, oversized text, and invalid values', () => {
    expect(
      registrationSchema.safeParse({
        full_name: 'Nguyễn Văn A',
        gender: 1,
        status: 'approved', // disallowed extra field
      }).success
    ).toBe(false);

    expect(
      registrationSchema.safeParse({
        full_name: 'A',
        gender: 1,
      }).success
    ).toBe(false);

    expect(
      registrationSchema.safeParse({
        full_name: 'Nguyễn Văn A',
        gender: 1,
        notes: 'x'.repeat(2001),
      }).success
    ).toBe(false);

    expect(
      registrationSchema.safeParse({
        full_name: 'Nguyễn Văn A',
        gender: 1,
        email: 'not-an-email',
      }).success
    ).toBe(false);

    expect(
      registrationSchema.safeParse({
        full_name: 'Nguyễn Văn A',
        gender: 1,
        birth_year: 3000,
      }).success
    ).toBe(false);
  });
});

describe('validateDocumentFile (SEC-CRIT-01/02)', () => {
  it('accepts valid size and MIME types', () => {
    expect(() => validateDocumentFile({ size: 1024, type: 'application/pdf' })).not.toThrow();
    expect(() => validateDocumentFile({ size: MAX_DOCUMENT_SIZE, type: 'image/png' })).not.toThrow();
  });

  it('rejects oversized files and disallowed MIME types', () => {
    expect(() =>
      validateDocumentFile({ size: MAX_DOCUMENT_SIZE + 1, type: 'application/pdf' })
    ).toThrow(/giới hạn/);
    expect(() => validateDocumentFile({ size: 100, type: 'text/html' })).toThrow(/không được hỗ trợ/);
    expect(() => validateDocumentFile({ size: 100, type: 'application/javascript' })).toThrow(
      /không được hỗ trợ/
    );
    expect(() => validateDocumentFile({ size: 100, type: '' })).toThrow(/không được hỗ trợ/);
  });
});

describe('removeVietnameseDiacritics', () => {
  it('strips Vietnamese tone marks and converts đ/Đ to d', () => {
    expect(removeVietnameseDiacritics('Nguyễn Văn Đạt')).toBe('nguyen van dat');
    expect(removeVietnameseDiacritics('ĐẶNG THỊ HỒNG')).toBe('dang thi hong');
    expect(removeVietnameseDiacritics('Trần Quốc Toản')).toBe('tran quoc toan');
  });
});

describe('migration 21 live-DB RLS hardening', () => {
  const migrationPath = path.resolve(
    __dirname,
    '../../../supabase/migrations/20261229000021_security_enforcement.sql'
  );
  const sql = fs.readFileSync(migrationPath, 'utf8');

  it('drops critical unsafe/duplicate live-DB policies', () => {
    const requiredDrops = [
      'Service role can insert profiles',
      'Users can update own profile',
      'Sub-admins verify members',
      'people_editor_write',
      'people_viewer_select',
      'families_editor_write',
      'children_editor_write',
      'Authenticated users can view documents',
      'contributions_viewer_select',
    ];
    for (const policy of requiredDrops) {
      expect(sql).toContain(`DROP POLICY IF EXISTS "${policy}"`);
    }
    expect(sql).not.toContain('DROP POLICY IF EXISTS "Allow public inserts"');
    expect(sql).not.toContain('REVOKE ALL ON public.keep_alive_logs');
  });

  it('adds privileged column protection trigger on public.profiles', () => {
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.guard_profile_privileged_columns()');
    expect(sql).toContain('BEFORE UPDATE ON public.profiles');
    expect(sql).toContain('EXECUTE FUNCTION public.guard_profile_privileged_columns();');
    expect(sql).toContain('REVOKE INSERT ON public.profiles FROM anon, authenticated;');
  });

  it('conditionally locks down deletion audit/queue tables and excludes game tables', () => {
    expect(sql).toContain("to_regclass('public.user_deletion_queue') IS NOT NULL");
    expect(sql).toContain("to_regclass('public.user_deletion_audit') IS NOT NULL");
    expect(sql).not.toContain('game_');
  });
});

describe('generateGoogleNoncePair', () => {
  it('generates 64-char hex rawNonce matching lowercase SHA-256 hashedNonce', async () => {
    const first = await generateGoogleNoncePair();
    const second = await generateGoogleNoncePair();

    expect(first.rawNonce).toMatch(/^[0-9a-f]{64}$/);
    expect(first.hashedNonce).toBe(
      createHash('sha256').update(first.rawNonce).digest('hex')
    );
    expect(second.rawNonce).not.toBe(first.rawNonce);
    expect(second.hashedNonce).not.toBe(first.hashedNonce);
  });
});

describe('Google Identity Services CSP & COOP headers', () => {
  const frontendDir = path.resolve(__dirname, '../../..');
  const vercelJson = fs.readFileSync(path.join(frontendDir, 'vercel.json'), 'utf8');
  const nextConfig = fs.readFileSync(path.join(frontendDir, 'next.config.ts'), 'utf8');

  it('allows Google GIS endpoints, tightens connect-src, and enforces security headers', () => {
    const requiredSnippets = [
      'https://accounts.google.com/gsi/client',
      'https://accounts.google.com/gsi/style',
      "frame-src 'self' https://accounts.google.com/gsi/",
      'https://*.supabase.co',
      'wss://*.supabase.co',
      "object-src 'none'",
      "frame-ancestors 'none'",
      'Cross-Origin-Opener-Policy',
      'same-origin-allow-popups',
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=()',
    ];
    for (const snippet of requiredSnippets) {
      expect(vercelJson).toContain(snippet);
      expect(nextConfig).toContain(snippet);
    }
    expect(vercelJson).toContain('Strict-Transport-Security');
    expect(vercelJson).toContain('upgrade-insecure-requests');
    expect(vercelJson).not.toContain('X-XSS-Protection');
    expect(vercelJson).not.toContain("connect-src 'self' https: wss:;");
    // Keep localhost HTTP dev working in next.config.ts (ignore comments)
    const nextConfigCode = nextConfig.replace(/\/\/.*$/gm, '');
    expect(nextConfigCode).not.toContain('upgrade-insecure-requests');
    // Preserve Vercel crons & /welcome redirect
    expect(vercelJson).toContain('/api/cron');
    expect(vercelJson).toContain('/welcome');
  });
});

describe('timingSafeSecretEquals', () => {
  it('matches identical non-empty secrets and rejects mismatches or empty values', () => {
    expect(timingSafeSecretEquals('Bearer secret-123', 'Bearer secret-123')).toBe(true);
    expect(timingSafeSecretEquals('Bearer secret-124', 'Bearer secret-123')).toBe(false);
    expect(timingSafeSecretEquals('short', 'much-longer-secret')).toBe(false);
    expect(timingSafeSecretEquals('', '')).toBe(false);
    expect(timingSafeSecretEquals(null, 'secret')).toBe(false);
    expect(timingSafeSecretEquals('secret', undefined)).toBe(false);
  });
});

describe('getSiteUrl', () => {
  const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;

  afterEach(() => {
    if (originalSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
  });

  it('defaults to https://giapha.la.id.vn and trims trailing slashes', () => {
    delete process.env.NEXT_PUBLIC_SITE_URL;
    expect(getSiteUrl()).toBe('https://giapha.la.id.vn');
    process.env.NEXT_PUBLIC_SITE_URL = 'https://example.org///';
    expect(getSiteUrl()).toBe('https://example.org');
  });
});

describe('migration 24 & supabase/config.toml', () => {
  const frontendDir = path.resolve(__dirname, '../../..');
  const migration24 = fs.readFileSync(
    path.join(frontendDir, 'supabase/migrations/20261229000024_feed_storage_and_audit_logs.sql'),
    'utf8'
  );
  const configToml = fs.readFileSync(
    path.join(frontendDir, 'supabase/config.toml'),
    'utf8'
  );

  it('adds verified-member feed upload/delete policies and immutable audit_logs table without touching keep_alive_logs', () => {
    expect(migration24).toContain('CREATE POLICY "Verified members upload own feed media"');
    expect(migration24).toContain('CREATE POLICY "Verified members delete own feed media"');
    expect(migration24).toContain('CREATE TABLE IF NOT EXISTS public.audit_logs');
    expect(migration24).toContain('CREATE OR REPLACE FUNCTION public.record_audit_log()');
    expect(migration24).toContain('CREATE POLICY "Active admins read audit logs"');
    expect(migration24).not.toContain('DROP POLICY IF EXISTS "Allow public inserts"');
    expect(migration24).not.toContain('REVOKE ALL ON public.keep_alive_logs');
  });

  it('uses integer SMTP port and non-deprecated auth.email.enabled in config.toml', () => {
    expect(configToml).toMatch(/^enabled\s*=\s*true$/m);
    expect(configToml).not.toMatch(/^enable_signup\s*=/m);
    expect(configToml).toMatch(/^port\s*=\s*587$/m);
    expect(configToml).not.toContain('"env(SMTP_PORT)"');
  });
});
