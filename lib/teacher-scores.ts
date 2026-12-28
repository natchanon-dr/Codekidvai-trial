import { supabaseAdmin } from "@/lib/supabase-admin";
import { fetchAllByIds } from "@/lib/supabase-paging";

export interface TeacherScoreRow {
  submission_id: string;
  criterion_key: string;
  criterion_score: number;
  max_criterion_score: number;
  answer_submitted_at: string;
}

/** Table missing: migration 031 has not been applied yet. */
export function isMissingTable(error: { code?: string } | null | undefined): boolean {
  return error?.code === "PGRST205" || error?.code === "42P01";
}

/**
 * Teacher criterion scores by submission, only where they were given to the
 * submission's CURRENT answer. Scores of a replaced answer are left out.
 */
export async function getCurrentTeacherScores(
  submissions: ReadonlyArray<{ submission_id: string; submitted_at: string | null }>,
): Promise<{ available: boolean; bySubmission: Map<string, TeacherScoreRow[]> }> {
  const bySubmission = new Map<string, TeacherScoreRow[]>();
  const probe = await supabaseAdmin.from("trn_teacher_criterion_scores").select("submission_id").limit(1);
  if (isMissingTable(probe.error)) return { available: false, bySubmission };
  if (probe.error) throw new Error(probe.error.message);

  const currentAnswer = new Map(submissions.map((s) => [s.submission_id, s.submitted_at]));
  const rows = await fetchAllByIds<TeacherScoreRow>([...currentAnswer.keys()], (ids, from, to) =>
    supabaseAdmin
      .from("trn_teacher_criterion_scores")
      .select("submission_id, criterion_key, criterion_score, max_criterion_score, answer_submitted_at")
      .in("submission_id", ids)
      .order("submission_id", { ascending: true })
      .order("criterion_key", { ascending: true })
      .range(from, to),
  );
  for (const row of rows) {
    if (row.answer_submitted_at !== currentAnswer.get(row.submission_id)) continue;
    const list = bySubmission.get(row.submission_id) ?? [];
    list.push({
      ...row,
      criterion_score: Number(row.criterion_score),
      max_criterion_score: Number(row.max_criterion_score),
    });
    bySubmission.set(row.submission_id, list);
  }
  return { available: true, bySubmission };
}
