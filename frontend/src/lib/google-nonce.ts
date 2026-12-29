/**
 * @project AncestorTree
 * @file src/lib/google-nonce.ts
 * @description Cryptographic SHA-256 nonce generator for Google Identity Services
 *              (`signInWithIdToken`) verification with Supabase Auth.
 * @version 1.0.0
 * @updated 2026-12-29
 */

export interface GoogleNoncePair {
  rawNonce: string;
  hashedNonce: string;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Generates a fresh 256-bit random nonce and its lowercase hex SHA-256 digest.
 * Pass `hashedNonce` to Google Identity Services `initialize({ nonce })` and
 * `rawNonce` to `supabase.auth.signInWithIdToken({ provider: 'google', token, nonce })`.
 */
export async function generateGoogleNoncePair(): Promise<GoogleNoncePair> {
  const randomBytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(randomBytes);
  const rawNonce = bytesToHex(randomBytes);

  const encoded = new TextEncoder().encode(rawNonce);
  const digestBuffer = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  const hashedNonce = bytesToHex(new Uint8Array(digestBuffer));

  return { rawNonce, hashedNonce };
}
