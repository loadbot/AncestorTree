/**
 * @project AncestorTree
 * @file src/components/tree/family-tree.tsx
 * @description Interactive family tree with O(N) layout, memoized pure-SVG rendering,
 *              smooth wheel zoom, unaccented search with keyboard nav, center-on-node,
 *              and configurable auto-collapse generation depth.
 * @version 3.0.0
 * @updated 2026-12-29
 */

'use client';

import { memo, useMemo, useState, useRef, useCallback, useEffect } from 'react';
import { useTreeData } from '@/hooks/use-families';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  ChevronDown,
  ChevronRight,
  Move,
  Maximize2,
  Users,
  ArrowUpFromLine,
  ArrowDownFromLine,
  Search,
  X,
  GitBranch,
  FileDown,
  BookText,
  Loader2,
  FileText,
  Crosshair,
  ImageDown,
} from 'lucide-react';
import type { Person } from '@/types';
import {
  exportTreeToPdf,
  exportFullGiaPha,
  getExportWarning,
  DEFAULT_FULL_OPTIONS,
  type FullGiaPhaOptions,
} from '@/lib/pdf-export';
import { exportTreeToSvg, exportTreeToPng } from '@/lib/tree-image-export';
import {
  exportFullGiaPhaWord,
  DEFAULT_FULL_WORD_OPTIONS,
  type FullGiaPhaWordOptions,
} from '@/lib/word-export';
import { removeVietnameseDiacritics } from '@/lib/format-utils';
import { useClanSettings } from '@/hooks/use-clan-settings';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  buildTreeLayout,
  computeCollapseNodesFromGeneration,
  findParentsWithChildren,
  getDefaultAutoCollapseGen,
  normalizeCollapseGen,
  COLLAPSE_GEN_STORAGE_KEY,
  DEFAULT_COLLAPSE_GEN,
  MINIMAP_HEIGHT,
  MINIMAP_WIDTH,
  NODE_HEIGHT,
  NODE_WIDTH,
  type TreeConnectionData,
  type TreeNodeData,
  type ViewMode,
} from './family-tree-layout';

const COLLAPSE_GEN_OPTIONS = [
  { value: '3', label: 'Từ đời 3' },
  { value: '4', label: 'Từ đời 4' },
  { value: '5', label: 'Từ đời 5' },
  { value: '6', label: 'Từ đời 6' },
  { value: '8', label: 'Từ đời 8' },
  { value: '10', label: 'Từ đời 10' },
  { value: '15', label: 'Mở hết' },
] as const;

function readSavedCollapseGen(): number | null {
  if (typeof window === 'undefined') return null;
  const raw = window.localStorage.getItem(COLLAPSE_GEN_STORAGE_KEY);
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? normalizeCollapseGen(parsed) : null;
}

// ═══════════════════════════════════════════════════════════════════════════
// Pure SVG Tree Node & Connection (Memoized — PDF/Word export safe)
// ═══════════════════════════════════════════════════════════════════════════

interface TreeNodeProps {
  node: TreeNodeData;
  onSelect: (person: Person) => void;
  onToggleCollapse: (personId: string) => void;
  isSelected: boolean;
}

/** Split a Vietnamese full name into at most 2 SVG text lines */
function wrapName(name: string, charsPerLine = 18): [string, string | null] {
  const words = name.split(' ');
  let line1 = '';
  let i = 0;
  for (; i < words.length; i++) {
    const next = line1 ? `${line1} ${words[i]}` : words[i];
    if (next.length > charsPerLine && line1) break;
    line1 = next;
  }
  if (i >= words.length) return [line1, null];
  const remaining = words.slice(i).join(' ');
  const line2 =
    remaining.length > charsPerLine
      ? remaining.substring(0, charsPerLine - 1) + '\u2026'
      : remaining;
  return [line1, line2];
}

