/**
 * @project AncestorTree
 * @file src/app/(main)/admin/audit/page.tsx
 * @description Admin-only immutable audit log viewer with filters, keyword search,
 *              pagination, and old/new JSON diff dialog.
 * @version 1.0.0
 * @updated 2026-12-29
 */

'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  History,
  ArrowLeft,
  RefreshCw,
  Search,
  Eye,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from '@/components/auth/auth-provider';
import { useAuditLogs } from '@/hooks/use-audit-logs';
import { AUDIT_TABLE_LABELS } from '@/lib/supabase-data-audit';
import type { AuditAction, AuditLog } from '@/types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const ACTION_META: Record<AuditAction, { label: string; className: string }> = {
  INSERT: {
    label: 'Thêm mới',
    className: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
  },
  UPDATE: {
    label: 'Cập nhật',
    className: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
  },
  DELETE: {
    label: 'Xóa',
    className: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
  },
};

function formatDateTime(value: string): string {
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  return dt.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatJson(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export default function AuditLogPage() {
  const { isAdmin, isLoading: authLoading } = useAuth();
  const [tableFilter, setTableFilter] = useState<string>('all');
  const [actionFilter, setActionFilter] = useState<AuditAction | 'all'>('all');
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(0);
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);

  const { data, isLoading, isFetching, error, refetch } = useAuditLogs(
    { tableName: tableFilter, action: actionFilter, page, pageSize: 25 },
    isAdmin
  );

  const filteredLogs = useMemo(() => {
    const logs = data?.logs ?? [];
    const q = keyword.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter((log) => {
      const hay = [
        log.summary ?? '',
        log.actor_email ?? '',
        log.record_id ?? '',
        AUDIT_TABLE_LABELS[log.table_name] ?? log.table_name,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [data?.logs, keyword]);

  if (!authLoading && !isAdmin) {
    return (
      <div className="container max-w-2xl mx-auto p-4">
        <Card>
          <CardContent className="py-12 text-center space-y-4">
            <ShieldAlert className="h-10 w-10 mx-auto text-muted-foreground" />
            <p className="text-muted-foreground">
              Chỉ quản trị viên (Admin) mới được xem nhật ký hoạt động hệ thống.
            </p>
            <Button asChild variant="outline">
              <Link href="/admin">Quay lại Quản trị</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-4 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Button asChild variant="ghost" size="sm" className="-ml-2">
              <Link href="/admin">
                <ArrowLeft className="h-4 w-4 mr-1" />
                Quản trị
              </Link>
            </Button>
          </div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <History className="h-6 w-6" />
            Nhật ký hoạt động
          </h1>
          <p className="text-muted-foreground text-sm">
            Theo dõi lịch sử thêm, sửa, xóa trên các bảng dữ liệu quan trọng (chỉ đọc, không thể sửa đổi).
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching}>
          <RefreshCw className={`h-4 w-4 mr-2 ${isFetching ? 'animate-spin' : ''}`} />
          Làm mới
        </Button>
      </div>

      {/* Filters */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Bộ lọc</CardTitle>
          <CardDescription>Lọc theo bảng dữ liệu, hành động hoặc từ khóa trên trang hiện tại</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Tìm theo email, tên, ID..."
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              className="pl-9"
            />
          </div>

          <Select
            value={tableFilter}
            onValueChange={(value) => {
              setTableFilter(value);
              setPage(0);
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Chọn bảng" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả bảng</SelectItem>
              {Object.entries(AUDIT_TABLE_LABELS).map(([key, label]) => (
                <SelectItem key={key} value={key}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={actionFilter}
            onValueChange={(value) => {
              setActionFilter(value as AuditAction | 'all');
              setPage(0);
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Chọn hành động" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả hành động</SelectItem>
              <SelectItem value="INSERT">Thêm mới</SelectItem>
              <SelectItem value="UPDATE">Cập nhật</SelectItem>
              <SelectItem value="DELETE">Xóa</SelectItem>
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      {/* Logs table */}
      <Card>
        <CardContent className="p-0">
          {error ? (
            <div className="p-8 text-center text-sm text-destructive space-y-2">
              <p>Không tải được nhật ký hoạt động: {(error as Error).message}</p>
              <p className="text-xs text-muted-foreground">
                Nếu mới cập nhật code, hãy chạy migration <code>20261229000024_feed_storage_and_audit_logs.sql</code> trên Supabase.
              </p>
            </div>
          ) : isLoading ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="p-12 text-center text-muted-foreground text-sm">
              Chưa có bản ghi nhật ký phù hợp.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[175px]">Thời gian</TableHead>
                    <TableHead>Người thực hiện</TableHead>
                    <TableHead className="w-[115px]">Hành động</TableHead>
                    <TableHead className="w-[165px]">Bảng dữ liệu</TableHead>
                    <TableHead>Tóm tắt</TableHead>
                    <TableHead className="w-[90px] text-right">Chi tiết</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredLogs.map((log) => {
                    const actionMeta = ACTION_META[log.action] ?? {
                      label: log.action,
                      className: 'bg-muted text-foreground',
                    };
                    return (
                      <TableRow key={log.id}>
                        <TableCell className="text-xs font-mono whitespace-nowrap">
                          {formatDateTime(log.created_at)}
                        </TableCell>
                        <TableCell className="text-sm">
                          {log.actor_email || (
                            <span className="text-muted-foreground italic">Hệ thống</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge className={actionMeta.className} variant="secondary">
                            {actionMeta.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm">
                          {AUDIT_TABLE_LABELS[log.table_name] ?? log.table_name}
                        </TableCell>
                        <TableCell className="text-sm max-w-[280px] truncate" title={log.summary ?? log.record_id ?? ''}>
                          {log.summary || log.record_id || '—'}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setSelectedLog(log)}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Pagination */}
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">Trang {page + 1}</p>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0 || isFetching}
          >
            <ChevronLeft className="h-4 w-4 mr-1" />
            Trước
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => p + 1)}
            disabled={!data?.hasMore || isFetching}
          >
            Sau
            <ChevronRight className="h-4 w-4 ml-1" />
          </Button>
        </div>
      </div>

      {/* Diff Detail Dialog */}
      <Dialog open={!!selectedLog} onOpenChange={(open) => { if (!open) setSelectedLog(null); }}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Chi tiết thay đổi</DialogTitle>
            <DialogDescription>
              {selectedLog
                ? `${formatDateTime(selectedLog.created_at)} • ${selectedLog.actor_email || 'Hệ thống'} • ${AUDIT_TABLE_LABELS[selectedLog.table_name] ?? selectedLog.table_name}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          {selectedLog && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground uppercase">Giá trị trước (old_data)</p>
                <pre className="rounded-lg border bg-muted/50 p-3 text-xs font-mono overflow-x-auto max-h-[45vh] whitespace-pre-wrap break-all">
                  {formatJson(selectedLog.old_data)}
                </pre>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground uppercase">Giá trị sau (new_data)</p>
                <pre className="rounded-lg border bg-muted/50 p-3 text-xs font-mono overflow-x-auto max-h-[45vh] whitespace-pre-wrap break-all">
                  {formatJson(selectedLog.new_data)}
                </pre>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
