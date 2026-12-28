/**
 * Minimal in-memory stand-in for the Supabase query builder. It enforces the
 * two database rules these tests depend on: responses are capped at 1000 rows,
 * and trn_task_assignments.assigned_order is unique per learner in a set.
 */
export type Row = Record<string, unknown>;
export type Tables = Record<string, Row[]>;

const RESPONSE_CAP = 1000;
const UNIQUE: Record<string, string[][]> = {
  trn_task_assignments: [["batch_id", "profile_id", "task_id"], ["batch_id", "profile_id", "assigned_order"]],
};
const PRIMARY_KEY: Record<string, string> = { trn_task_assignments: "assignment_id", mst_tasks: "task_id" };

export function createFakeSupabase(tables: Tables) {
  let nextId = 1;
  const writes: { table: string; op: string }[] = [];

  function violates(table: string, row: Row): string | null {
    for (const cols of UNIQUE[table] ?? []) {
      const clash = tables[table].some((other) => other !== row && cols.every((c) => other[c] === row[c]));
      if (clash) return `duplicate key value violates unique constraint (${cols.join(", ")})`;
    }
    return null;
  }

  function from(table: string) {
    tables[table] ??= [];
    const filters: ((row: Row) => boolean)[] = [];
    const orders: { col: string; asc: boolean }[] = [];
    let window: [number, number] | null = null;
    let op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
    let payload: Row[] = [];
    let conflict: string[] = [];
    let ignoreDuplicates = false;

    function run(): { data: Row[] | null; error: { message: string } | null } {
      const matches = () => tables[table].filter((row) => filters.every((f) => f(row)));
      if (op !== "select") writes.push({ table, op });
      if (op === "delete") {
        const gone = new Set(matches());
        tables[table] = tables[table].filter((row) => !gone.has(row));
        return { data: [...gone], error: null };
      }
      if (op === "update") {
        const rows = matches();
        for (const row of rows) Object.assign(row, payload[0]);
        return { data: rows.map((row) => ({ ...row })), error: null };
      }
      if (op === "insert" || op === "upsert") {
        const out: Row[] = [];
        for (const item of payload) {
          const existing = op === "upsert"
            ? tables[table].find((row) => conflict.every((c) => row[c] === item[c]))
            : undefined;
          if (existing && ignoreDuplicates) continue;
          const pk = PRIMARY_KEY[table];
          const row = existing ?? { ...(pk ? { [pk]: `new-${nextId++}` } : {}) };
          Object.assign(row, item);
          if (!existing) tables[table].push(row);
          const message = violates(table, row);
          if (message) return { data: null, error: { message } };
          out.push({ ...row });
        }
        return { data: out, error: null };
      }
      let rows = matches();
      if (orders.length) {
        rows = [...rows].sort((a, b) => {
          for (const { col, asc } of orders) {
            const x = a[col] as string | number, y = b[col] as string | number;
            if (x !== y) return (x < y ? -1 : 1) * (asc ? 1 : -1);
          }
          return 0;
        });
      }
      if (window) rows = rows.slice(window[0], window[1] + 1);
      return { data: rows.slice(0, RESPONSE_CAP).map((row) => ({ ...row })), error: null };
    }

    const chain = {
      select: () => chain,
      insert: (rows: Row | Row[]) => { op = "insert"; payload = [rows].flat(); return chain; },
      update: (row: Row) => { op = "update"; payload = [row]; return chain; },
      upsert: (rows: Row | Row[], options: { onConflict: string; ignoreDuplicates?: boolean }) => {
        op = "upsert"; payload = [rows].flat();
        conflict = options.onConflict.split(",");
        ignoreDuplicates = options.ignoreDuplicates ?? false;
        return chain;
      },
      delete: () => { op = "delete"; return chain; },
      eq: (col: string, value: unknown) => { filters.push((row) => row[col] === value); return chain; },
      in: (col: string, values: unknown[]) => { filters.push((row) => values.includes(row[col])); return chain; },
      order: (col: string, options?: { ascending?: boolean }) => { orders.push({ col, asc: options?.ascending ?? true }); return chain; },
      range: (a: number, b: number) => { window = [a, b]; return chain; },
      limit: (n: number) => { window = [0, n - 1]; return chain; },
      maybeSingle: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; },
      single: async () => {
        const r = run();
        return { data: r.data?.[0] ?? null, error: r.error ?? (r.data?.length ? null : { message: "No rows" }) };
      },
      then: (resolve: (value: ReturnType<typeof run>) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve().then(run).then(resolve, reject),
    };
    return chain;
  }

  return { from, tables, writes };
}
