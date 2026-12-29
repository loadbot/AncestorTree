/**
 * @project AncestorTree
 * @file src/app/api/registrations/route.ts
 * @description Server-side public member registration endpoint with same-origin check,
 *              shared PostgreSQL rate limiting, strict Zod validation, and honeypot filtering.
 * @version 1.0.0
 * @updated 2026-12-29
 */

import { NextResponse, type NextRequest } from 'next/server';
import { registrationSchema } from '@/lib/registration-schema';
import { enforceRateLimit } from '@/lib/server-rate-limit';
import { createServiceRoleClient } from '@/lib/supabase';

const MAX_BODY_BYTES = 8192;

export async function POST(request: NextRequest) {
  if (request.headers.get('origin') !== request.nextUrl.origin) {
    return NextResponse.json(
      { error: 'Nguồn yêu cầu không hợp lệ.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const limited = await enforceRateLimit(request, {
    scope: 'registration',
    max: 3,
    seconds: 3600,
  });
  if (limited) return limited;

  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return NextResponse.json(
      { error: 'Nội dung quá dài.' },
      { status: 413, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
    const rawText = await request.text();
    if (rawText.length > MAX_BODY_BYTES) {
      return NextResponse.json(
        { error: 'Nội dung quá dài.' },
        { status: 413, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const parsed = registrationSchema.safeParse(JSON.parse(rawText));
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Vui lòng kiểm tra thông tin đăng ký.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const { honeypot, ...input } = parsed.data;
    if (!honeypot) {
      const sanitized = Object.fromEntries(
        Object.entries(input).filter(([, value]) => value !== undefined && value !== '')
      );
      const { error } = await createServiceRoleClient()
        .from('member_registrations')
        .insert({ ...sanitized, status: 'pending' });
      if (error) {
        return NextResponse.json(
          { error: 'Chưa gửi được đăng ký. Vui lòng thử lại.' },
          { status: 503, headers: { 'Cache-Control': 'no-store' } }
        );
      }
    }

    return NextResponse.json(
      { ok: true },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { error: 'Dữ liệu không hợp lệ.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
