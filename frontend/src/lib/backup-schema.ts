/**
 * @project AncestorTree
 * @file src/lib/backup-schema.ts
 * @description Single source of truth for backup/restore tables, column allowlists,
 *              Vietnamese labels, and preflight manifest validation (including FK
 *              integrity checks and legacy 13-table backup compatibility).
 * @version 2.0.0
 * @updated 2026-12-29
 */

import { privateDocumentPath } from './document-storage';

/** FK-safe insert order; delete order is reversed. */
export const BACKUP_TABLES = [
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
  'clan_settings',
  'member_registrations',
  'posts',
  'post_likes',
  'post_comments',
] as const;

export type BackupTable = (typeof BACKUP_TABLES)[number];

export const BACKUP_TABLE_LABELS: Record<BackupTable, string> = {
  people: 'Thành viên',
  families: 'Gia đình',
  children: 'Con cái',
  contributions: 'Đề xuất',
  events: 'Sự kiện',
  media: 'Hình ảnh',
  achievements: 'Vinh danh',
  fund_transactions: 'Giao dịch quỹ',
  scholarships: 'Học bổng',
  clan_articles: 'Hương ước',
  cau_duong_pools: 'Nhóm cầu đương',
  cau_duong_assignments: 'Lịch cầu đương',
  clan_documents: 'Tài liệu',
  clan_settings: 'Cài đặt dòng họ',
  member_registrations: 'Đơn ghi danh',
  posts: 'Bài viết giao lưu',
  post_likes: 'Lượt thích bài viết',
  post_comments: 'Bình luận bài viết',
};

/**
 * Per-table column allowlists (SEC-CRIT-03).
 * Only whitelisted columns are included in INSERT/UPSERT statements.
 */
export const TABLE_COLUMNS: Record<BackupTable, Set<string>> = {
  people: new Set([
    'id', 'handle', 'display_name', 'first_name', 'middle_name', 'surname',
    'pen_name', 'taboo_name', 'gender', 'generation', 'chi',
    'birth_date', 'birth_year', 'birth_place',
    'death_date', 'death_year', 'death_place', 'death_lunar',
    'is_living', 'is_patrilineal',
    'phone', 'email', 'zalo', 'facebook', 'address', 'hometown',
    'occupation', 'biography', 'notes', 'avatar_url', 'privacy_level',
    'created_at', 'updated_at',
  ]),
  families: new Set([
    'id', 'handle', 'father_id', 'mother_id',
    'marriage_date', 'marriage_place', 'divorce_date', 'notes', 'sort_order',
    'created_at', 'updated_at',
  ]),
  children: new Set([
    'id', 'family_id', 'person_id', 'sort_order', 'created_at',
  ]),
  contributions: new Set([
    'id', 'author_id', 'target_person', 'change_type', 'changes',
    'reason', 'status', 'reviewed_by', 'reviewed_at', 'review_notes', 'created_at',
  ]),
  events: new Set([
    'id', 'title', 'description', 'event_date', 'event_lunar',
    'event_type', 'person_id', 'location', 'recurring', 'created_at',
  ]),
  media: new Set([
    'id', 'person_id', 'type', 'url', 'caption', 'is_primary', 'sort_order', 'created_at',
  ]),
  achievements: new Set([
    'id', 'person_id', 'title', 'category', 'description',
    'year', 'awarded_by', 'is_featured', 'created_at', 'updated_at',
  ]),
  fund_transactions: new Set([
    'id', 'type', 'category', 'amount', 'donor_name', 'donor_person_id',
    'recipient_id', 'description', 'transaction_date', 'academic_year',
    'created_by', 'created_at',
  ]),
  scholarships: new Set([
    'id', 'person_id', 'type', 'amount', 'reason', 'academic_year',
    'school', 'grade_level', 'status', 'approved_by', 'approved_at', 'created_at',
  ]),
  clan_articles: new Set([
    'id', 'title', 'content', 'category', 'sort_order',
    'is_featured', 'author_id', 'created_at', 'updated_at',
  ]),
  cau_duong_pools: new Set([
    'id', 'name', 'ancestor_id', 'min_generation', 'max_age_lunar',
    'require_married', 'custom_order', 'description', 'is_active',
    'created_at', 'updated_at',
  ]),
  cau_duong_assignments: new Set([
    'id', 'pool_id', 'year', 'ceremony_type', 'host_person_id',
    'actual_host_person_id', 'status', 'scheduled_date', 'actual_date',
    'reason', 'notes', 'rotation_index', 'created_by', 'created_at', 'updated_at',
  ]),
  clan_documents: new Set([
    'id', 'title', 'description', 'file_url', 'file_type', 'file_size',
    'category', 'tags', 'person_id', 'uploaded_by', 'privacy_level',
    'created_at', 'updated_at',
  ]),
  clan_settings: new Set([
    'id', 'clan_name', 'clan_full_name', 'clan_founding_year', 'clan_origin',
    'clan_patriarch', 'clan_description', 'clan_history', 'clan_mission',
    'contact_email', 'contact_phone', 'council_members',
    'ancestral_hall_images', 'ancestral_hall_address', 'ancestral_hall_coordinates',
    'ancestral_hall_history', 'ceremony_schedule', 'login_config',
    'updated_by', 'updated_at',
  ]),
  member_registrations: new Set([
    'id', 'full_name', 'gender', 'birth_year', 'birth_place',
    'phone', 'email', 'parent_name', 'generation', 'chi',
    'relationship', 'notes', 'status', 'reject_reason',
    'reviewed_by', 'reviewed_at', 'person_id', 'honeypot', 'created_at',
  ]),
  posts: new Set([
    'id', 'author_id', 'content', 'images', 'post_type', 'status',
    'likes_count', 'comments_count', 'created_at', 'updated_at',
  ]),
  post_likes: new Set([
    'id', 'post_id', 'user_id', 'created_at',
  ]),
  post_comments: new Set([
    'id', 'post_id', 'author_id', 'content', 'created_at', 'updated_at',
  ]),
};

