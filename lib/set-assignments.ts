import { supabaseAdmin } from "@/lib/supabase-admin";
import { fetchAllPages } from "@/lib/supabase-paging";

export class SetUpdateConflictError extends Error {}

type ExistingRow = { assignment_id: string; profile_id: string; task_id: string; assigned_order: number };

// assigned_order is UNIQUE per learner within a set, so rows that change place
// are parked above this offset first; otherwise swapping two tasks collides.
const PARKING_OFFSET = 100_000;

/** Unique task ids in the requested order. */
export function normalizeTaskOrder(items: ReadonlyArray<{ task_id?: string; assigned_order?: number }>): string[] {
  const ordered = items
    .map((item, index) => ({
      taskId: String(item.task_id ?? "").trim(),
      order: Number.isFinite(Number(item.assigned_order)) ? Number(item.assigned_order) : index + 1,
      index,
    }))
    .filter((item) => item.taskId)
    .sort((a, b) => a.order - b.order || a.index - b.index);
  return [...new Set(ordered.map((item) => item.taskId))];
}

async function hasLearnerWork(setId: string, taskIds: string[]): Promise<boolean> {
  for (const table of ["trn_submissions", "trn_learning_sessions"] as const) {
    const { data, error } = await supabaseAdmin
      .from(table)
      .select("task_id")
      .eq("batch_id", setId)
      .in("task_id", taskIds)
      .limit(1);
    if (error) throw error;
    if (data && data.length > 0) return true;
  }
  return false;
}

/**
 * Makes a set contain exactly `taskIds`, in order, for everyone already in it.
 * Existing rows keep their status and timestamps; only assigned_order changes.
 * Call `apply` after `planSetTasks` resolves: the plan step writes nothing and
 * throws SetUpdateConflictError if a removed task already has learner work.
 */
export async function planSetTasks(setId: string, taskIds: string[], ownerId: string | null) {
  const existing = await fetchAllPages<ExistingRow>((from, to) =>
    supabaseAdmin
      .from("trn_task_assignments")
      .select("assignment_id, profile_id, task_id, assigned_order")
      .eq("batch_id", setId)
      .order("assignment_id", { ascending: true })
      .range(from, to),
  );

  const wanted = new Map(taskIds.map((taskId, index) => [taskId, index + 1]));
  const removed = [...new Set(existing.map((row) => row.task_id))].filter((taskId) => !wanted.has(taskId));
  if (removed.length > 0 && (await hasLearnerWork(setId, removed))) {
    throw new SetUpdateConflictError(
      "A task that students have already worked on cannot be removed from this set.",
    );
  }

  const profileIds = [...new Set(existing.map((row) => row.profile_id))];
  if (profileIds.length === 0 && ownerId) profileIds.push(ownerId);

  const present = new Set(existing.map((row) => `${row.profile_id}:${row.task_id}`));
  const moved = existing.filter((row) => wanted.has(row.task_id) && wanted.get(row.task_id) !== row.assigned_order);
  const missing = profileIds.flatMap((profileId) =>
    taskIds
      .filter((taskId) => !present.has(`${profileId}:${taskId}`))
      .map((taskId) => ({ profile_id: profileId, task_id: taskId })),
  );

  async function reorder(offset: number) {
    // Only these columns are sent, so an existing row's status is left alone.
    const rows = moved.map((row) => ({
      batch_id: setId,
      profile_id: row.profile_id,
      task_id: row.task_id,
      assigned_order: offset + (wanted.get(row.task_id) ?? 1),
    }));
    const { error } = await supabaseAdmin
      .from("trn_task_assignments")
      .upsert(rows, { onConflict: "batch_id,profile_id,task_id", ignoreDuplicates: false });
    if (error) throw error;
  }

  return async function apply(): Promise<void> {
    if (removed.length > 0) {
      const { error } = await supabaseAdmin
        .from("trn_task_assignments")
        .delete()
        .eq("batch_id", setId)
        .in("task_id", removed);
      if (error) throw error;
    }
    if (moved.length > 0) {
      await reorder(PARKING_OFFSET);
      await reorder(0);
    }
    if (missing.length > 0) {
      const now = new Date().toISOString();
      const { error } = await supabaseAdmin.from("trn_task_assignments").upsert(
        missing.map((row) => ({
          batch_id: setId,
          ...row,
          assigned_order: wanted.get(row.task_id) ?? 1,
          assigned_group: null,
          is_required: true,
          is_unlocked: true,
          status: "assigned",
          assigned_at: now,
        })),
        { onConflict: "batch_id,profile_id,task_id", ignoreDuplicates: true },
      );
      if (error) throw error;
    }
  };
}

export interface SetTemplateRow {
  task_id: string;
  assigned_order: number;
  assigned_group: string | null;
  is_required: boolean | null;
  is_unlocked: boolean | null;
}

/** One row per task in a set, in order. Pages, because a set holds learners × tasks rows. */
export async function getSetTemplate(setId: string): Promise<SetTemplateRow[]> {
  const rows = await fetchAllPages<SetTemplateRow>((from, to) =>
    supabaseAdmin
      .from("trn_task_assignments")
      .select("task_id, assigned_order, assigned_group, is_required, is_unlocked")
      .eq("batch_id", setId)
      .order("assigned_order", { ascending: true })
      .order("assignment_id", { ascending: true })
      .range(from, to),
  );
  const byTask = new Map<string, SetTemplateRow>();
  for (const row of rows) if (!byTask.has(row.task_id)) byTask.set(row.task_id, row);
  return [...byTask.values()].sort((a, b) => Number(a.assigned_order) - Number(b.assigned_order));
}
