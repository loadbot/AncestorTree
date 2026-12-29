/**
 * @project AncestorTree
 * @file src/app/(main)/tree/page.tsx
 * @description Family tree visualization page with prominent SVG/PNG & GEDCOM export + elderly mode
 * @version 2.2.0
 * @updated 2026-12-29
 */

'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useTreeData } from '@/hooks/use-families';
import { useElderly } from '@/contexts/elderly-context';
import { useAuth } from '@/components/auth/auth-provider';
import { generateGedcom, downloadGedcom } from '@/lib/gedcom-export';
import { ElderlyTreeView } from '@/components/tree/elderly-tree-view';
import type { TreeImageExportActions } from '@/components/tree/family-tree';
import { GitBranchPlus, Download, Loader2, List, ImageDown, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';

const FamilyTree = dynamic<{
  onExportActionsChange?: (actions: TreeImageExportActions | null) => void;
}>(
  () => import('@/components/tree/family-tree').then(m => ({ default: m.FamilyTree })),
  {
    ssr: false,
    loading: () => <Skeleton className="h-[60vh] w-full rounded-lg" />,
  }
);

export default function TreePage() {
  const { data: treeData } = useTreeData();
  const { elderlyMode } = useElderly();
  const { isAdmin, isEditor } = useAuth();
  const [isExporting, setIsExporting] = useState(false);
  const [imageExportActions, setImageExportActions] = useState<TreeImageExportActions | null>(null);
  const canExport = isAdmin || isEditor;

  const handleExport = () => {
    if (!treeData) {
      toast.error('Chưa có dữ liệu để xuất');
      return;
    }
    setIsExporting(true);
    try {
      const content = generateGedcom(treeData);
      downloadGedcom(content);
      toast.success('Xuất file GEDCOM thành công');
    } catch {
      toast.error('Lỗi khi xuất file');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="container mx-auto p-4 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            {elderlyMode ? <List className="h-6 w-6" /> : <GitBranchPlus className="h-6 w-6" />}
            {elderlyMode ? 'Danh sách thành viên theo đời' : 'Cây Gia Phả'}
          </h1>
          <p className="text-muted-foreground">
            {elderlyMode
              ? 'Xem danh sách thành viên phân theo từng đời — nhấn vào tên để xem chi tiết'
              : 'Sơ đồ phả hệ trực quan - Click vào từng thành viên để xem chi tiết'}
          </p>
        </div>
        {!elderlyMode && (
          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="default"
                  size="sm"
                  disabled={!imageExportActions?.ready || imageExportActions.isExportingImage}
                  title="Xuất ảnh sơ đồ cây (SVG vector hoặc PNG độ phân giải cao)"
                >
                  {imageExportActions?.isExportingImage ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <ImageDown className="h-4 w-4 mr-2" />
                  )}
                  Xuất ảnh (SVG/PNG)
                  <ChevronDown className="h-3.5 w-3.5 ml-1.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => imageExportActions?.exportSvg()}>
                  Ảnh vector SVG (in khổ lớn, không giới hạn)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void imageExportActions?.exportPng()}>
                  Ảnh PNG (độ phân giải cao)
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {canExport && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleExport}
                disabled={isExporting || !treeData}
              >
                {isExporting ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <Download className="h-4 w-4 mr-2" />
                )}
                Xuất GEDCOM
              </Button>
            )}
          </div>
        )}
      </div>

      {elderlyMode ? (
        <ElderlyTreeView />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Hướng dẫn</CardTitle>
            <CardDescription className="space-y-1">
              <span className="block sm:inline">
                • <span className="text-blue-500">Viền xanh</span> = Nam
                • <span className="text-pink-500">Viền hồng</span> = Nữ
              </span>
              <span className="block sm:inline">
                • <span className="text-pink-400">Đường hồng</span> = Vợ chồng
                • † = Đã mất
              </span>
              <span className="block text-xs mt-1">
                Trên mobile: kéo 1 ngón để di chuyển, chụm 2 ngón hoặc dùng nút +/- để thu phóng
              </span>
            </CardDescription>
          </CardHeader>
          <CardContent>
            <FamilyTree onExportActionsChange={setImageExportActions} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