/** Nullable columns referencing auth.users(id) — safely cleared on cross-project restore. */
export const NULLABLE_AUTH_USER_COLUMNS: Partial<Record<BackupTable, readonly string[]>> = {
  clan_documents: ['uploaded_by'],
  clan_settings: ['updated_by'],
  member_registrations: ['reviewed_by'],
};

/** Non-nullable columns referencing auth.users(id) — rows skipped if user missing on restore. */
export const REQUIRED_AUTH_USER_COLUMNS: Partial<Record<BackupTable, readonly string[]>> = {
  posts: ['author_id'],
  post_likes: ['user_id'],
  post_comments: ['author_id'],
};

const REQUIRED_FIELDS: Partial<Record<BackupTable, readonly string[]>> = {
  people: ['id', 'handle', 'display_name'],
  families: ['id', 'handle'],
  children: ['id', 'family_id', 'person_id'],
  events: ['id', 'title'],
  media: ['id', 'url'],
  achievements: ['id', 'person_id', 'title'],
  fund_transactions: ['id', 'type', 'category', 'amount'],
  scholarships: ['id', 'person_id', 'type', 'amount', 'academic_year'],
  clan_articles: ['id', 'title', 'content', 'category'],
  cau_duong_pools: ['id', 'name', 'ancestor_id'],
  cau_duong_assignments: ['id', 'pool_id', 'year', 'ceremony_type'],
  clan_documents: ['id', 'title', 'file_url'],
  clan_settings: ['id', 'clan_name', 'clan_full_name'],
  member_registrations: ['id', 'full_name', 'gender'],
  posts: ['id', 'author_id', 'content'],
  post_likes: ['id', 'post_id', 'user_id'],
  post_comments: ['id', 'post_id', 'author_id', 'content'],
};

export interface BackupValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  counts: Partial<Record<BackupTable, number>>;
  presentTables: BackupTable[];
  totalRows: number;
  version: string | null;
  exportedAt: string | null;
  includeMedia: string | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasValue(value: unknown): boolean {
  return value !== undefined && value !== null && String(value).trim().length > 0;
}

function collectIds(rows: Record<string, unknown>[] | undefined): Set<string> {
  const ids = new Set<string>();
  if (!rows) return ids;
  for (const row of rows) {
    if (hasValue(row.id)) ids.add(String(row.id));
  }
  return ids;
}

/**
 * Validates backup manifest structure, required fields, legacy document URLs,
 * and internal FK integrity before any destructive database operation.
 */
