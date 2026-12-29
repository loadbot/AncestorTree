/**
 * @project AncestorTree
 * @file src/lib/__tests__/tree-image-export.test.ts
 * @description Unit tests for safe PNG scale clamping constants/math in tree-image-export.
 * @version 1.0.0
 * @updated 2026-12-29
 */

import { describe, it, expect } from 'vitest';
import {
  MAX_PNG_DIMENSION,
  MAX_PNG_PIXELS,
  computeSafePngScale,
} from '@/lib/tree-image-export';

describe('computeSafePngScale', () => {
  it('uses target DPR 2 for normal-sized family trees', () => {
    expect(computeSafePngScale(1800, 1200, 2)).toBe(2);
  });

  it('clamps scale when width or height exceeds MAX_PNG_DIMENSION', () => {
    const wideScale = computeSafePngScale(18_000, 1000, 2);
    expect(18_000 * wideScale).toBeLessThanOrEqual(MAX_PNG_DIMENSION);

    const tallScale = computeSafePngScale(1000, 24_000, 2);
    expect(24_000 * tallScale).toBeLessThanOrEqual(MAX_PNG_DIMENSION);
  });

  it('clamps scale against MAX_PNG_PIXELS for huge square trees', () => {
    const scale = computeSafePngScale(10_000, 10_000, 2);
    expect((10_000 * scale) * (10_000 * scale)).toBeLessThanOrEqual(MAX_PNG_PIXELS);
    expect(scale).toBeGreaterThanOrEqual(0.25);
  });

  it('never drops below 0.25', () => {
    expect(computeSafePngScale(100_000, 100_000, 2)).toBe(0.25);
  });
});
