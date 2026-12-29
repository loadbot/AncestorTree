/**
 * @project AncestorTree
 * @file src/lib/supabase-data-documents.ts
 * @description Supabase data functions for clan documents (Kho tài liệu)
 * @version 2.0.0
 * @updated 2026-12-29
 * @security SEC-CRIT-01: enforces 50MB max upload size
 * @security SEC-CRIT-02: enforces MIME type allowlist
 * @security Stores web documents in private `documents` bucket
 */

import { supabase } from './supabase';
import { DOCUMENT_BUCKET, DOCUMENT_PREFIX, privateDocumentPath } from './document-storage';
import type { ClanDocument, DocumentCategory, CreateClanDocumentInput, UpdateClanDocumentInput } from '@/types';

/** SEC-CRIT-01: Maximum document upload size (50 MB) */
export const MAX_DOCUMENT_SIZE = 50 * 1024 * 1024;

/** SEC-CRIT-02: Allowlist of permitted MIME types matching upload form accept= */
export const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'video/mp4',
  'video/webm',
]);

export function validateDocumentFile(file: { size: number; type: string }): void {
  if (file.size > MAX_DOCUMENT_SIZE) {
    throw new Error(`Kích thước file vượt quá giới hạn tối đa (${MAX_DOCUMENT_SIZE / 1024 / 1024} MB)`);
  }
  if (!ALLOWED_DOCUMENT_MIME_TYPES.has(file.type)) {
    throw new Error(`Định dạng file '${file.type || 'không xác định'}' không được hỗ trợ`);
  }
}

export async function getDocuments(category?: DocumentCategory, search?: string): Promise<ClanDocument[]> {
  let query = supabase
    .from('clan_documents')
    .select('*')
    .order('created_at', { ascending: false });

  if (category) {
    query = query.eq('category', category);
  }

  if (search) {
    const escaped = search.replace(/[%_\\]/g, '\\$&');
    query = query.ilike('title', `%${escaped}%`);
  }

  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function getDocument(id: string): Promise<ClanDocument | null> {
  const { data, error } = await supabase
    .from('clan_documents')
    .select('*')
    .eq('id', id)
    .single();

  if (error) {
    if (error.code === 'PGRST116') return null;
    throw error;
  }
  return data;
}

export async function getDocumentsByPerson(personId: string): Promise<ClanDocument[]> {
  const { data, error } = await supabase
    .from('clan_documents')
    .select('*')
    .eq('person_id', personId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data || [];
}

export async function createDocument(input: CreateClanDocumentInput): Promise<ClanDocument> {
  const { data, error } = await supabase
    .from('clan_documents')
    .insert(input)
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function updateDocument(id: string, input: UpdateClanDocumentInput): Promise<ClanDocument> {
  const { data, error } = await supabase
    .from('clan_documents')
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function deleteDocument(id: string): Promise<void> {
  const { error } = await supabase
    .from('clan_documents')
    .delete()
    .eq('id', id);

  if (error) throw error;
}

export async function uploadDocumentFile(file: File, path: string): Promise<string> {
  validateDocumentFile(file);

  const isDesktop = typeof window !== 'undefined' &&
    process.env.NEXT_PUBLIC_DESKTOP_MODE === 'true';

  if (isDesktop) {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`/api/media/documents/${path}`, { method: 'POST', body: formData });
    if (!res.ok) throw new Error('Upload failed');
    return `/api/media/documents/${path}`;
  }

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    throw new Error('Cần đăng nhập để tải tài liệu.');
  }

  const safeName = path.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `${user.id}/${crypto.randomUUID()}-${safeName}`;
  const { error } = await supabase.storage
    .from(DOCUMENT_BUCKET)
    .upload(storagePath, file, { upsert: false, contentType: file.type });

  if (error) throw error;
  return DOCUMENT_PREFIX + storagePath;
}

export async function deleteDocumentFile(fileUrl: string): Promise<void> {
  const isDesktop = typeof window !== 'undefined' &&
    process.env.NEXT_PUBLIC_DESKTOP_MODE === 'true';

  if (isDesktop) {
    const path = fileUrl.replace('/api/media/', '');
    await fetch(`/api/media/${path}`, { method: 'DELETE' });
    return;
  }

  const privatePath = privateDocumentPath(fileUrl);
  if (privatePath) {
    await supabase.storage.from(DOCUMENT_BUCKET).remove([privatePath]);
    return;
  }

  // Fallback cleanup for legacy public URLs awaiting migration
  const markerIdx = fileUrl.indexOf('/storage/v1/object/public/media/');
  if (markerIdx !== -1) {
    const storagePath = fileUrl.slice(markerIdx + '/storage/v1/object/public/media/'.length);
    if (storagePath) {
      await supabase.storage.from('media').remove([storagePath]);
    }
    return;
  }
  const lastMediaIdx = fileUrl.lastIndexOf('/media/');
  if (lastMediaIdx !== -1) {
    const storagePath = fileUrl.slice(lastMediaIdx + '/media/'.length);
    if (storagePath) {
      await supabase.storage.from('media').remove([storagePath]);
    }
  }
}
