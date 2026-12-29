/**
 * @project AncestorTree
 * @file src/lib/document-storage.ts
 * @description Private Supabase Storage helpers for clan_documents
 * @version 1.0.0
 * @updated 2026-12-29
 */

export const DOCUMENT_BUCKET = 'documents';
export const DOCUMENT_PREFIX = 'storage://documents/';

/**
 * Validate and extract the object path from a private document locator
 * (`storage://documents/<path>`). Returns `null` for legacy public URLs
 * or unsafe paths.
 */
export function privateDocumentPath(value: string): string | null {
  if (!value || !value.startsWith(DOCUMENT_PREFIX)) return null;
  const objectPath = value.slice(DOCUMENT_PREFIX.length);
  if (
    !objectPath ||
    /[\\\u0000-\u001f]/.test(objectPath) ||
    objectPath.split('/').some((part) => !part || part === '.' || part === '..')
  ) {
    return null;
  }
  return objectPath;
}

/**
 * Resolve the URL used by UI components to view or download a document.
 * In web mode, always proxy through `/api/documents/[id]/file` so RLS is checked
 * before issuing a short-lived signed URL.
 */
export function documentFileUrl(id: string, storedUrl: string): string {
  if (process.env.NEXT_PUBLIC_DESKTOP_MODE === 'true') {
    return storedUrl;
  }
  return `/api/documents/${encodeURIComponent(id)}/file`;
}
