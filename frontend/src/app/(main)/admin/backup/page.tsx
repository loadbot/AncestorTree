/**
 * @project AncestorTree
 * @file src/app/(main)/admin/backup/page.tsx
 * @description Trang Sao lưu & Khôi phục — xuất 18 bảng, xem trước (dry-run) trước khi
 *              khôi phục, tự động sao lưu định kỳ. Hoạt động ở cả Desktop và Web.
 * @version 2.0.0
 * @updated 2026-12-29
 */

'use client';

import { useState, useEffect, useRef } from 'react';
import {
  Download,
  Upload,
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  Clock,
  Info,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import Link from 'next/link';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-provider';
import { useBackupSchedule, type BackupInterval } from '@/hooks/use-backup-schedule';
import { BACKUP_TABLE_LABELS } from '@/lib/backup-schema';

type IncludeMedia = 'skip' | 'reference' | 'inline';

interface RestoreResult {
  total_inserted: number;
  tables: Record<string, number>;
  warnings?: string[];
  errors?: string[];
  mode?: string;
}

interface RestorePreview {
  ok: boolean;
  dry_run: true;
  version: string | null;
  exported_at: string | null;
  tables: Record<string, number>;
  total_rows: number;
  warnings: string[];
  errors: string[];
}

const isDesktop = process.env.NEXT_PUBLIC_DESKTOP_MODE === 'true';

function getTableLabel(table: string): string {
  return BACKUP_TABLE_LABELS[table as keyof typeof BACKUP_TABLE_LABELS] ?? table;
}

export default function BackupPage() {
  const { isAdmin } = useAuth();
  const [exporting, setExporting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreResult, setRestoreResult] = useState<RestoreResult | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [includeMedia, setIncludeMedia] = useState<IncludeMedia>('reference');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const autoBackupTriggered = useRef(false);

  const {
    schedule,
    setSchedule,
    recordBackup,
    isDue,
    nextDue,
    intervalLabel,
    INTERVAL_LABELS,
  } = useBackupSchedule();

  // ── Auto-download when backup is due ──────────────────────────────────
  useEffect(() => {
    if (!isDesktop && !isAdmin) return;
    if (isDue && schedule.autoDownload && !autoBackupTriggered.current) {
      autoBackupTriggered.current = true;
      toast.info('Đã đến lịch sao lưu tự động, đang tải xuống…');
      handleExport(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDue, schedule.autoDownload, isAdmin]);

  // ── Export handler ─────────────────────────────────────────────────────
  async function handleExport(isAuto = false) {
    setExporting(true);
    try {
      const res = await fetch('/api/backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ include_media: isAuto ? 'reference' : includeMedia }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Sao lưu thất bại');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const filename = `giapha-${new Date().toISOString().slice(0, 10)}.zip`;
      const a = document.createElement('a');
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
      recordBackup();
      toast.success('Sao lưu thành công! File đã được tải xuống.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sao lưu thất bại');
    } finally {
      setExporting(false);
    }
  }

  // ── Dry-run preview before destructive restore ─────────────────────────
  async function handleSelectRestoreFile(file: File) {
    setPreviewing(true);
    setRestoreResult(null);
    setPendingFile(file);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('dry_run', 'true');
      const res = await fetch('/api/backup/restore', { method: 'POST', body: formData });
      const data = await res.json();
      if (data && typeof data.dry_run === 'boolean') {
        setPreview(data as RestorePreview);
      } else {
        throw new Error(data?.error || 'Không thể kiểm tra file sao lưu');
      }
    } catch (err) {
      setPendingFile(null);
      setPreview(null);
      toast.error(err instanceof Error ? err.message : 'Không thể kiểm tra file sao lưu');
    } finally {
      setPreviewing(false);
    }
  }

  async function handleConfirmRestore() {
    if (!pendingFile || !preview?.ok) return;
    setRestoring(true);
    try {
      const formData = new FormData();
      formData.append('file', pendingFile);
      const res = await fetch('/api/backup/restore', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Khôi phục thất bại');
      setRestoreResult(data as RestoreResult);
      setPendingFile(null);
      setPreview(null);
      toast.success(`Khôi phục thành công — ${data.total_inserted} bản ghi`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Khôi phục thất bại');
    } finally {
      setRestoring(false);
    }
  }

  const closePreview = () => {
    if (restoring) return;
    setPendingFile(null);
    setPreview(null);
  };

  const formatDate = (d: Date | null | string) => {
    if (!d) return '—';
    const dt = typeof d === 'string' ? new Date(d) : d;
    if (Number.isNaN(dt.getTime())) return '—';
    return dt.toLocaleDateString('vi-VN', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });
  };

  if (!isDesktop && !isAdmin) {
    return (
      <div className="container max-w-2xl py-8">
        <div className="rounded-xl border p-8 text-center space-y-4">
          <p className="text-muted-foreground">
            Chỉ quản trị viên mới có quyền sao lưu và khôi phục dữ liệu hệ thống.
          </p>
          <Button asChild>
            <Link href="/">Về trang chủ</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="container max-w-2xl py-8 space-y-6">
      {/* ── Header ── */}
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <DatabaseBackup className="w-6 h-6" />
          Sao lưu &amp; Khôi phục
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Xuất toàn bộ 18 bảng dữ liệu gia phả ra một file ZIP duy nhất và kiểm tra trước khi khôi phục.
        </p>
      </div>

      {/* ── Due notification ── */}
      {isDue && !schedule.autoDownload && (
        <div className="flex items-start gap-3 p-4 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-700">
          <Clock className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-amber-800 dark:text-amber-200">
              Đã đến lịch sao lưu {intervalLabel.toLowerCase()}
            </p>
            <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
              Lần sao lưu gần nhất: {formatDate(schedule.lastBackupAt)}
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => handleExport()} disabled={exporting}>
            <Download className="w-3 h-3 mr-1.5" />
            Sao lưu ngay
          </Button>
        </div>
      )}

      {/* ── SECTION 1: SAO LƯU NGAY ── */}
      <div className="rounded-xl border p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center flex-shrink-0">
            <Download className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div>
            <h2 className="font-semibold text-lg">Sao lưu ngay</h2>
            <p className="text-sm text-muted-foreground">
              Tải xuống toàn bộ dữ liệu (bao gồm cài đặt dòng họ, bài viết, đơn ghi danh...) dưới dạng 1 file ZIP.
            </p>
          </div>
        </div>

        {isDesktop && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Tùy chọn hình ảnh:</p>
            <div className="grid grid-cols-3 gap-2">
              {([
                ['skip', 'Bỏ qua', 'Chỉ dữ liệu, không có ảnh'] as [IncludeMedia, string, string],
                ['reference', 'Liên kết', 'Lưu đường dẫn ảnh (khuyến nghị)'] as [IncludeMedia, string, string],
                ['inline', 'Nhúng ảnh', 'Đính kèm toàn bộ ảnh vào ZIP'] as [IncludeMedia, string, string],
              ]).map(([val, label, desc]) => (
                <button
                  key={val}
                  onClick={() => setIncludeMedia(val)}
                  className={`flex flex-col p-3 rounded-lg border-2 text-left transition-all ${
                    includeMedia === val
                      ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20'
                      : 'border-muted hover:border-muted-foreground/40'
                  }`}
                >
                  <span className="font-medium text-sm">{label}</span>
                  <span className="text-xs text-muted-foreground mt-0.5">{desc}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {!isDesktop && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-blue-50 dark:bg-blue-900/20 text-blue-800 dark:text-blue-200 text-xs">
            <Info className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>Chế độ Web: hỗ trợ xuất đầy đủ vượt mốc 1.000 dòng/bảng; ảnh được lưu dưới dạng đường dẫn Supabase Storage.</span>
          </div>
        )}

        <Button
          onClick={() => handleExport()}
          disabled={exporting}
          className="w-full h-11 text-base"
          size="lg"
        >
          {exporting ? (
            <><RefreshCw className="w-4 h-4 mr-2 animate-spin" />Đang xuất dữ liệu…</>
          ) : (
            <><Download className="w-4 h-4 mr-2" />Xuất sao lưu</>
          )}
        </Button>

        {schedule.lastBackupAt && (
          <p className="text-xs text-center text-muted-foreground">
            Sao lưu gần nhất: {formatDate(schedule.lastBackupAt)}
          </p>
        )}
      </div>

      {/* ── SECTION 2: KHÔI PHỤC ── */}
      <div className="rounded-xl border p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-orange-100 dark:bg-orange-900/30 flex items-center justify-center flex-shrink-0">
            <Upload className="w-5 h-5 text-orange-600 dark:text-orange-400" />
          </div>
          <div>
            <h2 className="font-semibold text-lg">Khôi phục dữ liệu</h2>
            <p className="text-sm text-muted-foreground">
              Chọn file ZIP đã sao lưu — hệ thống sẽ kiểm tra tính toàn vẹn và hiển thị xem trước trước khi ghi đè.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 dark:bg-red-900/20 text-red-800 dark:text-red-200 text-sm">
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>
            <strong>Lưu ý:</strong> Các bảng có mặt trong file sao lưu sẽ được thay thế hoàn toàn. Bản sao lưu cũ (13 bảng) vẫn giữ nguyên các bảng mới như Cài đặt dòng họ.
          </span>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".zip"
          className="sr-only"
          onChange={e => {
            const f = e.target.files?.[0];
            if (f) handleSelectRestoreFile(f);
            e.target.value = '';
          }}
          disabled={previewing || restoring}
        />

        <Button
          variant="outline"
          onClick={() => fileInputRef.current?.click()}
          disabled={previewing || restoring}
          className="w-full h-11 text-base border-dashed"
          size="lg"
        >
          {previewing ? (
            <><RefreshCw className="w-4 h-4 mr-2 animate-spin" />Đang kiểm tra file sao lưu…</>
          ) : restoring ? (
            <><RefreshCw className="w-4 h-4 mr-2 animate-spin" />Đang khôi phục…</>
          ) : (
            <><Upload className="w-4 h-4 mr-2" />Chọn file ZIP để kiểm tra &amp; khôi phục</>
          )}
        </Button>

        {restoreResult && (
          <div className="rounded-lg border p-4 space-y-3">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-medium">
              <CheckCircle2 className="w-4 h-4" />
              Khôi phục thành công — {restoreResult.total_inserted} bản ghi
              {restoreResult.mode && (
                <Badge variant="outline" className="ml-auto text-xs">
                  {restoreResult.mode === 'desktop' ? 'Desktop' : 'Web'}
                </Badge>
              )}
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1">
              {Object.entries(restoreResult.tables).map(([table, count]) => (
                <div key={table} className="flex justify-between text-xs py-0.5">
                  <span className="text-muted-foreground">{getTableLabel(table)}</span>
                  <span className="font-mono font-medium">{count}</span>
                </div>
              ))}
            </div>
            {restoreResult.warnings && restoreResult.warnings.length > 0 && (
              <div className="text-xs text-amber-700 dark:text-amber-300 space-y-0.5">
                <p className="font-medium flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" /> Lưu ý:
                </p>
                {restoreResult.warnings.slice(0, 5).map((w, i) => <p key={i}>{w}</p>)}
              </div>
            )}
            {restoreResult.errors && restoreResult.errors.length > 0 && (
              <div className="text-xs text-red-700 dark:text-red-300 space-y-0.5">
                <p className="font-medium flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" /> Lỗi khi ghi:
                </p>
                {restoreResult.errors.slice(0, 5).map((e, i) => <p key={i}>{e}</p>)}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── SECTION 3: TỰ ĐỘNG SAO LƯU ── */}
      <div className="rounded-xl border p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center flex-shrink-0">
            <Clock className="w-5 h-5 text-violet-600 dark:text-violet-400" />
          </div>
          <div>
            <h2 className="font-semibold text-lg">Tự động sao lưu</h2>
            <p className="text-sm text-muted-foreground">
              Nhắc nhở hoặc tự động tải xuống file sao lưu theo lịch định kỳ.
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">Tần suất sao lưu:</p>
          <div className="grid grid-cols-4 gap-2">
            {(Object.entries(INTERVAL_LABELS) as [BackupInterval, string][]).map(([val, label]) => (
              <button
                key={val}
                onClick={() => setSchedule({ interval: val })}
                className={`p-2.5 rounded-lg border-2 text-sm font-medium transition-all ${
                  schedule.interval === val
                    ? 'border-violet-500 bg-violet-50 dark:bg-violet-900/20 text-violet-700 dark:text-violet-300'
                    : 'border-muted hover:border-muted-foreground/40'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {schedule.interval !== 'off' && (
          <label className="flex items-center gap-3 cursor-pointer select-none">
            <div className="relative">
              <input
                type="checkbox"
                className="sr-only peer"
                checked={schedule.autoDownload}
                onChange={e => setSchedule({ autoDownload: e.target.checked })}
              />
              <div className="w-10 h-6 rounded-full bg-muted peer-checked:bg-violet-500 transition-colors" />
              <div className="absolute left-1 top-1 w-4 h-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-4" />
            </div>
            <div>
              <p className="text-sm font-medium">Tự động tải xuống khi đến lịch</p>
              <p className="text-xs text-muted-foreground">
                File sẽ được tải xuống tự động khi bạn mở trang này và đã đến lịch sao lưu
              </p>
            </div>
          </label>
        )}

        {schedule.interval !== 'off' && (
          <div className="rounded-lg bg-muted/50 p-3 space-y-1.5 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Lần sao lưu gần nhất</span>
              <span className="font-medium">{formatDate(schedule.lastBackupAt)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Lần sao lưu tiếp theo</span>
              <span className="font-medium">
                {nextDue ? formatDate(nextDue) : '—'}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-muted-foreground">Trạng thái</span>
              <Badge variant={isDue ? 'destructive' : 'secondary'} className="text-xs">
                {isDue ? 'Cần sao lưu' : 'Đã cập nhật'}
              </Badge>
            </div>
          </div>
        )}

        {schedule.interval === 'off' && (
          <p className="text-xs text-muted-foreground text-center">
            Chọn tần suất để bật tính năng tự động sao lưu.
          </p>
        )}
      </div>

      {/* ── Dry-run Restore Preview Dialog ── */}
      <Dialog open={!!preview} onOpenChange={(open) => { if (!open) closePreview(); }}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {preview?.ok ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-destructive" />
              )}
              Xem trước khôi phục dữ liệu
            </DialogTitle>
            <DialogDescription>
              File: <span className="font-medium text-foreground">{pendingFile?.name}</span>
              {preview?.version ? ` • Manifest v${preview.version}` : ''}
              {preview?.exported_at ? ` • Xuất lúc ${formatDate(preview.exported_at)}` : ''}
            </DialogDescription>
          </DialogHeader>

          {preview && (
            <div className="space-y-4 py-2">
              <div className="rounded-lg border p-3 space-y-2">
                <div className="flex justify-between text-sm font-medium">
                  <span>Tổng số bản ghi</span>
                  <span className="font-mono">{preview.total_rows}</span>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 pt-1 border-t">
                  {Object.entries(preview.tables).map(([table, count]) => (
                    <div key={table} className="flex justify-between text-xs py-0.5">
                      <span className="text-muted-foreground">{getTableLabel(table)}</span>
                      <span className="font-mono font-medium">{count}</span>
                    </div>
                  ))}
                </div>
              </div>

              {preview.warnings.length > 0 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-700 p-3 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" /> Lưu ý
                  </p>
                  {preview.warnings.map((w, i) => <p key={i}>• {w}</p>)}
                </div>
              )}

              {preview.errors.length > 0 && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive space-y-1">
                  <p className="font-semibold">Lỗi nghiêm trọng — không thể khôi phục:</p>
                  {preview.errors.map((e, i) => <p key={i}>• {e}</p>)}
                </div>
              )}
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={closePreview} disabled={restoring}>
              Hủy
            </Button>
            <Button
              variant="destructive"
              onClick={handleConfirmRestore}
              disabled={!preview?.ok || restoring}
            >
              {restoring ? (
                <><RefreshCw className="w-4 h-4 mr-2 animate-spin" />Đang khôi phục…</>
              ) : (
                'Xác nhận khôi phục'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
