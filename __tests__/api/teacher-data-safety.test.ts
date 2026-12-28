/** Teacher section: edits must not damage learner records or cross teacher boundaries. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type Row, type Tables } from "../helpers/fake-supabase";

const h = vi.hoisted(() => ({
  db: null as unknown as { from: (table: string) => unknown },
  user: { profile_id: "teacherA", role: "teacher", participant_code: "T", user_id: "u", consent_accepted: true },
}));

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: { from: (table: string) => h.db.from(table) } }));
vi.mock("@/lib/api-auth", () => ({
  requireTeacherOrAdmin: vi.fn(async () => h.user),
  requireAuthenticatedProfile: vi.fn(async () => h.user),
  getBearerToken: () => "token",
  createUserClient: () => ({ from: (table: string) => h.db.from(table) }),
}));
vi.mock("@/lib/server-dataset-utils", () => ({
  getOwnedLearningSession: vi.fn(async () => ({ batch_id: "set1", assignment_id: "a1", started_at: "2026-01-01T00:00:00Z" })),
  getPublishedTaskForScoring: vi.fn(async () => ({ task_type: "sql_text", scoring_rubric_json: null })),
  scoreTask: vi.fn(async () => ({ is_correct: true, score: 10, error_type: null, error_message: null })),
  insertRubricScores: vi.fn(),
  insertServerAttempt: vi.fn(),
  insertServerEvent: vi.fn(),
  calculateDurationFromStart: () => 1,
  getBatchPolicy: vi.fn(async () => ({ allowMultipleAttempts: true, showRunFeedback: true })),
}));

import { PATCH as patchSet } from "@/app/api/teacher/assignmentsets/[setId]/route";
import { GET as getTask, PATCH as patchTask } from "@/app/api/teacher/assignments/[assignmentId]/route";
import { POST as createTask } from "@/app/api/teacher/assignments/route";
import { GET as getReview, PATCH as patchReview } from "@/app/api/teacher/submissions/route";
import { POST as joinClass } from "@/app/api/student/classes/join/route";
import { POST as submitAnswer } from "@/app/api/student/submit-answer/route";

let db: ReturnType<typeof createFakeSupabase>;
function seed(tables: Tables) {
  db = createFakeSupabase(tables);
  h.db = db;
}
function as(profile_id: string, role = "teacher") {
  h.user = { ...h.user, profile_id, role };
}
function req(path: string, method = "GET", body?: unknown) {
  return new NextRequest(`http://localhost${path}`, { method, body: body ? JSON.stringify(body) : undefined });
}
const assignment = (id: string, profile: string, task: string, order: number, status = "assigned", batch = "set1"): Row => ({
  assignment_id: id, batch_id: batch, profile_id: profile, task_id: task, assigned_order: order, status, completed_at: status === "completed" ? "done" : null,
});
const set = (batch_id: string, created_by: string, created_at: string, batch_code = "SX1"): Row => ({ batch_id, batch_code, batch_name: batch_id, created_by, created_at });

beforeEach(() => as("teacherA"));

describe("saving a set's task list", () => {
  const save = (tasks: string[]) =>
    patchSet(req("/x", "PATCH", { batch_name: "New name", assignments: tasks.map((task_id, i) => ({ task_id, assigned_order: i + 1 })) }), {
      params: Promise.resolve({ setId: "set1" }),
    });
  const rows = (profile: string) =>
    db.tables.trn_task_assignments
      .filter((r) => r.profile_id === profile)
      .sort((a, b) => Number(a.assigned_order) - Number(b.assigned_order))
      .map((r) => [r.task_id, r.assigned_order, r.status]);

  beforeEach(() => seed({
    mst_experiment_batches: [set("set1", "teacherA", "2026-01-01")],
    trn_task_assignments: [
      assignment("a1", "s1", "t1", 1, "completed"), assignment("a2", "s1", "t2", 2, "in_progress"), assignment("a3", "s1", "t3", 3),
      assignment("b1", "s2", "t1", 1), assignment("b2", "s2", "t2", 2), assignment("b3", "s2", "t3", 3),
    ],
    trn_submissions: [{ submission_id: "x", batch_id: "set1", task_id: "t1", profile_id: "s1" }],
  }));

  it("keeps each learner's progress when nothing changed", async () => {
    expect((await save(["t1", "t2", "t3"])).status).toBe(200);
    expect(rows("s1")).toEqual([["t1", 1, "completed"], ["t2", 2, "in_progress"], ["t3", 3, "assigned"]]);
  });

  it("reorders tasks without colliding on position or losing progress", async () => {
    expect((await save(["t3", "t1", "t2"])).status).toBe(200);
    expect(rows("s1")).toEqual([["t3", 1, "assigned"], ["t1", 2, "completed"], ["t2", 3, "in_progress"]]);
    expect(rows("s2").map((r) => r[1])).toEqual([1, 2, 3]);
  });

  it("adds a new task for every learner in the set", async () => {
    expect((await save(["t4", "t1", "t2", "t3"])).status).toBe(200);
    expect(rows("s1")[0]).toEqual(["t4", 1, "assigned"]);
    expect(rows("s2")).toHaveLength(4);
  });

  it("refuses to remove a task with a submission, and changes nothing", async () => {
    const before = structuredClone(db.tables);
    const res = await save(["t2", "t3"]);
    expect(res.status).toBe(409);
    expect(db.tables).toEqual(before);
    expect(db.writes).toEqual([]);
  });

  it("refuses to remove a task a student has only started", async () => {
    db.tables.trn_learning_sessions = [{ session_id: "l", batch_id: "set1", task_id: "t2", profile_id: "s1" }];
    expect((await save(["t1", "t3"])).status).toBe(409);
  });

  it("removes a task nobody has worked on", async () => {
    expect((await save(["t1", "t2"])).status).toBe(200);
    expect(rows("s1")).toEqual([["t1", 1, "completed"], ["t2", 2, "in_progress"]]);
  });
});

describe("task access", () => {
  const view = (id: string) => getTask(req("/x?family=exam"), { params: Promise.resolve({ assignmentId: id }) });
  const edit = (id: string) =>
    patchTask(req("/x?family=exam", "PATCH", { expected_answer: "changed" }), { params: Promise.resolve({ assignmentId: id }) });

  beforeEach(() => seed({
    mst_tasks: [
      { task_id: "legacy", task_code: "XQT0001", expected_answer: "secret", metadata_json: null },
      { task_id: "unused", task_code: "XQT0002", expected_answer: "secret", metadata_json: { created_by_profile_id: "teacherA" } },
    ],
    mst_experiment_batches: [set("setA", "teacherA", "2026-01-01"), set("setB", "teacherB", "2026-02-01")],
    trn_task_assignments: [assignment("a", "s1", "legacy", 1, "assigned", "setA")],
  }));

  it("lets the owner view and edit an exam task", async () => {
    expect((await view("legacy")).status).toBe(200);
    expect((await edit("legacy")).status).toBe(200);
  });

  it("blocks another teacher from an exam task", async () => {
    as("teacherB");
    const res = await view("legacy");
    expect(res.status).toBe(403);
    expect(JSON.stringify(await res.json())).not.toContain("secret");
    expect((await edit("legacy")).status).toBe(403);
    expect(db.tables.mst_tasks[0].expected_answer).toBe("secret");
  });

  it("lets a teacher who reuses a task view it but not change or take it over", async () => {
    db.tables.trn_task_assignments.push(assignment("b", "s2", "legacy", 1, "assigned", "setB"));
    as("teacherB");
    expect((await view("legacy")).status).toBe(200);
    expect((await edit("legacy")).status).toBe(403);
    as("teacherA");
    expect((await edit("legacy")).status).toBe(200);
  });

  it("lets the creator open a task not yet in any set, and nobody else", async () => {
    expect((await edit("unused")).status).toBe(200);
    as("teacherB");
    expect((await view("unused")).status).toBe(403);
    as("admin1", "admin");
    expect((await edit("unused")).status).toBe(200);
  });

  it("records the creator on new tasks", async () => {
    const res = await createTask(req("/x", "POST", { family: "exam", task_code: "XQT0003", task_title: "T" }));
    expect(res.status).toBe(201);
    expect(db.tables.mst_tasks.at(-1)?.metadata_json).toEqual({ created_by_profile_id: "teacherA" });
  });
});

describe("reviewing submissions", () => {
  const review = (body: Row) => patchReview(req("/x", "PATCH", { submission_id: "sub1", review_status: "completed", ...body }));

  // s1 is in a class of each teacher; set1 belongs to teacher A.
  beforeEach(() => seed({
    tb_classes: [
      { class_id: "cA", class_code: "A", teacher_profile_id: "teacherA", is_active: true },
      { class_id: "cB", class_code: "B", teacher_profile_id: "teacherB", is_active: true },
    ],
    tb_class_students: [
      { class_id: "cA", profile_id: "s1", status: "active" }, { class_id: "cB", profile_id: "s1", status: "active" },
    ],
    tb_class_sets: [{ class_id: "cA", batch_id: "set1" }],
    mst_experiment_batches: [set("set1", "teacherA", "2026-01-01", "SAQT1")],
    mst_profiles: [{ profile_id: "s1", participant_code: "P1" }],
    mst_tasks: [{ task_id: "t1", max_score: 10 }],
    trn_task_assignments: [assignment("a1", "s1", "t1", 1, "completed")],
    trn_submissions: [{ submission_id: "sub1", profile_id: "s1", batch_id: "set1", task_id: "t1", submitted_at: "v1", review_status: "submitted" }],
  }));

  it("lets the set's teacher review", async () => {
    expect((await review({ submitted_at: "v1" })).status).toBe(200);
    expect(db.tables.trn_submissions[0].review_status).toBe("completed");
  });

  it("does not show or accept reviews from another teacher who shares the student", async () => {
    as("teacherB");
    expect((await review({ submitted_at: "v1" })).status).toBe(400);
    expect(db.tables.trn_submissions[0].review_status).toBe("submitted");
    const json = await (await getReview(req("/x"))).json();
    expect(json.classes[0].assignment_sets).toEqual([]);
  });

  it("allows a class teacher when the set is linked to their class", async () => {
    db.tables.tb_class_sets.push({ class_id: "cB", batch_id: "set1" });
    as("teacherB");
    expect((await review({ submitted_at: "v1" })).status).toBe(200);
    const json = await (await getReview(req("/x"))).json();
    expect(json.classes[0].assignment_sets).toHaveLength(1);
  });

  it("rejects a review of an answer that has since been replaced", async () => {
    db.tables.trn_submissions[0].submitted_at = "v2";
    expect((await review({ submitted_at: "v1" })).status).toBe(409);
    expect(db.tables.trn_submissions[0].review_status).toBe("submitted");
  });

  it("shows every submission past the 1000-row cap", async () => {
    const tasks = Array.from({ length: 1100 }, (_, i) => `task${i}`);
    db.tables.mst_tasks = tasks.map((task_id) => ({ task_id, max_score: 10 }));
    db.tables.trn_task_assignments = tasks.map((t, i) => assignment(`a${i}`, "s1", t, i + 1));
    db.tables.trn_submissions = tasks.map((t, i) => ({ submission_id: `s${i}`, profile_id: "s1", batch_id: "set1", task_id: t, submitted_at: "v1" }));
    const json = await (await getReview(req("/x"))).json();
    expect(json.classes[0].assignment_sets[0].students[0].submitted_count).toBe(1100);
  });
});

describe("student side of the same rules", () => {
  it("sends a completed review back to submitted when the student resubmits", async () => {
    as("s1", "student");
    seed({ trn_submissions: [{ submission_id: "sub1", profile_id: "s1", batch_id: "set1", task_id: "t1", review_status: "completed", review_score: 7, teacher_feedback: "ok" }] });
    const res = await submitAnswer(req("/x", "POST", { session_id: "l1", task_id: "t1", batch_id: "set1", answer_text: "select 2" }));
    expect(res.status).toBe(200);
    expect(db.tables.trn_submissions).toHaveLength(1);
    expect(db.tables.trn_submissions[0]).toMatchObject({ final_answer_text: "select 2", review_status: "submitted", review_score: 7, teacher_feedback: "ok" });
  });

  it("gives a new student every task of a set with more than 1000 assignment rows", async () => {
    const existing = Array.from({ length: 60 }, (_, s) => Array.from({ length: 20 }, (_, t) => assignment(`a${s}-${t}`, `s${s}`, `t${t}`, t + 1))).flat();
    seed({
      tb_classes: [{ class_id: "c1", class_code: "C1", is_active: true, is_open_for_enrollment: true, register_from: null, register_to: null }],
      tb_class_sets: [{ class_id: "c1", batch_id: "set1" }],
      trn_task_assignments: existing,
    });
    as("newcomer", "student");
    expect((await joinClass(req("/x", "POST", { class_code: "C1" }))).status).toBe(201);
    expect(db.tables.trn_task_assignments.filter((r) => r.profile_id === "newcomer")).toHaveLength(20);
  });
});
