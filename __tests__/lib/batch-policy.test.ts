import { describe, expect, it } from "vitest";
import { resolveBatchPolicy, SET_TYPE_ASSIGNMENT, SET_TYPE_EXAM, type BatchPolicyRow } from "@/lib/batch-policy";

const unset: BatchPolicyRow = {
  set_type_id: null,
  allow_run: null,
  allow_multiple_attempts: null,
  show_hint: null,
  show_expected_result: null,
  show_score_to_student: null,
};

describe("resolveBatchPolicy", () => {
  it("exam set with unset columns: no run, single attempt, no feedback", () => {
    const p = resolveBatchPolicy({ ...unset, set_type_id: SET_TYPE_EXAM });
    expect(p.isExam).toBe(true);
    expect(p.allowRun).toBe(false);
    expect(p.allowMultipleAttempts).toBe(false);
    expect(p.showRunFeedback).toBe(false);
    expect(p.showScore).toBe(false);
    expect(p.showHints).toBe(false);
  });

  it("exam set keeps explicit opt-ins for run and retries, but never shows feedback", () => {
    const p = resolveBatchPolicy({ ...unset, set_type_id: SET_TYPE_EXAM, allow_run: true, allow_multiple_attempts: true });
    expect(p.allowRun).toBe(true);
    expect(p.allowMultipleAttempts).toBe(true);
    expect(p.showRunFeedback).toBe(false);
  });

  it("assignment set with unset columns: run, retry and feedback allowed; extras off", () => {
    const p = resolveBatchPolicy({ ...unset, set_type_id: SET_TYPE_ASSIGNMENT });
    expect(p.allowRun).toBe(true);
    expect(p.allowMultipleAttempts).toBe(true);
    expect(p.showRunFeedback).toBe(true);
    expect(p.showRunErrorDetail).toBe(true);
    expect(p.showScore).toBe(false);
    expect(p.showExpectedResult).toBe(false);
    expect(p.showHints).toBe(false);
  });

  it("assignment set respects explicit false and explicit display flags", () => {
    const p = resolveBatchPolicy({
      set_type_id: SET_TYPE_ASSIGNMENT,
      allow_run: false,
      allow_multiple_attempts: false,
      show_hint: true,
      show_expected_result: true,
      show_score_to_student: true,
    });
    expect(p.allowRun).toBe(false);
    expect(p.allowMultipleAttempts).toBe(false);
    expect(p.showHints).toBe(true);
    expect(p.showExpectedResult).toBe(true);
    expect(p.showScore).toBe(true);
  });

  it("batch without a set type (practice / mock) is not treated as an exam", () => {
    const p = resolveBatchPolicy(unset);
    expect(p.isExam).toBe(false);
    expect(p.allowRun).toBe(true);
    expect(p.showRunFeedback).toBe(true);
    expect(p.showRunErrorDetail).toBe(false);
  });

  it("missing batch row falls back to non-exam defaults", () => {
    const p = resolveBatchPolicy(null);
    expect(p.isExam).toBe(false);
    expect(p.allowRun).toBe(true);
    expect(p.allowMultipleAttempts).toBe(true);
  });
});
