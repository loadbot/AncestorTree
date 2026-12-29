/**
 * @project AncestorTree
 * @file src/app/api/backup/restore/route.ts
 * @description Unified restore API — validates and imports a ZIP backup file.
 *              Works in both Desktop (SQLite) and Web (Supabase service-role) modes.
 *              Supports dry-run preflight preview (`dry_run=true` or `?dryRun=true`).
 *              Only deletes/replaces tables present in the manifest so legacy 13-table
 *              backups never wipe newer tables such as clan_settings.
 * @version 3.0.0
 * @updated 2026-12-29
 * @security SEC-CRIT-03: column names whitelisted per table (prevents SQL injection)
 * @security SEC-WARN-04: ZIP file size limited to 500 MB
 * @security Web mode requires same-origin + active MFA-verified admin session
 * @security Desktop inline media extraction guarded against Zip Slip via resolveSafePath
 */

import { NextRequest, NextResponse } from 'next/server';
import AdmZip from 'adm-zip';
import {
  NULLABLE_AUTH_USER_COLUMNS,
  REQUIRED_AUTH_USER_COLUMNS,
  TABLE_COLUMNS,
  validateBackupManifest,
  type BackupTable,
} from '@/lib/backup-schema';
import { resolveSafePath } from '@/lib/path-safety';
import { secureRequestAdmin } from '@/lib/server-session';

/** 500 MB max import file */
const MAX_IMPORT_SIZE = 500 * 1024 * 1024;
const NO_STORE = { 'Cache-Control': 'no-store' };

