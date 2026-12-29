/**
 * @project AncestorTree
 * @file src/lib/supabase-pagination.ts
 * @description Paginated Supabase/PostgREST query helper avoiding the 1,000-row cap.
 * @version 1.1.0
 * @updated 2026-12-29
 */

export interface FetchAllOptions<TQuery = unknown> {
  pageSize?: number;
  orderBy?: string;
  maxPages?: number;
  filter?: (query: TQuery) => TQuery;
}

interface QueryResponse<T> {
  data: T[] | null;
  error: { message: string } | null;
}

interface PaginatableQuery<T> extends PromiseLike<QueryResponse<T>> {
  order?: (column: string, options?: { ascending?: boolean }) => PaginatableQuery<T>;
  range?: (from: number, to: number) => PromiseLike<QueryResponse<T>>;
}

interface MinimalSupabaseClient {
  from: (table: string) => {
    select: (columns: string) => PaginatableQuery<unknown>;
  };
}

/**
 * Fetches all rows from a table in pages of `pageSize` (default 1000),
 * bypassing PostgREST's default 1000-row response limit.
 *
 * If the underlying query object does not implement `.range()` (for example,
 * minimal unit-test mocks), falls back to a single unpaginated `.select()`.
 */
export async function fetchAllRows<T>(
  client: unknown,
  table: string,
  selectColumns = '*',
  options: FetchAllOptions = {}
): Promise<T[]> {
  const { pageSize = 1000, orderBy = 'id', maxPages = 100, filter } = options;
  const db = client as MinimalSupabaseClient;

  const buildQuery = (): PaginatableQuery<T> => {
    let q = db.from(table).select(selectColumns) as PaginatableQuery<T>;
    if (filter) {
      q = filter(q) as PaginatableQuery<T>;
    }
    if (typeof q.order === 'function') {
      q = q.order(orderBy, { ascending: true });
    }
    return q;
  };

  const all: T[] = [];
  for (let page = 0; page < maxPages; page++) {
    const query = buildQuery();
    if (typeof query.range !== 'function') {
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as T[];
    }

    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await query.range(from, to);
    if (error) throw error;

    const batch = (data ?? []) as T[];
    all.push(...batch);
    if (batch.length < pageSize) {
      break;
    }
  }

  return all;
}
