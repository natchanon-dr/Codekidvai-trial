/** Teacher 2C3L scoring: teacher scores → researcher label, including resubmission. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type Row } from "../helpers/fake-supabase";

const h = vi.hoisted(() => ({
  db: null as unknown as { from: (table: string) => unknown },
  user: { profile_id: "teacherA", role: "teacher" },
}));
vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: { from: (table: string) => h.db.from(table) } }));
vi.mock("@/lib/api-auth", () => ({
  requireTeacherOrAdmin: vi.fn(async () => h.user),
  requireAdminOrResearcher: vi.fn(async () => h.user),
}));

import { PUT } from "@/app/api/teacher/submissions/criteria/route";
import { GET as getReview, PATCH as patchReview } from "@/app/api/teacher/submissions/route";
import { GET as getLabels } from "@/app/api/researcher/teacher-review/route";
import { CRITERIA, parseCriterionScores } from "@/lib/criteria";

const SCORES = { c1_correctness_result: 3, c2_semantic_consistency: 1, l1_logical_reasoning: 1, l2_learning_process: 0.5, l3_difficulty_complexity: 0.5 };
let db: ReturnType<typeof createFakeSupabase>;
const req = (method: string, body?: Row) =>
  new NextRequest("http://localhost/x", { method, body: body ? JSON.stringify(body) : undefined });
const put = (body: Row = {}) => PUT(req("PUT", { submission_id: "sub1", submitted_at: "v1", scores: SCORES, ...body }));
const label = async () => (await (await getLabels(req("GET"))).json()).records[0];

beforeEach(() => {
  h.user = { profile_id: "teacherA", role: "teacher" };
  db = createFakeSupabase({
    tb_classes: [
      { class_id: "cA", class_code: "A", teacher_profile_id: "teacherA", is_active: true },
      { class_id: "cB", class_code: "B", teacher_profile_id: "teacherB", is_active: true },
    ],
    tb_class_students: [{ class_id: "cA", profile_id: "s1", status: "active" }, { class_id: "cB", profile_id: "s1", status: "active" }],
    tb_class_sets: [{ class_id: "cA", batch_id: "set1" }],
    mst_experiment_batches: [{ batch_id: "set1", batch_code: "SAQT1", created_by: "teacherA" }],
    mst_profiles: [{ profile_id: "s1", participant_code: "P1" }],
    mst_tasks: [{ task_id: "t1", max_score: 10 }],
    trn_task_assignments: [{ assignment_id: "a1", batch_id: "set1", profile_id: "s1", task_id: "t1", assigned_order: 1 }],
    trn_submissions: [{ submission_id: "sub1", profile_id: "s1", batch_id: "set1", task_id: "t1", submitted_at: "v1", review_status: "submitted", review_score: 4 }],
    trn_teacher_criterion_scores: [],
  });
  h.db = db;
});

describe("saving teacher 2C3L scores", () => {
  it("stores five rows and leaves the submission itself unchanged", async () => {
    const before = structuredClone(db.tables.trn_submissions);
    expect((await put()).status).toBe(200);
    expect(db.tables.trn_teacher_criterion_scores).toHaveLength(5);
    expect(db.tables.trn_teacher_criterion_scores[0]).toMatchObject({ scored_by: "teacherA", answer_submitted_at: "v1", max_criterion_score: 3 });
    expect(db.tables.trn_submissions).toEqual(before);
  });

  it("replaces the scores on a second save and returns them to the review page", async () => {
    await put();
    await put({ scores: { ...SCORES, c1_correctness_result: 2 } });
    expect(db.tables.trn_teacher_criterion_scores).toHaveLength(5);
    const json = await (await getReview(req("GET"))).json();
    expect(json.criterion_scoring_available).toBe(true);
    expect(json.classes[0].assignment_sets[0].students[0].tasks[0].submission.teacher_criterion_scores.c1_correctness_result).toBe(2);
  });

  it("refuses missing, out-of-range and outdated input", async () => {
    expect((await put({ scores: { ...SCORES, l3_difficulty_complexity: undefined } })).status).toBe(400);
    expect((await put({ scores: { ...SCORES, l3_difficulty_complexity: 2 } })).status).toBe(400);
    expect((await put({ submitted_at: "v0" })).status).toBe(409);
    expect(db.tables.trn_teacher_criterion_scores).toEqual([]);
  });

  it("refuses a teacher who only shares the student", async () => {
    h.user = { profile_id: "teacherB", role: "teacher" };
    expect((await put()).status).toBe(400);
    expect(db.tables.trn_teacher_criterion_scores).toEqual([]);
  });

  it("reports scoring as unavailable before migration 031, without breaking the page", async () => {
    const missing = { data: null, error: { code: "PGRST205", message: "missing" } };
    const chain: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(missing).then(ok) };
    for (const m of ["select", "limit", "upsert"]) chain[m] = () => chain;
    h.db = { from: (table: string) => (table === "trn_teacher_criterion_scores" ? chain : db.from(table)) };
    expect((await put()).status).toBe(503);
    const review = await getReview(req("GET"));
    expect(review.status).toBe(200);
    expect((await review.json()).criterion_scoring_available).toBe(false);
    expect((await label()).is_teacher_reviewed).toBe(false);
  });
});

describe("researcher label", () => {
  it("validates only after scoring and approval, and stops after a resubmission", async () => {
    await put();
    expect((await label()).is_teacher_reviewed).toBe(false);

    const approve = await patchReview(req("PATCH", { submission_id: "sub1", submitted_at: "v1", review_status: "completed" }));
    expect(approve.status).toBe(200);
    expect(await label()).toMatchObject({ is_teacher_reviewed: true, label_validity: "teacher_reviewed", total_2c3l_score: 60, at_risk: 1 });

    // New answer, and even a careless re-approval: the old scores must not count.
    Object.assign(db.tables.trn_submissions[0], { submitted_at: "v2", review_status: "completed" });
    expect((await label()).is_teacher_reviewed).toBe(false);
    expect((await put({ submitted_at: "v2" })).status).toBe(200);
    expect((await label()).is_teacher_reviewed).toBe(true);
  });
});

describe("criteria", () => {
  it("uses the approved 30/20/20/15/15 weights", () => {
    expect(CRITERIA.map((c) => c.max * 10)).toEqual([30, 20, 20, 15, 15]);
  });
  it("accepts typed text but not blanks", () => {
    const text = Object.fromEntries(CRITERIA.map((c) => [c.key, "1"]));
    expect(parseCriterionScores(text)).toHaveProperty("scores");
    expect(parseCriterionScores({ ...text, c1_correctness_result: "" })).toEqual({ error: "C1 needs a score." });
  });
});
