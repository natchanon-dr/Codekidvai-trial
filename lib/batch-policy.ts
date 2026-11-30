// ---------------------------------------------------------------------------
// Batch policy — one place that turns an mst_experiment_batches row into the
// rules the student task page and the run / submit API routes must follow.
//
// Set types (mst_set_types):
//   1 = ASSIGNMENT_SET — "Students can run, retry, and see feedback."
//   2 = EXAM_SET       — "Single attempt, no immediate feedback or expected
//                         result shown."
//
// Policy columns may be NULL (most live batches leave them unset). A NULL
// must fall back to the set type's documented behaviour, not to "allowed":
// treating NULL as allowed is what let the exam set SX260001 show run
// feedback and accept unlimited resubmits.
// ---------------------------------------------------------------------------

export const SET_TYPE_ASSIGNMENT = 1;
export const SET_TYPE_EXAM = 2;

export type BatchPolicyRow = {
  set_type_id: number | null;
  allow_run: boolean | null;
  allow_multiple_attempts: boolean | null;
  show_hint: boolean | null;
  show_expected_result: boolean | null;
  show_score_to_student: boolean | null;
};

export type EffectiveBatchPolicy = {
  isExam: boolean;
  isAssignment: boolean;
  /** Student may press Run (server rejects runs when false). */
  allowRun: boolean;
  /** Student may submit again after a first submission. */
  allowMultipleAttempts: boolean;
  /** Run responses may reveal correct / incorrect to the student. */
  showRunFeedback: boolean;
  /** Error messages explaining a wrong run may be shown. */
  showRunErrorDetail: boolean;
  showScore: boolean;
  showExpectedResult: boolean;
  showHints: boolean;
};

export const BATCH_POLICY_COLUMNS =
  "set_type_id, allow_run, allow_multiple_attempts, show_hint, show_expected_result, show_score_to_student";

export function resolveBatchPolicy(row: BatchPolicyRow | null): EffectiveBatchPolicy {
  const isExam = row?.set_type_id === SET_TYPE_EXAM;
  const isAssignment = row?.set_type_id === SET_TYPE_ASSIGNMENT;
  return {
    isExam,
    isAssignment,
    allowRun: row?.allow_run ?? !isExam,
    allowMultipleAttempts: row?.allow_multiple_attempts ?? !isExam,
    showRunFeedback: !isExam,
    showRunErrorDetail: isAssignment,
    showScore: isAssignment && (row?.show_score_to_student ?? false),
    showExpectedResult: isAssignment && (row?.show_expected_result ?? false),
    showHints: isAssignment && (row?.show_hint ?? false),
  };
}
