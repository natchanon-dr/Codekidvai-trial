// One definition of a set's activity family for the teacher section.
//
// tb_class_sets.family is canonical for a set inside a class. This derives the
// family from the batch row itself, for lists that have no class context.
// Explicit fields win; the code prefix is only a fallback for older rows, so an
// assignment set whose code happens to start with "E" or "L" stays an assignment.

export type BatchFamily = "assignment" | "lab" | "exam";

export interface BatchFamilyFields {
  batch_code?: string | null;
  batch_type?: string | null;
  set_type_id?: number | null;
}

function explicitFamily(batch: BatchFamilyFields): BatchFamily | null {
  if (batch.set_type_id === 1 || batch.batch_type === "assignment_set") return "assignment";
  if (batch.set_type_id === 2 || batch.batch_type === "exam_set") return "exam";
  if (batch.batch_type === "lab_set") return "lab";
  return null;
}

export function getBatchFamily(batch: BatchFamilyFields | null | undefined): BatchFamily {
  if (!batch) return "assignment";
  const explicit = explicitFamily(batch);
  if (explicit) return explicit;
  const code = batch.batch_code ?? "";
  if (/^(SX|SE|X|E)/.test(code)) return "exam";
  if (/^(SL|L)/.test(code)) return "lab";
  return "assignment";
}

/** Stricter than getBatchFamily: excludes batches that match no family (e.g. mock data). */
export function isAssignmentBatch(batch: BatchFamilyFields): boolean {
  const explicit = explicitFamily(batch);
  if (explicit) return explicit === "assignment";
  return /^(SA|A)/.test(batch.batch_code ?? "");
}