const TreeNode = memo(function TreeNode({
  node,
  onSelect,
  onToggleCollapse,
  isSelected,
}: TreeNodeProps) {
  const { person, x, y, isCollapsed, hasChildren } = node;

  // Pure SVG — hardcoded hex colours survive SVG serialization for PDF/Word even in Dark Mode
  const isMale = person.gender === 1;
  const nodeBg = isMale ? '#eff6ff' : '#fff1f2';
  const nodeBorder = isSelected ? '#6366f1' : isMale ? '#93c5fd' : '#fda4af';
  const borderWidth = isSelected ? 2.5 : 1.5;
  const avatarBg = isMale ? '#bfdbfe' : '#fecdd3';
  const textFill = '#1f2937';
  const mutedFill = '#6b7280';
  const btnBorder = isMale ? '#93c5fd' : '#fda4af';

  const words = person.display_name.trim().split(' ');
  const initial = (words[words.length - 1]?.[0] ?? '?').toUpperCase();
  const [line1, line2] = wrapName(person.display_name);
  const cx = x + NODE_WIDTH / 2;

  const avatarCY = y + 24;
  const avatarR = 13;
  const nameLine1Y = line2 ? y + 50 : y + 56;
  const nameLine2Y = y + 65;
  const deadY = y + NODE_HEIGHT - 9;
  const btnCY = y + NODE_HEIGHT;
  const btnR = 9;
  const FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif";

  return (
    <g>
      <rect
        x={x}
        y={y}
        width={NODE_WIDTH}
        height={NODE_HEIGHT}
        rx={8}
        fill={nodeBg}
        stroke={nodeBorder}
        strokeWidth={borderWidth}
        style={{ cursor: 'pointer' }}
        onClick={() => onSelect(person)}
      />

      <circle
        cx={cx}
        cy={avatarCY}
        r={avatarR}
        fill={avatarBg}
        style={{ cursor: 'pointer' }}
        onClick={() => onSelect(person)}
      />
      <text
        x={cx}
        y={avatarCY + 5}
        textAnchor="middle"
        fontSize={13}
        fontWeight="700"
        fill={textFill}
        fontFamily={FONT}
        style={{ cursor: 'pointer', userSelect: 'none' }}
        onClick={() => onSelect(person)}
      >
        {initial}
      </text>

      <text
        x={cx}
        y={nameLine1Y}
        textAnchor="middle"
        fontSize={11}
        fontWeight="500"
        fill={textFill}
        fontFamily={FONT}
        style={{ cursor: 'pointer', userSelect: 'none' }}
        onClick={() => onSelect(person)}
      >
        {line1}
      </text>

      {line2 && (
        <text
          x={cx}
          y={nameLine2Y}
          textAnchor="middle"
          fontSize={11}
          fontWeight="500"
          fill={textFill}
          fontFamily={FONT}
          style={{ cursor: 'pointer', userSelect: 'none' }}
          onClick={() => onSelect(person)}
        >
          {line2}
        </text>
      )}

      {!person.is_living && (
        <text
          x={cx}
          y={deadY}
          textAnchor="middle"
          fontSize={9}
          fill={mutedFill}
          fontFamily={FONT}
          style={{ cursor: 'pointer', userSelect: 'none' }}
          onClick={() => onSelect(person)}
        >
          {`\u2020 ${person.death_year ?? ''}`}
        </text>
      )}

      {isSelected && (
        <rect
          x={x - 3}
          y={y - 3}
          width={NODE_WIDTH + 6}
          height={NODE_HEIGHT + 6}
          rx={11}
          fill="none"
          stroke="#6366f1"
          strokeWidth={1.5}
          strokeDasharray="5 3"
          opacity={0.6}
          style={{ pointerEvents: 'none' }}
        />
      )}

      {hasChildren && (
        <g
          style={{ cursor: 'pointer' }}
          onClick={(e) => {
            e.stopPropagation();
            onToggleCollapse(person.id);
          }}
        >
          <circle cx={cx} cy={btnCY} r={btnR} fill="white" stroke={btnBorder} strokeWidth={1.5} />
          <text
            x={cx}
            y={btnCY + 5}
            textAnchor="middle"
            fontSize={14}
            fontWeight="bold"
            fill={mutedFill}
            fontFamily={FONT}
            style={{ userSelect: 'none' }}
          >
            {isCollapsed ? '+' : '\u2212'}
          </text>
        </g>
      )}
    </g>
  );
});

interface TreeConnectionProps {
  connection: TreeConnectionData;
}

const TreeConnection = memo(function TreeConnection({ connection }: TreeConnectionProps) {
  const { x1, y1, x2, y2, type } = connection;

  if (type === 'couple') {
    return (
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#f472b6" strokeWidth={2} />
    );
  }

  const midY = y1 + (y2 - y1) / 2;
  return (
    <path
      d={`M ${x1} ${y1} L ${x1} ${midY} L ${x2} ${midY} L ${x2} ${y2}`}
      fill="none"
      stroke="#9ca3af"
      strokeWidth={1.5}
    />
  );
});

// ═══════════════════════════════════════════════════════════════════════════
// Minimap Component
// ═══════════════════════════════════════════════════════════════════════════

interface MinimapProps {
  nodes: TreeNodeData[];
  viewBox: { x: number; y: number; width: number; height: number };
  treeWidth: number;
  treeHeight: number;
  onViewportClick: (x: number, y: number) => void;
}

const Minimap = memo(function Minimap({
  nodes,
  viewBox,
  treeWidth,
  treeHeight,
  onViewportClick,
}: MinimapProps) {
  const safeW = Math.max(treeWidth, 1);
  const safeH = Math.max(treeHeight, 1);
  const scaleX = MINIMAP_WIDTH / safeW;
  const scaleY = MINIMAP_HEIGHT / safeH;
  const mapScale = Math.min(scaleX, scaleY) * 0.9;

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / mapScale;
    const y = (e.clientY - rect.top) / mapScale;
    onViewportClick(x, y);
  };

  return (
    <div
      className="absolute bottom-4 right-4 bg-background/90 border rounded-lg p-2 shadow-lg"
      data-html2canvas-ignore="true"
    >
      <svg
        width={MINIMAP_WIDTH}
        height={MINIMAP_HEIGHT}
        className="cursor-pointer"
        onClick={handleClick}
      >
        <g transform={`scale(${mapScale})`}>
          {nodes.map((node) => (
            <circle
              key={node.person.id}
              cx={node.x + NODE_WIDTH / 2}
              cy={node.y + NODE_HEIGHT / 2}
              r={4 / mapScale}
              className={node.person.gender === 1 ? 'fill-blue-400' : 'fill-pink-400'}
            />
          ))}
          <rect
            x={viewBox.x}
            y={viewBox.y}
            width={viewBox.width}
            height={viewBox.height}
            fill="none"
            stroke="hsl(var(--primary))"
            strokeWidth={2 / mapScale}
            className="opacity-50"
          />
        </g>
      </svg>
    </div>
  );
});

// ═══════════════════════════════════════════════════════════════════════════
// Main Family Tree Component
// ═══════════════════════════════════════════════════════════════════════════

export interface TreeImageExportActions {
  exportSvg: () => void;
  exportPng: () => Promise<void>;
  isExportingImage: boolean;
  ready: boolean;
}

