/**
 * @project AncestorTree
 * @file src/hooks/use-audit-logs.ts
 * @description React Query hook for admin audit logs
 * @version 1.0.0
 * @updated 2026-12-29
 */

import { useQuery } from '@tanstack/react-query';
import { getAuditLogs, type AuditLogQueryOptions } from '@/lib/supabase-data-audit';

export function useAuditLogs(options: AuditLogQueryOptions = {}, enabled = true) {
  return useQuery({
    queryKey: ['audit-logs', options.tableName ?? 'all', options.action ?? 'all', options.page ?? 0, options.pageSize ?? 25],
    queryFn: () => getAuditLogs(options),
    enabled,
  });
}
