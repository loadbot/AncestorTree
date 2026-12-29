/**
 * @project AncestorTree
 * @file src/lib/tree-image-export.ts
 * @description Unlimited vector SVG and safe high-resolution PNG export for the
 *              pure-SVG family tree renderer (no 100-node limit).
 * @version 1.0.0
 * @updated 2026-12-29
 */

export const MAX_PNG_DIMENSION = 12_000;
export const MAX_PNG_PIXELS = 64_000_000;

export interface TreeImageExportOptions {
  title?: string;
  subtitle?: string;
  backgroundColor?: string;
  filename?: string;
  padding?: number;
}

export interface StandaloneSvgResult {
  svgString: string;
  width: number;
  height: number;
}

/**
 * Computes a safe rasterization scale clamped against browser canvas dimension
 * and total pixel area limits.
 */
export function computeSafePngScale(width: number, height: number, targetDpr = 2): number {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const maxByWidth = MAX_PNG_DIMENSION / safeW;
  const maxByHeight = MAX_PNG_DIMENSION / safeH;
  const maxByArea = Math.sqrt(MAX_PNG_PIXELS / (safeW * safeH));
  const clamped = Math.min(targetDpr, maxByWidth, maxByHeight, maxByArea);
  return Math.max(0.25, Math.floor(clamped * 1000) / 1000);
}

function sanitizeFilename(base: string, ext: 'svg' | 'png'): string {
  const cleaned = base
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const date = new Date().toISOString().slice(0, 10);
  return `${cleaned || 'cay-gia-pha'}-${date}.${ext}`;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Builds a clean, standalone SVG string from the rendered family tree `<svg>`
 * with optional header banner, white background, explicit font stack, and zero
 * node-count cap.
 */
export function buildStandaloneTreeSvgString(
  svgEl: SVGSVGElement,
  treeWidth: number,
  treeHeight: number,
  offsetX: number,
  options: TreeImageExportOptions = {}
): StandaloneSvgResult {
  const padding = options.padding ?? 48;
  const backgroundColor = options.backgroundColor ?? '#ffffff';
  const hasHeader = Boolean(options.title?.trim());
  const headerHeight = hasHeader ? 72 : 0;

  const fullW = Math.max(Math.ceil(treeWidth + padding * 2), 480);
  const fullH = Math.max(Math.ceil(treeHeight + padding * 2 + headerHeight), 320);

  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(fullW));
  clone.setAttribute('height', String(fullH));
  clone.setAttribute('viewBox', `0 0 ${fullW} ${fullH}`);
  clone.setAttribute('style', 'font-family: Inter, system-ui, -apple-system, sans-serif;');

  const outerG = clone.querySelector('g') as SVGGElement | null;
  if (outerG) {
    outerG.setAttribute('transform', 'translate(0,0) scale(1)');
    const innerG = outerG.querySelector('g') as SVGGElement | null;
    if (innerG) {
      innerG.setAttribute('transform', `translate(${offsetX + padding}, ${headerHeight + padding})`);
    }
  }

  clone.querySelectorAll('[data-html2canvas-ignore]').forEach((el) => el.remove());

  const svgNs = 'http://www.w3.org/2000/svg';
  const bg = document.createElementNS(svgNs, 'rect');
  bg.setAttribute('x', '0');
  bg.setAttribute('y', '0');
  bg.setAttribute('width', String(fullW));
  bg.setAttribute('height', String(fullH));
  bg.setAttribute('fill', backgroundColor);
  clone.insertBefore(bg, clone.firstChild);

  if (hasHeader && options.title) {
    const headerGroup = document.createElementNS(svgNs, 'g');
    const titleEl = document.createElementNS(svgNs, 'text');
    titleEl.setAttribute('x', String(fullW / 2));
    titleEl.setAttribute('y', '34');
    titleEl.setAttribute('text-anchor', 'middle');
    titleEl.setAttribute('font-size', '22');
    titleEl.setAttribute('font-weight', '700');
    titleEl.setAttribute('fill', '#7f1d1d');
    titleEl.textContent = options.title.trim();
    headerGroup.appendChild(titleEl);

    const exportDate = new Date().toLocaleDateString('vi-VN');
    const subParts = [options.subtitle?.trim(), `Xuất ngày ${exportDate}`].filter(Boolean);
    const subEl = document.createElementNS(svgNs, 'text');
    subEl.setAttribute('x', String(fullW / 2));
    subEl.setAttribute('y', '56');
    subEl.setAttribute('text-anchor', 'middle');
    subEl.setAttribute('font-size', '12');
    subEl.setAttribute('fill', '#64748b');
    subEl.textContent = subParts.join(' • ');
    headerGroup.appendChild(subEl);

    const divider = document.createElementNS(svgNs, 'line');
    divider.setAttribute('x1', String(padding));
    divider.setAttribute('x2', String(fullW - padding));
    divider.setAttribute('y1', String(headerHeight - 4));
    divider.setAttribute('y2', String(headerHeight - 4));
    divider.setAttribute('stroke', '#e2e8f0');
    divider.setAttribute('stroke-width', '1');
    headerGroup.appendChild(divider);

    clone.insertBefore(headerGroup, bg.nextSibling);
  }

  const svgString = new XMLSerializer().serializeToString(clone);
  return { svgString, width: fullW, height: fullH };
}

export function exportTreeToSvg(
  containerEl: HTMLElement,
  treeWidth: number,
  treeHeight: number,
  offsetX: number,
  options: TreeImageExportOptions = {}
): StandaloneSvgResult {
  const svgEl = containerEl.querySelector('svg');
  if (!svgEl) {
    throw new Error('Không tìm thấy sơ đồ SVG để xuất.');
  }

  const result = buildStandaloneTreeSvgString(svgEl, treeWidth, treeHeight, offsetX, options);
  const blob = new Blob([result.svgString], { type: 'image/svg+xml;charset=utf-8' });
  const filename = options.filename ?? sanitizeFilename(options.title || 'cay-gia-pha', 'svg');
  triggerDownload(blob, filename);
  return result;
}

export async function exportTreeToPng(
  containerEl: HTMLElement,
  treeWidth: number,
  treeHeight: number,
  offsetX: number,
  options: TreeImageExportOptions = {}
): Promise<{ width: number; height: number; scale: number }> {
  const svgEl = containerEl.querySelector('svg');
  if (!svgEl) {
    throw new Error('Không tìm thấy sơ đồ SVG để xuất.');
  }

  const { svgString, width, height } = buildStandaloneTreeSvgString(
    svgEl,
    treeWidth,
    treeHeight,
    offsetX,
    options
  );
  const scale = computeSafePngScale(width, height, 2);
  const canvasW = Math.max(1, Math.round(width * scale));
  const canvasH = Math.max(1, Math.round(height * scale));

  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = new Image();
    img.src = url;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Render ảnh PNG bị hết thời gian.')), 20_000);
      img.onload = () => {
        clearTimeout(timer);
        resolve();
      };
      img.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Không thể render sơ đồ SVG sang PNG.'));
      };
    });

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Trình duyệt không hỗ trợ Canvas 2D.');
    }
    ctx.fillStyle = options.backgroundColor ?? '#ffffff';
    ctx.fillRect(0, 0, canvasW, canvasH);
    ctx.drawImage(img, 0, 0, canvasW, canvasH);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Không tạo được file PNG.'));
      }, 'image/png');
    });

    const filename = options.filename ?? sanitizeFilename(options.title || 'cay-gia-pha', 'png');
    triggerDownload(pngBlob, filename);
    return { width: canvasW, height: canvasH, scale };
  } finally {
    URL.revokeObjectURL(url);
  }
}
