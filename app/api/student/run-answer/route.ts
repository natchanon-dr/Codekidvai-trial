import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedProfile, getBearerToken, createUserClient } from "@/lib/api-auth";
import {
  getOwnedLearningSession,
  getPublishedTaskForScoring,
  scoreTask,
  insertServerAttempt,
  insertServerEvent,
  calculateDurationFromStart,
  getBatchPolicy,
} from "@/lib/server-dataset-utils";

export async function POST(request: NextRequest) {
  const started = Date.now();
  try {
    const token = getBearerToken(request);
    if (!token) throw new Error("Missing authorization token.");
    const profile = await requireAuthenticatedProfile(request);
    const userClient = createUserClient(token);

    const body = await request.json();
    const sessionId = String(body.session_id);
    const taskId = String(body.task_id);
    const answerText = String(body.answer_text ?? "");
    const answerJson = (body.answer_json ?? null) as Record<string, unknown> | null;

    const session = await getOwnedLearningSession(
      { session_id: sessionId, profile_id: profile.profile_id, task_id: taskId },
      userClient,
    );
    // Batch rules: exams (and batches with allow_run = false) do not accept runs.
    const policy = await getBatchPolicy(session.batch_id as string | null, userClient);
    if (!policy.allowRun) {
      return NextResponse.json({ error: "Running answers is not allowed in this set." }, { status: 403 });
    }
    // Task metadata is published content — read with admin client so RLS on mst_tasks doesn't block students
    const task = await getPublishedTaskForScoring(taskId);
    const result = await scoreTask({ task, answer_text: answerText, answer_json: answerJson });
    const executionTimeMs = Date.now() - started;

    await insertServerEvent(
      {
        session_id: sessionId,
        profile_id: profile.profile_id,
        task_id: taskId,
        event_type: "sql_run",
        event_value: "run_button_click",
        duration_from_start: calculateDurationFromStart(session.started_at),
        metadata_json: { answer_length: answerText.length },
      },
      userClient,
    );
    await insertServerAttempt(
      {
        session_id: sessionId,
        profile_id: profile.profile_id,
        task_id: taskId,
        attempt_type: "run",
        answer_text: answerText,
        answer_json: answerJson,
        is_correct: result.is_correct,
        score: result.score,
        error_type: result.error_type,
        error_message: result.error_message,
        execution_time_ms: executionTimeMs,
      },
      userClient,
    );
    await insertServerEvent(
      {
        session_id: sessionId,
        profile_id: profile.profile_id,
        task_id: taskId,
        event_type: result.is_correct ? "sql_success" : "sql_error",
        event_value: result.is_correct ? "answer_matched_expected" : "answer_mismatch",
        duration_from_start: calculateDurationFromStart(session.started_at),
      },
      userClient,
    );

    // The attempt and the sql_success / sql_error event above always record
    // the true result for research. Only the response to the student is
    // withheld when the set does not give immediate feedback (exam sets).
    if (!policy.showRunFeedback) {
      return NextResponse.json({ feedback_hidden: true, execution_time_ms: executionTimeMs });
    }
    return NextResponse.json({ ...result, feedback_hidden: false, execution_time_ms: executionTimeMs });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Run failed." },
      { status: 400 },
    );
  }
}
