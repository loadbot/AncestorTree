/**
 * @project AncestorTree
 * @file src/app/api/cron/route.ts
 * @description Vercel Cron — database keep-alive ping + daily giỗ/event reminders
 * @version 2.0.0
 * @updated 2026-12-29
 */

import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { timingSafeSecretEquals } from '@/lib/timing-safe';
import { dispatchEventReminders, type DispatchRemindersResult } from '@/lib/event-reminders';

// 1. Force Next.js to bypass Route Handler caching
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: Request) {
  const authHeader = request.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret || !timingSafeSecretEquals(authHeader, `Bearer ${cronSecret}`)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {
        auth: {
          persistSession: false,
        },
        global: {
          fetch: (url, options) => fetch(url, { ...options, cache: 'no-store' }),
        },
      }
    );

    const { error } = await supabase
      .from('profiles')
      .select('user_id')
      .limit(1);

    if (error) throw error;

    let reminders: DispatchRemindersResult | null = null;
    try {
      reminders = await dispatchEventReminders(supabase);
    } catch (reminderErr: unknown) {
      const msg = reminderErr instanceof Error ? reminderErr.message : 'Unknown error';
      console.error('[cron] event reminders failed:', msg);
    }

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      reminders,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('[cron] keep-alive failed:', message);
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
