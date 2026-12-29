/**
 * @project AncestorTree
 * @file src/app/api/export/gedcom/route.ts
 * @description API endpoint for GEDCOM 7.0 file export (admin/editor only)
 * @version 1.0.0
 * @updated 2026-03-09
 */

import { NextResponse, type NextRequest } from 'next/server';
import { generateGedcom } from '@/lib/gedcom-export';
import { secureRequestAdminOrEditor } from '@/lib/server-session';
import { fetchAllRows } from '@/lib/supabase-pagination';
import type { TreeData } from '@/lib/supabase-data';
import type { Family, Person } from '@/types';

export async function GET(request: NextRequest) {
  // Desktop mode: export handled client-side via generateGedcom()
  if (process.env.NEXT_PUBLIC_DESKTOP_MODE === 'true') {
    return NextResponse.json({ error: 'Use client-side export in desktop mode' }, { status: 400 });
  }

  const session = await secureRequestAdminOrEditor(request);
  if (!session) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  const supabase = session.client;

  try {
    // Query under the caller's verified JWT so RLS remains authoritative.
    const [people, families, children] = await Promise.all([
      fetchAllRows<Person>(supabase, 'people', '*', { orderBy: 'id' }),
      fetchAllRows<Family>(supabase, 'families', '*', { orderBy: 'id' }),
      fetchAllRows<{ family_id: string; person_id: string; sort_order: number }>(
        supabase,
        'children',
        'family_id, person_id, sort_order',
        { orderBy: 'id' }
      ),
    ]);

    const treeData: TreeData = {
      people,
      families,
      children,
    };

    const content = generateGedcom(treeData);
    const date = new Date().toISOString().slice(0, 10);

    return new Response(content, {
      headers: {
        'Content-Type': 'text/x-gedcom; charset=utf-8',
        'Content-Disposition': `attachment; filename="ancestortree-${date}.ged"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('[export/gedcom] Error:', message);
    return NextResponse.json({ error: 'Export failed' }, { status: 500 });
  }
}