export function validateBackupManifest(
  manifest: unknown,
  options: { isDesktop: boolean }
): BackupValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const counts: Partial<Record<BackupTable, number>> = {};
  const presentTables: BackupTable[] = [];

  if (!isPlainObject(manifest)) {
    return {
      ok: false,
      errors: ['Định dạng manifest không hợp lệ'],
      warnings,
      counts,
      presentTables,
      totalRows: 0,
      version: null,
      exportedAt: null,
      includeMedia: null,
    };
  }

  const version = typeof manifest.version === 'string' ? manifest.version : null;
  const exportedAt = typeof manifest.exported_at === 'string' ? manifest.exported_at : null;
  const includeMedia = typeof manifest.include_media === 'string' ? manifest.include_media : null;

  if (!version) {
    errors.push('Manifest thiếu trường version hợp lệ');
  }

  if (!isPlainObject(manifest.tables)) {
    errors.push('Định dạng manifest.tables không hợp lệ');
    return {
      ok: false,
      errors,
      warnings,
      counts,
      presentTables,
      totalRows: 0,
      version,
      exportedAt,
      includeMedia,
    };
  }

  const tableRows: Partial<Record<BackupTable, Record<string, unknown>[]>> = {};
  let totalRows = 0;

  for (const table of BACKUP_TABLES) {
    const raw = manifest.tables[table];
    if (raw === undefined) {
      continue; // Keep omitted newer tables untouched during restore of legacy 13-table backups
    }
    if (!Array.isArray(raw)) {
      errors.push(`Dữ liệu bảng ${table} không phải mảng hợp lệ`);
      continue;
    }

    const validRows: Record<string, unknown>[] = [];
    const required = REQUIRED_FIELDS[table] ?? ['id'];
    let badRowCount = 0;

    for (let i = 0; i < raw.length; i++) {
      const row = raw[i];
      if (!isPlainObject(row)) {
        badRowCount++;
        if (badRowCount <= 3) {
          errors.push(`Bảng ${table} dòng ${i + 1} không phải đối tượng JSON hợp lệ`);
        }
        continue;
      }

      const missing = required.filter((field) => !hasValue(row[field]));
      if (missing.length > 0) {
        badRowCount++;
        if (badRowCount <= 3) {
          errors.push(`Bảng ${table} dòng ${i + 1} thiếu trường bắt buộc: ${missing.join(', ')}`);
        }
      }

      if (!options.isDesktop && table === 'clan_documents') {
        if (!privateDocumentPath(String(row.file_url ?? ''))) {
          errors.push(
            'Bản sao lưu chứa URL tài liệu công khai cũ. Vui lòng chuyển đổi sang kho riêng tư và tạo bản sao lưu mới.'
          );
          break;
        }
      }

      validRows.push(row);
    }

    if (badRowCount > 3) {
      errors.push(`Bảng ${table} còn ${badRowCount - 3} dòng lỗi khác`);
    }

    presentTables.push(table);
    tableRows[table] = validRows;
    counts[table] = validRows.length;
    totalRows += validRows.length;
  }

  // Inform about legacy backup omitting newer tables
  const omittedTables = BACKUP_TABLES.filter((t) => !presentTables.includes(t));
  if (presentTables.length > 0 && omittedTables.length > 0) {
    warnings.push(
      `Bản sao lưu cũ không chứa ${omittedTables.length} bảng (${omittedTables.join(', ')}). Các bảng này sẽ được giữ nguyên khi khôi phục.`
    );
  }

  // Internal FK referential checks (only when both parent and child tables are present)
  const checkFk = (
    childTable: BackupTable,
    fkCol: string,
    parentTable: BackupTable,
    nullable: boolean
  ) => {
    const children = tableRows[childTable];
    const parents = tableRows[parentTable];
    if (!children || !parents) return;

    const parentIds = collectIds(parents);
    let broken = 0;
    for (const row of children) {
      const fk = row[fkCol];
      if (!hasValue(fk)) {
        if (!nullable) broken++;
        continue;
      }
      if (!parentIds.has(String(fk))) {
        broken++;
      }
    }
    if (broken > 0) {
      const msg = `${childTable}.${fkCol} có ${broken} bản ghi tham chiếu không tồn tại trong ${parentTable}`;
      if (nullable) {
        warnings.push(msg);
      } else {
        errors.push(msg);
      }
    }
  };

  checkFk('children', 'family_id', 'families', false);
  checkFk('children', 'person_id', 'people', false);
  checkFk('families', 'father_id', 'people', true);
  checkFk('families', 'mother_id', 'people', true);
  checkFk('achievements', 'person_id', 'people', false);
  checkFk('scholarships', 'person_id', 'people', false);
  checkFk('cau_duong_pools', 'ancestor_id', 'people', false);
  checkFk('cau_duong_assignments', 'pool_id', 'cau_duong_pools', false);
  checkFk('post_likes', 'post_id', 'posts', false);
  checkFk('post_comments', 'post_id', 'posts', false);

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    counts,
    presentTables,
    totalRows,
    version,
    exportedAt,
    includeMedia,
  };
}
