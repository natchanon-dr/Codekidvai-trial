import { supabaseAdmin } from "@/lib/supabase-admin";
import { fetchAllPages } from "@/lib/supabase-paging";

// ---------------------------------------------------------------------------
// Task access. mst_tasks has no owner column, so the creator is recorded in
// metadata_json.created_by_profile_id. Tasks created before that belong to the
// creator of the earliest set that uses them; adding someone else's task to a
// newer set therefore never takes ownership of it.
// ---------------------------------------------------------------------------

export const TASK_OWNER_KEY = "created_by_profile_id";

export interface TaskAccess {
  canView: boolean;
  canEdit: boolean;
}

export async function getTaskAccess(
  task: { task_id: string; metadata_json?: unknown },
  profileId: string,
  role: string,
): Promise<TaskAccess> {
  if (role === "admin") return { canView: true, canEdit: true };

  const rows = await fetchAllPages<{ batch_id: string }>((from, to) =>
    supabaseAdmin
      .from("trn_task_assignments")
      .select("batch_id")
      .eq("task_id", task.task_id)
      .order("assignment_id", { ascending: true })
      .range(from, to),
  );
  const batchIds = [...new Set(rows.map((row) => row.batch_id))];
  let sets: { created_by: string | null; created_at: string | null }[] = [];
  if (batchIds.length > 0) {
    const { data, error } = await supabaseAdmin
      .from("mst_experiment_batches")
      .select("created_by, created_at")
      .in("batch_id", batchIds);
    if (error) throw error;
    sets = data ?? [];
  }

  const recorded = (task.metadata_json as Record<string, unknown> | null | undefined)?.[TASK_OWNER_KEY];
  const earliest = [...sets].sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")))[0];
  const owner = typeof recorded === "string" ? recorded : earliest?.created_by ?? null;

  const canEdit = owner === profileId;
  return { canEdit, canView: canEdit || sets.some((set) => set.created_by === profileId) };
}

// ---------------------------------------------------------------------------
// Review access. Sharing a student is not enough: the set must be the teacher's
// own, or be linked to the teacher's class the student is in.
// ---------------------------------------------------------------------------

export function canReviewSet(params: {
  role: string;
  profileId: string;
  setCreatedBy: string | null | undefined;
  linkedToClass: boolean;
}): boolean {
  return params.role === "admin" || params.setCreatedBy === params.profileId || params.linkedToClass;
}

export async function requireReviewAccess(
  submission: { profile_id: string; batch_id: string | null },
  profileId: string,
  role: string,
) {
  if (role === "admin") return;

  const { data: classRows, error: classError } = await supabaseAdmin
    .from("tb_classes")
    .select("class_id")
    .eq("teacher_profile_id", profileId)
    .eq("is_active", true);
  if (classError) throw classError;

  const classIds = (classRows ?? []).map((row) => row.class_id).filter(Boolean);
  if (classIds.length === 0) throw new Error("Submission not found for this teacher.");

  const { data: memberships, error: membershipError } = await supabaseAdmin
    .from("tb_class_students")
    .select("class_id")
    .eq("profile_id", submission.profile_id)
    .eq("status", "active")
    .in("class_id", classIds);
  if (membershipError) throw membershipError;
  const sharedClassIds = (memberships ?? []).map((row) => row.class_id);
  if (sharedClassIds.length === 0 || !submission.batch_id) throw new Error("Submission not found for this teacher.");

  const [{ data: batch, error: batchError }, { data: links, error: linkError }] = await Promise.all([
    supabaseAdmin
      .from("mst_experiment_batches")
      .select("created_by")
      .eq("batch_id", submission.batch_id)
      .maybeSingle(),
    supabaseAdmin
      .from("tb_class_sets")
      .select("class_id")
      .eq("batch_id", submission.batch_id)
      .in("class_id", sharedClassIds)
      .limit(1),
  ]);
  if (batchError) throw batchError;
  if (linkError) throw linkError;
  const allowed = canReviewSet({
    role,
    profileId,
    setCreatedBy: batch?.created_by,
    linkedToClass: (links ?? []).length > 0,
  });
  if (!allowed) throw new Error("Submission not found for this teacher.");
}

export const STALE_ANSWER_MESSAGE =
  "The student submitted a new answer after you opened this page. Reload to review the latest answer.";
