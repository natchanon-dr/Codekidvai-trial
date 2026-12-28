import { NextRequest, NextResponse } from "next/server";
import { requireTeacherOrAdmin } from "@/lib/api-auth";
import { CRITERIA, parseCriterionScores } from "@/lib/criteria";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { requireReviewAccess, STALE_ANSWER_MESSAGE } from "@/lib/teacher-access";
import { isMissingTable } from "@/lib/teacher-scores";

type Body = { submission_id?: string; submitted_at?: string | null; scores?: unknown };

// PUT: save a teacher's five 2C3L scores for one submission (all or none).
// Automatic scores, the overall review score and the review status are untouched.
export async function PUT(request: NextRequest) {
  try {
    const profile = await requireTeacherOrAdmin(request);
    const body = (await request.json()) as Body;
    const submissionId = String(body.submission_id ?? "").trim();
    if (!submissionId) throw new Error("Submission is required.");

    const parsed = parseCriterionScores(body.scores);
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const { data: submission, error: submissionError } = await supabaseAdmin
      .from("trn_submissions")
      .select("submission_id, profile_id, batch_id, submitted_at")
      .eq("submission_id", submissionId)
      .maybeSingle();
    if (submissionError) throw submissionError;
    if (!submission) throw new Error("Submission not found.");
    await requireReviewAccess(submission, profile.profile_id, profile.role);

    if (!submission.submitted_at || body.submitted_at !== submission.submitted_at) {
      return NextResponse.json({ error: STALE_ANSWER_MESSAGE }, { status: 409 });
    }

    // Storing the answer's own submitted_at means a resubmission that lands
    // during this save simply leaves these scores attached to the old answer.
    const now = new Date().toISOString();
    const rows = CRITERIA.map(({ key, max }) => ({
      submission_id: submissionId,
      criterion_key: key,
      criterion_score: parsed.scores[key],
      max_criterion_score: max,
      answer_submitted_at: submission.submitted_at,
      scored_by: profile.profile_id,
      scored_at: now,
    }));
    const { error } = await supabaseAdmin
      .from("trn_teacher_criterion_scores")
      .upsert(rows, { onConflict: "submission_id,criterion_key", ignoreDuplicates: false });
    if (isMissingTable(error)) {
      return NextResponse.json({ error: "2C3L scoring is not available until migration 031 is applied." }, { status: 503 });
    }
    if (error) throw error;

    return NextResponse.json({ submission_id: submissionId, scores: parsed.scores });
  } catch (error) {
    console.error("Teacher criterion score API error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to save 2C3L scores." },
      { status: 400 },
    );
  }
}
