// ---------------------------------------------------------------------------
// PostgREST returns at most 1000 rows per request on this project, silently.
// Any read that can exceed that (event logs, attempts, sessions of a cohort)
// must page. The query builder passed in MUST apply a stable .order() on a
// unique key (or unique combination), otherwise pages can overlap or skip rows.
// ---------------------------------------------------------------------------

export const PAGE_SIZE = 1000;

type PageResult<T> = { data: T[] | null; error: { message: string } | null };

export async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<PageResult<T>>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

// Ids are sent in the request URL, so a long .in() list can exceed its limit.
export const ID_CHUNK_SIZE = 100;

/** Reads every row matching a long id list: chunks the ids and pages each chunk. */
export async function fetchAllByIds<T>(
  ids: readonly string[],
  page: (chunk: string[], from: number, to: number) => PromiseLike<PageResult<T>>,
): Promise<T[]> {
  const unique = [...new Set(ids.filter(Boolean))];
  const rows: T[] = [];
  for (let i = 0; i < unique.length; i += ID_CHUNK_SIZE) {
    const chunk = unique.slice(i, i + ID_CHUNK_SIZE);
    rows.push(...(await fetchAllPages<T>((from, to) => page(chunk, from, to))));
  }
  return rows;
}
