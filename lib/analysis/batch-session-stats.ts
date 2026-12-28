// ---------------------------------------------------------------------------
// Session / learner counts per dataset batch, shared by the researcher list
// pages (Dataset Analytics, Final Result, Sequential).
//
// Scope rule: a dataset's counts come from its OWN batch
// (mst_datasets.task_set_id), not from every batch in its class. Dataset
// Analytics used to count per class, so two datasets of one class showed the
// same, inflated count and disagreed with Final Result / Sequential.
//
// The read is paged: PostgREST silently caps a response at 1000 rows here.
// ---------------------------------------------------------------------------

import { supabaseAdmin } from "@/lib/supabase-admin";
import { withoutExcludedAccounts } from "@/lib/research-exclusions";
import { fetchAllPages } from "@/lib/supabase-paging";

export type BatchSessionRow = { batch_id: string; session_id: string; profile_id: string };
export type BatchSessionStats = { session_count: number; learner_count: number };

const EMPTY: BatchSessionStats = { session_count: 0, learner_count: 0 };

/** Pure: distinct sessions and learners per batch_id. */
export function summarizeBatchSessions(rows: BatchSessionRow[]): Map<string, BatchSessionStats> {
  const sessions = new Map<string, Set<string>>();
  const learners = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!sessions.has(r.batch_id)) { sessions.set(r.batch_id, new Set()); learners.set(r.batch_id, new Set()); }
    sessions.get(r.batch_id)!.add(r.session_id);
    learners.get(r.batch_id)!.add(r.profile_id);
  }
  const out = new Map<string, BatchSessionStats>();
  for (const [bid, s] of sessions) out.set(bid, { session_count: s.size, learner_count: learners.get(bid)!.size });
  return out;
}

/** Stats for one dataset batch; zeros when the dataset has no batch or no sessions. */
export function statsForBatch(stats: Map<string, BatchSessionStats>, batchId: string | null | undefined): BatchSessionStats {
  return (batchId && stats.get(batchId)) || EMPTY;
}

/** Reads every session of the given batches (paged) and summarises them. */
export async function fetchBatchSessionStats(batchIds: string[]): Promise<Map<string, BatchSessionStats>> {
  const ids = [...new Set(batchIds.filter(Boolean))];
  if (ids.length === 0) return new Map();
  const rows = await fetchAllPages<BatchSessionRow>((from, to) =>
    supabaseAdmin
      .from("trn_learning_sessions")
      .select("batch_id, session_id, profile_id")
      .in("batch_id", ids)
      .order("session_id", { ascending: true })
      .range(from, to),
  );
  return summarizeBatchSessions(withoutExcludedAccounts(rows));
}
