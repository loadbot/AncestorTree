/**
 * @project AncestorTree
 * @file src/lib/timing-safe.ts
 * @description Constant-time secret comparison using SHA-256 + crypto.timingSafeEqual.
 * @version 1.0.0
 * @updated 2026-12-29
 */

import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Compares two secrets in constant time by hashing both to fixed 32-byte SHA-256
 * digests before invoking `timingSafeEqual`. Returns false if either value is empty.
 */
export function timingSafeSecretEquals(
  provided: string | null | undefined,
  expected: string | null | undefined
): boolean {
  if (!provided || !expected) return false;
  const a = createHash('sha256').update(provided, 'utf8').digest();
  const b = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(a, b);
}