export function FamilyTree({
  onExportActionsChange,
}: {
  onExportActionsChange?: (actions: TreeImageExportActions | null) => void;
} = {}) {
  const { data, isLoading, error } = useTreeData();

  const [scale, setScale] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 0.7 : 1
  );
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef({ x: 0, y: 0 });

  const [selectedPerson, setSelectedPerson] = useState<Person | null>(null);
  const [savedCollapseGen, setSavedCollapseGen] = useState<number | null>(readSavedCollapseGen);
  const [manualCollapsedNodes, setManualCollapsedNodes] = useState<Set<string> | null>(null);

  const [viewMode, setViewMode] = useState<ViewMode>('all');
  const [showMinimap, setShowMinimap] = useState(true);
  const [filterRootId, setFilterRootId] = useState<string | null>(() =>
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('root')
      : null
  );

  // Unaccented search + keyboard navigation
  const [filterSearch, setFilterSearch] = useState('');
  const [filterDropdownOpen, setFilterDropdownOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);

  const { data: clanSettings } = useClanSettings();
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const [containerSize, setContainerSize] = useState({ width: 800, height: 600 });

  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingFull, setIsExportingFull] = useState(false);
  const [isExportingWord, setIsExportingWord] = useState(false);
  const [isExportingImage, setIsExportingImage] = useState(false);
  const [showExportDialog, setShowExportDialog] = useState(false);
  const [showWordDialog, setShowWordDialog] = useState(false);
  const [exportOptions, setExportOptions] = useState<FullGiaPhaOptions>(DEFAULT_FULL_OPTIONS);
  const [wordExportOptions, setWordExportOptions] =
    useState<FullGiaPhaWordOptions>(DEFAULT_FULL_WORD_OPTIONS);

  const pinchStateRef = useRef<{
    initialDist: number;
    initialScale: number;
    startPanX: number;
    startPanY: number;
    startMidX: number;
    startMidY: number;
  } | null>(null);
  const isPanningRef = useRef(false);
  const scaleRef = useRef(scale);
  const panRef = useRef(pan);

  useEffect(() => {
    scaleRef.current = scale;
  }, [scale]);

  useEffect(() => {
    panRef.current = pan;
  }, [pan]);

  // Effective auto-collapse generation (user preference > smart default for large trees)
  const activeCollapseGen = useMemo(() => {
    if (savedCollapseGen !== null) return savedCollapseGen;
    if (data) return getDefaultAutoCollapseGen(data);
    return DEFAULT_COLLAPSE_GEN;
  }, [savedCollapseGen, data]);

  // Derived collapsed set avoids setState inside useEffect on first data load
  const collapsedNodes = useMemo(() => {
    if (manualCollapsedNodes !== null) return manualCollapsedNodes;
    if (!data) return new Set<string>();
    return computeCollapseNodesFromGeneration(data, activeCollapseGen);
  }, [manualCollapsedNodes, data, activeCollapseGen]);

  // Track container size via ResizeObserver
  const containerCallbackRef = useCallback((node: HTMLDivElement | null) => {
    containerRef.current = node;
    setContainerEl(node);
  }, []);

  useEffect(() => {
    if (!containerEl) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerSize({ width: entry.contentRect.width, height: entry.contentRect.height });
      }
    });
    observer.observe(containerEl);
    return () => observer.disconnect();
  }, [containerEl]);

  // Non-passive native wheel listener for smooth zoom without page scrolling
  useEffect(() => {
    if (!containerEl) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 0.92 : 1.08;
      setScale((prev) => Math.max(0.25, Math.min(2.5, Number((prev * factor).toFixed(3)))));
    };
    containerEl.addEventListener('wheel', onWheel, { passive: false });
    return () => containerEl.removeEventListener('wheel', onWheel);
  }, [containerEl]);

  // Non-passive native touchmove listener for 2-finger pinch-to-zoom and 1-finger pan
  useEffect(() => {
    if (!containerEl) return;
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStateRef.current) {
        e.preventDefault();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
        if (dist <= 0 || pinchStateRef.current.initialDist <= 0) return;

        const rect = containerEl.getBoundingClientRect();
        const curMidX = (t0.clientX + t1.clientX) / 2 - rect.left;
        const curMidY = (t0.clientY + t1.clientY) / 2 - rect.top;

        const { initialDist, initialScale, startPanX, startPanY, startMidX, startMidY } =
          pinchStateRef.current;
        const nextScale = Math.max(
          0.25,
          Math.min(2.5, Number((initialScale * (dist / initialDist)).toFixed(3)))
        );
        const ratio = nextScale / initialScale;
        const nextPan = {
          x: curMidX - (startMidX - startPanX) * ratio,
          y: curMidY - (startMidY - startPanY) * ratio,
        };
        scaleRef.current = nextScale;
        panRef.current = nextPan;
        setScale(nextScale);
        setPan(nextPan);
      } else if (e.touches.length === 1 && isPanningRef.current) {
        e.preventDefault();
        const nextPan = {
          x: e.touches[0].clientX - panStartRef.current.x,
          y: e.touches[0].clientY - panStartRef.current.y,
        };
        panRef.current = nextPan;
        setPan(nextPan);
      }
    };
    containerEl.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => containerEl.removeEventListener('touchmove', onTouchMove);
  }, [containerEl]);

  // Precompute normalized search index once per data load
  const searchIndex = useMemo(() => {
    if (!data?.people) return [];
    return data.people.map((person) => ({
      person,
      normalized: removeVietnameseDiacritics(person.display_name),
    }));
  }, [data]);

  const searchMatches = useMemo(() => {
    const trimmed = filterSearch.trim();
    if (trimmed.length < 2) return [];
    const needle = removeVietnameseDiacritics(trimmed);
    const out: Person[] = [];
    for (const entry of searchIndex) {
      if (entry.normalized.includes(needle)) {
        out.push(entry.person);
        if (out.length >= 12) break;
      }
    }
    return out;
  }, [filterSearch, searchIndex]);

  const handleSetFilterRoot = useCallback((person: Person | null) => {
    setFilterRootId(person?.id ?? null);
    setFilterSearch('');
    setFilterDropdownOpen(false);
    setHighlightIndex(0);
    setPan({ x: 0, y: 0 });
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (person) params.set('root', person.id);
      else params.delete('root');
      window.history.replaceState(
        null,
        '',
        params.toString() ? `?${params.toString()}` : window.location.pathname
      );
    }
  }, []);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!filterDropdownOpen || searchMatches.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIndex((prev) => (prev + 1) % searchMatches.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex((prev) => (prev - 1 + searchMatches.length) % searchMatches.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = searchMatches[highlightIndex] ?? searchMatches[0];
      if (target) handleSetFilterRoot(target);
    } else if (e.key === 'Escape') {
      setFilterDropdownOpen(false);
    }
  };

  const handleCollapseGenChange = useCallback(
    (value: string) => {
      const nextGen = normalizeCollapseGen(Number(value));
      setSavedCollapseGen(nextGen);
      setManualCollapsedNodes(null);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(COLLAPSE_GEN_STORAGE_KEY, String(nextGen));
      }
      if (data && nextGen < DEFAULT_COLLAPSE_GEN) {
        const count = computeCollapseNodesFromGeneration(data, nextGen).size;
        toast.info(`Tự thu gọn từ đời ${nextGen} (${count} nhánh)`);
      }
    },
    [data]
  );

  const filterRootPerson = filterRootId
    ? data?.people.find((p) => p.id === filterRootId) ?? null
    : null;

  // O(N) indexed layout computation
  const layout = useMemo(() => {
    if (!data || data.people.length === 0) return null;
    return buildTreeLayout(data, collapsedNodes, viewMode, selectedPerson?.id || null, filterRootId);
  }, [data, collapsedNodes, viewMode, selectedPerson?.id, filterRootId]);

  const handleSelectPerson = useCallback((person: Person) => {
    setSelectedPerson(person);
  }, []);

  const handleToggleCollapse = useCallback(
    (personId: string) => {
      setManualCollapsedNodes((prev) => {
        const base = prev ?? collapsedNodes;
        const next = new Set(base);
        if (next.has(personId)) next.delete(personId);
        else next.add(personId);
        return next;
      });
    },
    [collapsedNodes]
  );

  const handleExpandAll = useCallback(() => {
    setManualCollapsedNodes(new Set());
  }, []);

  const handleCollapseAll = useCallback(() => {
    if (!data) return;
    let minGen = Infinity;
    for (const p of data.people) {
      const g = p.generation || 1;
      if (g < minGen) minGen = g;
    }
    const parents = findParentsWithChildren(data);
    const toCollapse = new Set<string>();
    for (const person of data.people) {
      if ((person.generation || 1) > minGen && parents.has(person.id)) {
        toCollapse.add(person.id);
      }
    }
    setManualCollapsedNodes(toCollapse);
  }, [data]);

  // Center viewport on a specific person node
  const handleCenterOnPerson = useCallback(
    (personId: string) => {
      if (!layout) return;
      const node = layout.nodes.find((n) => n.person.id === personId);
      if (!node) return;
      const nodeCenterX = (node.x + layout.offsetX + NODE_WIDTH / 2) * scale;
      const nodeCenterY = (node.y + NODE_HEIGHT / 2) * scale;
      setPan({
        x: containerSize.width / 2 - nodeCenterX,
        y: containerSize.height / 2 - nodeCenterY,
      });
    },
    [layout, scale, containerSize]
  );

  // Memoized SVG scene so pan/zoom only updates outer transform attribute
  const svgScene = useMemo(() => {
    if (!layout) return null;
    const selectedId = selectedPerson?.id ?? null;
    return (
      <>
        {layout.connections.map((conn) => (
          <TreeConnection key={conn.id} connection={conn} />
        ))}
        {layout.nodes.map((node) => (
          <TreeNode
            key={node.person.id}
            node={node}
            onSelect={handleSelectPerson}
            onToggleCollapse={handleToggleCollapse}
            isSelected={selectedId === node.person.id}
          />
        ))}
      </>
    );
  }, [layout, selectedPerson?.id, handleSelectPerson, handleToggleCollapse]);

  // PDF & Word export handlers
  const handleExportPdf = useCallback(async () => {
    if (!containerRef.current || !layout) return;

    const warning = getExportWarning(layout.nodes.length);
    if (warning && layout.nodes.length > 100) {
      toast.warning(warning);
      return;
    }
    if (warning) toast.info(warning);

    setIsExportingPdf(true);
    try {
      await exportTreeToPdf(containerRef.current, layout.width, layout.height, layout.offsetX, {
        pageSize: layout.nodes.length > 30 ? 'a2' : 'a3',
      });
      toast.success('Xuất PDF thành công');
    } catch (err) {
      console.error('[PDF export]', err);
      toast.error('Lỗi khi xuất PDF. Vui lòng thử lại.');
    } finally {
      setIsExportingPdf(false);
    }
  }, [layout]);

  const handleExportFullGiaPhaWord = useCallback(async () => {
    if (!containerRef.current || !layout || !data) return;
    setShowWordDialog(false);

    const warning = getExportWarning(layout.nodes.length);
    if (warning && layout.nodes.length > 100) {
      toast.warning(warning);
      return;
    }
    if (warning) toast.info(warning);

    setIsExportingWord(true);
    try {
      await exportFullGiaPhaWord(
        containerRef.current,
        layout.width,
        layout.height,
        layout.offsetX,
        data,
        clanSettings ?? null,
        wordExportOptions,
      );
      toast.success('Xuất Gia Phả Word thành công');
    } catch (err) {
      console.error('[Word export]', err);
      toast.error('Lỗi khi xuất Gia Phả Word. Vui lòng thử lại.');
    } finally {
      setIsExportingWord(false);
    }
  }, [layout, data, clanSettings, wordExportOptions]);

  const handleExportFullGiaPha = useCallback(async () => {
    if (!containerRef.current || !layout || !data) return;
    setShowExportDialog(false);
    setIsExportingFull(true);
    try {
      await exportFullGiaPha(
        containerRef.current,
        layout.width,
        layout.height,
        layout.offsetX,
        data,
        clanSettings ?? null,
        exportOptions,
      );
      toast.success('Xuất Gia Phả PDF thành công');
    } catch (err) {
      console.error('[Full PDF export]', err);
      toast.error('Lỗi khi xuất Gia Phả PDF. Vui lòng thử lại.');
    } finally {
      setIsExportingFull(false);
    }
  }, [layout, data, clanSettings, exportOptions]);

  const handleExportSvg = useCallback(() => {
    if (!containerRef.current || !layout) return;
    try {
      exportTreeToSvg(containerRef.current, layout.width, layout.height, layout.offsetX, {
        title: clanSettings?.clan_full_name || 'Gia Phả Điện Tử',
        subtitle: `${layout.nodes.length} thành viên`,
      });
      toast.success('Đã tải xuống sơ đồ SVG (không giới hạn thành viên)');
    } catch (err) {
      console.error('[SVG export]', err);
      toast.error(err instanceof Error ? err.message : 'Lỗi khi xuất SVG.');
    }
  }, [layout, clanSettings]);

  const handleExportPng = useCallback(async () => {
    if (!containerRef.current || !layout) return;
    setIsExportingImage(true);
    try {
      const result = await exportTreeToPng(
        containerRef.current,
        layout.width,
        layout.height,
        layout.offsetX,
        {
          title: clanSettings?.clan_full_name || 'Gia Phả Điện Tử',
          subtitle: `${layout.nodes.length} thành viên`,
        }
      );
      toast.success(`Đã xuất ảnh PNG (${result.width}×${result.height}px)`);
    } catch (err) {
      console.error('[PNG export]', err);
      toast.error(err instanceof Error ? err.message : 'Lỗi khi xuất PNG.');
    } finally {
      setIsExportingImage(false);
    }
  }, [layout, clanSettings]);

  useEffect(() => {
    if (!onExportActionsChange) return;
    onExportActionsChange({
      exportSvg: handleExportSvg,
      exportPng: handleExportPng,
      isExportingImage,
      ready: Boolean(layout),
    });
  }, [onExportActionsChange, handleExportSvg, handleExportPng, isExportingImage, layout]);

  useEffect(() => {
    if (!onExportActionsChange) return;
    return () => onExportActionsChange(null);
  }, [onExportActionsChange]);

  // Zoom / pan handlers
  const handleZoomIn = () => setScale((s) => Math.min(2.5, Number((s + 0.1).toFixed(2))));
  const handleZoomOut = () => setScale((s) => Math.max(0.25, Number((s - 0.1).toFixed(2))));
  const handleReset = () => {
    setScale(1);
    setPan({ x: 0, y: 0 });
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 0) {
      setIsPanning(true);
      panStartRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isPanning) {
      setPan({
        x: e.clientX - panStartRef.current.x,
        y: e.clientY - panStartRef.current.y,
      });
    }
  };

  const handleMouseUp = () => setIsPanning(false);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && containerRef.current) {
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const initialDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const rect = containerRef.current.getBoundingClientRect();
      pinchStateRef.current = {
        initialDist,
        initialScale: scaleRef.current,
        startPanX: panRef.current.x,
        startPanY: panRef.current.y,
        startMidX: (t0.clientX + t1.clientX) / 2 - rect.left,
        startMidY: (t0.clientY + t1.clientY) / 2 - rect.top,
      };
      isPanningRef.current = false;
      setIsPanning(false);
    } else if (e.touches.length === 1) {
      pinchStateRef.current = null;
      isPanningRef.current = true;
      setIsPanning(true);
      panStartRef.current = {
        x: e.touches[0].clientX - panRef.current.x,
        y: e.touches[0].clientY - panRef.current.y,
      };
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      // Transition cleanly from 2-finger pinch back to 1-finger pan without jumping
      pinchStateRef.current = null;
      isPanningRef.current = true;
      setIsPanning(true);
      panStartRef.current = {
        x: e.touches[0].clientX - panRef.current.x,
        y: e.touches[0].clientY - panRef.current.y,
      };
      return;
    }
    pinchStateRef.current = null;
    isPanningRef.current = false;
    setIsPanning(false);
  };

  const handleMinimapClick = useCallback(
    (x: number, y: number) => {
      if (!layout) return;
      setPan({
        x: containerSize.width / 2 - x * scale,
        y: containerSize.height / 2 - y * scale,
      });
    },
    [layout, containerSize, scale]
  );

  const handleViewModeChange = (mode: ViewMode) => {
    setViewMode(mode);
    if (mode !== 'all' && !selectedPerson && data?.people.length) {
      setSelectedPerson(data.people[0]);
    }
  };

  const collapseSelectValue = COLLAPSE_GEN_OPTIONS.some(
    (o) => Number(o.value) === activeCollapseGen
  )
    ? String(activeCollapseGen)
    : String(DEFAULT_COLLAPSE_GEN);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="space-y-4 text-center">
          <Skeleton className="h-8 w-48 mx-auto" />
          <Skeleton className="h-64 w-96" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <Card className="border-destructive">
        <CardContent className="py-12 text-center">
          <p className="text-destructive">Lỗi khi tải dữ liệu: {error.message}</p>
        </CardContent>
      </Card>
    );
  }

  if (!layout || layout.nodes.length === 0) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-muted-foreground">
          <p>Chưa có dữ liệu để hiển thị cây gia phả</p>
          <Button asChild variant="link" className="mt-2">
            <Link href="/people/new">Thêm thành viên đầu tiên</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const viewBox = {
    x: -pan.x / scale - layout.offsetX,
    y: -pan.y / scale,
    width: containerSize.width / scale,
    height: containerSize.height / scale,
  };

  return (
    <div className="space-y-4">
      {/* Branch filter with unaccented Vietnamese search */}
      <div className="flex flex-wrap items-center gap-2 p-3 bg-muted/40 rounded-lg border border-dashed">
        <GitBranch className="h-4 w-4 text-muted-foreground shrink-0" />
        <span className="text-sm font-medium shrink-0">Xem nhánh từ:</span>

        {filterRootPerson ? (
          <div className="flex items-center gap-2 bg-primary/10 border border-primary/30 rounded-md px-3 py-1">
            <span className="text-sm font-medium">{filterRootPerson.display_name}</span>
            <span className="text-xs text-muted-foreground">Đời {filterRootPerson.generation}</span>
            <button
              onClick={() => handleSetFilterRoot(null)}
              className="ml-1 text-muted-foreground hover:text-foreground"
              aria-label="Xóa lọc nhánh"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <div className="relative">
            <div className="relative">
              <Search className="absolute left-2.5 top-1.5 h-3.5 w-3.5 text-muted-foreground" />
              <input
                type="text"
                placeholder="Tìm (có hoặc không dấu)..."
                value={filterSearch}
                onChange={(e) => {
                  setFilterSearch(e.target.value);
                  setFilterDropdownOpen(e.target.value.trim().length >= 2);
                  setHighlightIndex(0);
                }}
                onKeyDown={handleSearchKeyDown}
                onFocus={() => filterSearch.trim().length >= 2 && setFilterDropdownOpen(true)}
                onBlur={() => setTimeout(() => setFilterDropdownOpen(false), 200)}
                className="pl-8 pr-3 py-1 text-sm border rounded-md bg-background w-56 focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            {filterDropdownOpen && (
              <div className="absolute z-50 top-full mt-1 bg-background border rounded-md shadow-lg w-72 max-h-56 overflow-y-auto">
                {searchMatches.length === 0 ? (
                  <p className="px-3 py-2 text-xs text-muted-foreground">Không tìm thấy thành viên</p>
                ) : (
                  searchMatches.map((person, index) => (
                    <button
                      key={person.id}
                      onMouseDown={() => handleSetFilterRoot(person)}
                      onMouseEnter={() => setHighlightIndex(index)}
                      className={`w-full text-left flex items-center gap-2 px-3 py-2 transition-colors ${
                        index === highlightIndex ? 'bg-muted' : 'hover:bg-muted/60'
                      }`}
                    >
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-medium shrink-0 ${
                          person.gender === 1
                            ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                            : 'bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300'
                        }`}
                      >
                        {person.display_name.trim().split(' ').slice(-1)[0]?.[0] ?? '?'}
                      </div>
                      <div>
                        <p className="text-xs font-medium">{person.display_name}</p>
                        <p className="text-[10px] text-muted-foreground">
                          Đời {person.generation}
                          {person.birth_year ? ` · ${person.birth_year}` : ''}
                        </p>
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        <span className="text-xs text-muted-foreground ml-auto">
          {filterRootPerson
            ? `Nhánh ${filterRootPerson.display_name} · Đời ${filterRootPerson.generation} · ${layout.nodes.length} người`
            : `Đang hiển thị: ${layout.nodes.length}/${data?.people.length ?? 0} thành viên`}
        </span>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Zoom controls */}
        <div className="flex items-center gap-1 border rounded-lg p-1">
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={handleZoomOut} title="Thu nhỏ">
            <ZoomOut className="h-4 w-4" />
          </Button>
          <span className="text-sm w-12 text-center">{Math.round(scale * 100)}%</span>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={handleZoomIn} title="Phóng to">
            <ZoomIn className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={handleReset} title="Đặt lại góc nhìn">
            <RotateCcw className="h-4 w-4" />
          </Button>
        </div>

        {/* View mode filter */}
        <Select value={viewMode} onValueChange={(v) => handleViewModeChange(v as ViewMode)}>
          <SelectTrigger className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              <span className="flex items-center gap-2">
                <Users className="h-4 w-4" />
                Tất cả
              </span>
            </SelectItem>
            <SelectItem value="ancestors">
              <span className="flex items-center gap-2">
                <ArrowUpFromLine className="h-4 w-4" />
                Tổ tiên
              </span>
            </SelectItem>
            <SelectItem value="descendants">
              <span className="flex items-center gap-2">
                <ArrowDownFromLine className="h-4 w-4" />
                Con cháu
              </span>
            </SelectItem>
          </SelectContent>
        </Select>

        {/* Auto-collapse depth selector */}
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-muted-foreground hidden sm:inline">Thu gọn:</span>
          <Select value={collapseSelectValue} onValueChange={handleCollapseGenChange}>
            <SelectTrigger className="w-28 h-9 text-xs" title="Chọn đời bắt đầu tự thu gọn">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {COLLAPSE_GEN_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Expand / Collapse all */}
        <div className="flex items-center gap-1 border rounded-lg p-1">
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={handleExpandAll}>
            <ChevronDown className="h-3 w-3 mr-1" />
            Mở rộng
          </Button>
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={handleCollapseAll}>
            <ChevronRight className="h-3 w-3 mr-1" />
            Thu gọn
          </Button>
        </div>

        {/* Toggle minimap */}
        <Button
          variant={showMinimap ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => setShowMinimap(!showMinimap)}
          className="hidden md:flex"
        >
          <Maximize2 className="h-4 w-4 mr-2" />
          Minimap
        </Button>

        {/* Unlimited SVG & high-res PNG export (desktop & mobile) */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              disabled={isExportingImage || !layout}
              title="Xuất ảnh sơ đồ cây (SVG vector hoặc PNG độ phân giải cao)"
            >
              {isExportingImage ? (
                <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
              ) : (
                <ImageDown className="h-4 w-4 mr-1.5" />
              )}
              <span>Xuất ảnh (SVG/PNG)</span>
              <ChevronDown className="h-3.5 w-3.5 ml-1" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={handleExportSvg}>
              Ảnh vector SVG (in khổ lớn, không giới hạn)
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void handleExportPng()}>
              Ảnh PNG (độ phân giải cao)
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Tree-only PDF export */}
        <Button
          variant="ghost"
          size="sm"
          onClick={handleExportPdf}
          disabled={isExportingPdf || isExportingFull || isExportingWord || !layout}
          className="hidden md:flex"
          title="Xuất sơ đồ cây (PDF)"
        >
          {isExportingPdf ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : (
            <FileDown className="h-4 w-4 mr-2" />
          )}
          PDF
        </Button>

        {/* Full genealogy PDF export */}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowExportDialog(true)}
          disabled={isExportingFull || isExportingPdf || isExportingWord || !layout}
          className="hidden md:flex"
          title="Xuất đầy đủ Gia Phả (bìa + lịch sử + cây + lý lịch thành viên)"
        >
          {isExportingFull ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : (
            <BookText className="h-4 w-4 mr-2" />
          )}
          Xuất Gia Phả PDF
        </Button>

        {/* Full genealogy WORD export */}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowWordDialog(true)}
          disabled={isExportingWord || isExportingFull || isExportingPdf || !layout}
          className="hidden md:flex"
          title="Xuất đầy đủ Gia Phả ra định dạng Word (.docx)"
        >
          {isExportingWord ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : (
            <FileText className="h-4 w-4 mr-2 text-blue-700 dark:text-blue-400" />
          )}
          Xuất Gia Phả Word
        </Button>

        {/* Pan indicator */}
        <div className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
          <Move className="h-3 w-3" />
          <span className="hidden sm:inline">Kéo để di chuyển</span>
        </div>
      </div>

      {/* View mode info */}
      {viewMode !== 'all' && selectedPerson && (
        <div className="flex items-center gap-2">
          <Badge variant="secondary">
            {viewMode === 'ancestors' ? 'Tổ tiên của' : 'Con cháu của'}: {selectedPerson.display_name}
          </Badge>
          <Button variant="ghost" size="sm" onClick={() => setViewMode('all')}>
            Xem tất cả
          </Button>
        </div>
      )}

      {/* Tree container */}
      <div
        ref={containerCallbackRef}
        className="border rounded-lg bg-muted/30 overflow-hidden relative select-none touch-none"
        style={{ height: '60vh', cursor: isPanning ? 'grabbing' : 'grab' }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        <svg width="100%" height="100%" style={{ minWidth: '100%', minHeight: '100%' }}>
          <g transform={`translate(${pan.x}, ${pan.y}) scale(${scale})`}>
            <g transform={`translate(${layout.offsetX}, 0)`}>{svgScene}</g>
          </g>
        </svg>

        {showMinimap && layout.nodes.length > 3 && (
          <Minimap
            nodes={layout.nodes}
            viewBox={viewBox}
            treeWidth={layout.width}
            treeHeight={layout.height}
            onViewportClick={handleMinimapClick}
          />
        )}
      </div>

      {/* Selected person info */}
      {selectedPerson && (
        <Card>
          <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Avatar className="h-10 w-10">
                <AvatarImage src={selectedPerson.avatar_url} />
                <AvatarFallback>{selectedPerson.display_name.charAt(0)}</AvatarFallback>
              </Avatar>
              <div>
                <h3 className="font-semibold">{selectedPerson.display_name}</h3>
                <p className="text-sm text-muted-foreground">
                  Đời {selectedPerson.generation}
                  {selectedPerson.chi && ` • Chi ${selectedPerson.chi}`}
                  {!selectedPerson.is_living && ' • Đã mất'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleCenterOnPerson(selectedPerson.id)}
                title="Căn giữa thành viên trên sơ đồ"
              >
                <Crosshair className="h-4 w-4 mr-1" />
                <span className="hidden sm:inline">Định vị</span>
              </Button>
              {viewMode === 'all' && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleViewModeChange('ancestors')}
                  >
                    <ArrowUpFromLine className="h-4 w-4 mr-1" />
                    <span className="hidden sm:inline">Tổ tiên</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleViewModeChange('descendants')}
                  >
                    <ArrowDownFromLine className="h-4 w-4 mr-1" />
                    <span className="hidden sm:inline">Con cháu</span>
                  </Button>
                </>
              )}
              <Button asChild size="sm">
                <Link href={`/people/${selectedPerson.id}`}>Xem chi tiết</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Export Gia Phả PDF Dialog ─────────────────────────────────────── */}
      <Dialog open={showExportDialog} onOpenChange={setShowExportDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BookText className="h-5 w-5 text-amber-700" />
              Xuất Gia Phả PDF
            </DialogTitle>
            <DialogDescription>
              Chọn các phần muốn đưa vào tài liệu PDF.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="flex items-start gap-3">
              <Checkbox
                id="opt-cover"
                checked={exportOptions.includeCover}
                onCheckedChange={(v) =>
                  setExportOptions((o) => ({ ...o, includeCover: !!v }))
                }
              />
              <div className="grid gap-0.5">
                <Label htmlFor="opt-cover" className="font-medium cursor-pointer">
                  Trang bìa
                </Label>
                <p className="text-xs text-muted-foreground">
                  Tên dòng họ, thủy tổ, năm thành lập, nguồn gốc
                </p>
              </div>
            </div>

            <Separator />

            <div className="flex items-start gap-3">
              <Checkbox
                id="opt-history"
                checked={exportOptions.includeHistory}
                onCheckedChange={(v) =>
                  setExportOptions((o) => ({ ...o, includeHistory: !!v }))
                }
              />
              <div className="grid gap-0.5">
                <Label htmlFor="opt-history" className="font-medium cursor-pointer">
                  Lịch sử &amp; Nguồn gốc
                </Label>
                <p className="text-xs text-muted-foreground">
                  Mô tả, lịch sử dòng họ, sứ mệnh, nhà thờ họ
                </p>
              </div>
            </div>

            <Separator />

            <div className="flex items-start gap-3">
              <Checkbox
                id="opt-tree"
                checked={exportOptions.includeTree}
                onCheckedChange={(v) =>
                  setExportOptions((o) => ({ ...o, includeTree: !!v }))
                }
              />
              <div className="grid gap-0.5">
                <Label htmlFor="opt-tree" className="font-medium cursor-pointer">
                  Cây gia phả
                </Label>
                <p className="text-xs text-muted-foreground">
                  Sơ đồ phả hệ theo chiều ngang (A4 ngang)
                </p>
              </div>
            </div>

            <Separator />

            <div className="flex items-start gap-3">
              <Checkbox
                id="opt-bio"
                checked={exportOptions.includeBiographies}
                onCheckedChange={(v) =>
                  setExportOptions((o) => ({ ...o, includeBiographies: !!v }))
                }
              />
              <div className="grid gap-0.5">
                <Label htmlFor="opt-bio" className="font-medium cursor-pointer">
                  Lý lịch thành viên
                </Label>
                <p className="text-xs text-muted-foreground">
                  Thông tin đầy đủ từng người, nhóm theo đời ({data?.people.length ?? 0} thành viên)
                </p>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowExportDialog(false)}>
              Huỷ
            </Button>
            <Button
              onClick={handleExportFullGiaPha}
              disabled={
                !exportOptions.includeCover &&
                !exportOptions.includeHistory &&
                !exportOptions.includeTree &&
                !exportOptions.includeBiographies
              }
              className="bg-amber-700 hover:bg-amber-800 text-white"
            >
              <BookText className="h-4 w-4 mr-2" />
              Xuất PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Export Gia Phả WORD Dialog ────────────────────────────────────── */}
      <Dialog open={showWordDialog} onOpenChange={setShowWordDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-blue-700" />
              Xuất Gia Phả Word (.docx)
            </DialogTitle>
            <DialogDescription>
              Tài liệu Microsoft Word có thể chỉnh sửa, phù hợp in trên khổ A4.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="flex items-start gap-3">
              <Checkbox
                id="word-opt-cover"
                checked={wordExportOptions.includeCover}
                onCheckedChange={(v) =>
                  setWordExportOptions((o) => ({ ...o, includeCover: !!v }))
                }
              />
              <div className="grid gap-0.5">
                <Label htmlFor="word-opt-cover" className="font-medium cursor-pointer">
                  Trang bìa
                </Label>
                <p className="text-xs text-muted-foreground">
                  Tên dòng họ, thủy tổ, năm thành lập, nguồn gốc
                </p>
              </div>
            </div>

            <Separator />

            <div className="flex items-start gap-3">
              <Checkbox
                id="word-opt-history"
                checked={wordExportOptions.includeHistory}
                onCheckedChange={(v) =>
                  setWordExportOptions((o) => ({ ...o, includeHistory: !!v }))
                }
              />
              <div className="grid gap-0.5">
                <Label htmlFor="word-opt-history" className="font-medium cursor-pointer">
                  Lịch sử &amp; Nguồn gốc
                </Label>
                <p className="text-xs text-muted-foreground">
                  Mô tả, lịch sử, sứ mệnh, nhà thờ họ
                </p>
              </div>
            </div>

            <Separator />

            <div className="flex items-start gap-3">
              <Checkbox
                id="word-opt-tree"
                checked={wordExportOptions.includeTree}
                onCheckedChange={(v) =>
                  setWordExportOptions((o) => ({ ...o, includeTree: !!v }))
                }
              />
              <div className="grid gap-0.5">
                <Label htmlFor="word-opt-tree" className="font-medium cursor-pointer">
                  Cây gia phả
                </Label>
                <p className="text-xs text-muted-foreground">
                  Ảnh sơ đồ phả hệ chèn vào trang A4 ngang
                </p>
              </div>
            </div>

            <Separator />

            <div className="flex items-start gap-3">
              <Checkbox
                id="word-opt-bio"
                checked={wordExportOptions.includeBiographies}
                onCheckedChange={(v) =>
                  setWordExportOptions((o) => ({ ...o, includeBiographies: !!v }))
                }
              />
              <div className="grid gap-0.5">
                <Label htmlFor="word-opt-bio" className="font-medium cursor-pointer">
                  Lý lịch thành viên
                </Label>
                <p className="text-xs text-muted-foreground">
                  Thông tin đầy đủ từng người, nhóm theo đời ({data?.people.length ?? 0} thành viên)
                </p>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowWordDialog(false)}>
              Huỷ
            </Button>
            <Button
              onClick={handleExportFullGiaPhaWord}
              disabled={
                !wordExportOptions.includeCover &&
                !wordExportOptions.includeHistory &&
                !wordExportOptions.includeTree &&
                !wordExportOptions.includeBiographies
              }
              className="bg-blue-700 hover:bg-blue-800 text-white"
            >
              <FileText className="h-4 w-4 mr-2" />
              Xuất Word
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
