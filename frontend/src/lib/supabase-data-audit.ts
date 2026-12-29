/**
 * @project AncestorTree
 * @file src/lib/supabase-data-audit.ts
 * @description Data layer for immutable admin audit logs
 * @version 1.0.0
 * @updated 2026-12-29
 */

import { supabase } from './supabase';
import type { AuditAction, AuditLog } from '@/types';

export const AUDIT_TABLE_LABELS: Record<string, string> = {
  people: 'Thành viên',
  profiles: 'Tài khoản người dùng',
  clan_documents: 'Tài liệu dòng họ',
  clan_settings: 'Cài đặt dòng họ',
  member_registrations: 'Đơn ghi danh',
  fund_transactions: 'Giao dịch quỹ',
};

export interface AuditLogQueryOptions {
  tableName?: string;
  action?: AuditAction | 'all';
  page?: number;
  pageSize?: number;
}

export interface AuditLogPageResult {
  logs: AuditLog[];
  hasMore: boolean;
}

export async function getAuditLogs(options: AuditLogQueryOptions = {}): Promise<AuditLogPageResult> {
  const { tableName, action, page = 0, pageSize = 25 } = options;
  const from = Math.max(0, page) * pageSize;
  const to = from + pageSize; // fetch +1 row to detect hasMore

  let query = supabase
    .from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .range(from, to);

  if (tableName && tableName !== 'all') {
    query = query.eq('table_name', tableName);
  }
  if (action && action !== 'all') {
    query = query.eq('action', action);
  }

  const { data, error } = await query;
  if (error) throw error;

  const rows = (data ?? []) as AuditLog[];
  const hasMore = rows.length > pageSize;
  return {
    logs: hasMore ? rows.slice(0, pageSize) : rows,
    hasMore,
  };
}
