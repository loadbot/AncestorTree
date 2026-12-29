/**
 * @project AncestorTree
 * @file src/lib/path-safety.ts
 * @description Safe filesystem path resolution to prevent path traversal and Zip Slip
 * @version 1.0.0
 * @updated 2026-12-29
 */

import path from 'path';

/**
 * Resolve `segments` relative to `rootDir` and verify the resolved path stays
 * within `rootDir`. Returns `null` if the path escapes `rootDir` (Zip Slip / traversal).
 */
export function resolveSafePath(rootDir: string, ...segments: string[]): string | null {
  if (segments.some((s) => typeof s !== 'string' || s.includes('\0'))) {
    return null;
  }
  const normalizedRoot = path.resolve(rootDir);
  const resolved = path.resolve(normalizedRoot, ...segments);
  if (resolved === normalizedRoot || resolved.startsWith(normalizedRoot + path.sep)) {
    return resolved;
  }
  return null;
}