async function listAuthUserIds(
  supabase: ReturnType<typeof import('@/lib/supabase').createServiceRoleClient>
): Promise<Set<string> | null> {
  try {
    const ids = new Set<string>();
    const perPage = 1000;
    for (let page = 1; page <= 20; page++) {
      const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
      if (error || !data?.users) {
        return null;
      }
      for (const u of data.users) {
        if (u.id) ids.add(u.id);
      }
      if (data.users.length < perPage) break;
    }
    return ids;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  try {
    const isDesktop =
      process.env.DESKTOP_MODE === 'true' ||
      process.env.NEXT_PUBLIC_DESKTOP_MODE === 'true';

    // ── Web mode auth guard (before parsing upload or acquiring service role) ──
    if (!isDesktop) {
      if (request.headers.get('origin') !== request.nextUrl.origin) {
        return NextResponse.json(
          { error: 'Nguồn yêu cầu không hợp lệ.' },
          { status: 403, headers: NO_STORE }
        );
      }
      const admin = await secureRequestAdmin(request);
      if (!admin) {
        return NextResponse.json(
          { error: 'Chỉ quản trị viên đã xác thực mới được khôi phục dữ liệu.' },
          { status: 403, headers: NO_STORE }
        );
      }
    }

    const formData = await request.formData();
    const isDryRun =
      formData.get('dry_run') === 'true' ||
      request.nextUrl.searchParams.get('dryRun') === 'true';

    const file = formData.get('file') as File | null;
    if (!file) {
      return NextResponse.json({ error: 'Không tìm thấy file' }, { status: 400, headers: NO_STORE });
    }

    // SEC-WARN-04: Enforce file size limit
    if (file.size > MAX_IMPORT_SIZE) {
      return NextResponse.json(
        { error: `File quá lớn. Giới hạn tối đa là ${MAX_IMPORT_SIZE / 1024 / 1024} MB` },
        { status: 413, headers: NO_STORE }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const zip = new AdmZip(Buffer.from(arrayBuffer));

    // ── Validate manifest ──────────────────────────────────────────────────
    const manifestEntry = zip.getEntry('manifest.json');
    if (!manifestEntry) {
      return NextResponse.json(
        { error: 'File không hợp lệ: thiếu manifest.json' },
        { status: 400, headers: NO_STORE }
      );
    }

    let manifest: unknown;
    try {
      manifest = JSON.parse(manifestEntry.getData().toString('utf-8'));
    } catch {
      return NextResponse.json(
        { error: 'File manifest.json không phải JSON hợp lệ' },
        { status: 400, headers: NO_STORE }
      );
    }

    const validation = validateBackupManifest(manifest, { isDesktop });

    if (isDryRun) {
      return NextResponse.json(
        {
          ok: validation.ok,
          dry_run: true,
          version: validation.version,
          exported_at: validation.exportedAt,
          tables: validation.counts,
          total_rows: validation.totalRows,
          warnings: validation.warnings,
          errors: validation.errors,
        },
        { status: validation.ok ? 200 : 400, headers: NO_STORE }
      );
    }

    if (!validation.ok) {
      return NextResponse.json(
        {
          error: validation.errors[0] || 'Bản sao lưu không hợp lệ.',
          errors: validation.errors,
          warnings: validation.warnings,
        },
        { status: 400, headers: NO_STORE }
      );
    }

    const manifestObj = manifest as { tables: Record<string, Record<string, unknown>[]> };
    const manifestTables = manifestObj.tables;
    const activeTables: BackupTable[] = validation.presentTables;
    const deleteOrder = [...activeTables].reverse();

    let totalInserted = 0;
    const errors: string[] = [];
    const warnings: string[] = [...validation.warnings];

    // ══════════════════════════════════════════════════════════════════════
    // DESKTOP MODE — SQLite
    // ══════════════════════════════════════════════════════════════════════
    if (isDesktop) {
      const { getDatabase, flushToDisk } = await import('../../desktop-db/sqlite-db');
      const db = await getDatabase();

      // Clear only tables included in this backup in reverse FK order
      for (const table of deleteOrder) {
        try {
          db.run(`DELETE FROM "${table}"`);
        } catch {
          /* table may not exist in older local schema */
        }
      }

      // Insert rows in forward FK order
      for (const table of activeTables) {
        const rows = manifestTables[table];
        if (!rows || rows.length === 0) continue;
        const allowed = TABLE_COLUMNS[table];
        for (const row of rows) {
          try {
            const cols = Object.keys(row).filter(c => allowed.has(c));
            if (cols.length === 0) continue;
            const vals = cols.map(c => row[c]);
            const placeholders = cols.map(() => '?').join(', ');
            db.run(
              `INSERT OR IGNORE INTO "${table}" (${cols.map(c => `"${c}"`).join(', ')}) VALUES (${placeholders})`,
              vals
            );
            totalInserted++;
          } catch (err) {
            errors.push(`${table}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
      }

      // Restore inline media files (Zip Slip guarded via resolveSafePath)
      let mediaRestored = 0;
      if (validation.includeMedia === 'inline') {
        const path = await import('path');
        const fs = await import('fs');
        const os = await import('os');
        const mediaRoot = path.join(
          process.env.DESKTOP_DATA_DIR || path.join(os.homedir(), 'AncestorTree'),
          'media'
        );
        for (const entry of zip.getEntries()) {
          if (entry.entryName.startsWith('media/') && !entry.isDirectory) {
            const relPath = entry.entryName.slice('media/'.length);
            const destPath = resolveSafePath(mediaRoot, relPath);
            if (!destPath || destPath === path.resolve(mediaRoot)) {
              errors.push(`media: đường dẫn không an toàn bị từ chối (${entry.entryName})`);
              continue;
            }
            const destDir = path.dirname(destPath);
            if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
            fs.writeFileSync(destPath, entry.getData());
            mediaRestored++;
          }
        }
      }

      flushToDisk();

      return NextResponse.json(
        {
          ok: true,
          mode: 'desktop',
          tables: validation.counts,
          total_inserted: totalInserted,
          media_restored: mediaRestored,
          warnings: warnings.length > 0 ? warnings : undefined,
          errors: errors.length > 0 ? errors : undefined,
        },
        { headers: NO_STORE }
      );

    // ══════════════════════════════════════════════════════════════════════
    // WEB MODE — Supabase service role
    // ══════════════════════════════════════════════════════════════════════
    } else {
      const { createServiceRoleClient } = await import('@/lib/supabase');
      const supabase = createServiceRoleClient();
      const validAuthUsers = await listAuthUserIds(supabase);

      // Clear only tables present in this backup in reverse FK order
      for (const table of deleteOrder) {
        try {
          await supabase.from(table).delete().not('id', 'is', null);
        } catch {
          /* ignore — table may be empty */
        }
      }

      // Insert rows using allowlist + cross-project auth.users FK safety
      for (const table of activeTables) {
        const rows = manifestTables[table];
        if (!rows || rows.length === 0) continue;
        const allowed = TABLE_COLUMNS[table];
        const nullableAuthCols = NULLABLE_AUTH_USER_COLUMNS[table] ?? [];
        const requiredAuthCols = REQUIRED_AUTH_USER_COLUMNS[table] ?? [];
        let skippedOrphanAuthRows = 0;

        const sanitized: Record<string, unknown>[] = [];
        for (const row of rows) {
          const filtered = Object.fromEntries(
            Object.entries(row).filter(([k]) => allowed.has(k))
          );

          if (validAuthUsers) {
            let skipRow = false;
            for (const col of requiredAuthCols) {
              const val = filtered[col];
              if (val && !validAuthUsers.has(String(val))) {
                skipRow = true;
                break;
              }
            }
            if (skipRow) {
              skippedOrphanAuthRows++;
              continue;
            }
            for (const col of nullableAuthCols) {
              const val = filtered[col];
              if (val && !validAuthUsers.has(String(val))) {
                filtered[col] = null;
              }
            }
          }

          if (Object.keys(filtered).length > 0) {
            sanitized.push(filtered);
          }
        }

        if (skippedOrphanAuthRows > 0) {
          warnings.push(
            `${table}: bỏ qua ${skippedOrphanAuthRows} dòng do tài khoản auth.users không còn tồn tại`
          );
        }

        if (sanitized.length === 0) continue;

        const BATCH = 500;
        for (let i = 0; i < sanitized.length; i += BATCH) {
          const batch = sanitized.slice(i, i + BATCH);
          const { error } = await supabase.from(table).upsert(batch, { onConflict: 'id' });
          if (error) {
            errors.push(`${table}: ${error.message}`);
          } else {
            totalInserted += batch.length;
          }
        }
      }

      return NextResponse.json(
        {
          ok: true,
          mode: 'web',
          tables: validation.counts,
          total_inserted: totalInserted,
          warnings: warnings.length > 0 ? warnings : undefined,
          errors: errors.length > 0 ? errors : undefined,
        },
        { headers: NO_STORE }
      );
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Khôi phục thất bại' },
      { status: 500, headers: NO_STORE }
    );
  }
}
