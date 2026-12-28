import { CRITERIA } from "@/lib/criteria";

// Validated-label gate (target contract D4, approved 2026-12-28).
//
// The label unit is learner × batch. A label is teacher-validated only when
// EVERY submission in the learner-batch has review_status = 'completed' AND
// each of those submissions has all five 2C3L criteria scored BY A TEACHER on
// the current answer (lib/teacher-scores.ts). Automatic scores never count.

export const CRITERION_KEYS = CRITERIA.map((criterion) => criterion.key);

export interface LabelSubmission {
  review_status: string | null | undefined;
  /** Criteria scored by a teacher on the current answer. */
  teacherScoredKeys: Iterable<string>;
}

export function hasAllCriteria(scoredKeys: Iterable<string>): boolean {
  const keys = new Set(scoredKeys);
  return CRITERION_KEYS.every((k) => keys.has(k));
}

/** `submissions` must be all submissions of one learner in one batch. */
export function isLabelValidated(submissions: readonly LabelSubmission[]): boolean {
  return (
    submissions.length > 0 &&
    submissions.every((s) => s.review_status === "completed" && hasAllCriteria(s.teacherScoredKeys))
  );
}
