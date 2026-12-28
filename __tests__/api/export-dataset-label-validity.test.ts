/** Outcome export: label_validity follows the learner × batch gate (D4). */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createFakeSupabase } from "../helpers/fake-supabase";

const h = vi.hoisted(() => ({
  db: null as unknown as { from: (table: string) => unknown },
  csv: vi.fn(() => ""),
}));

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: { from: (table: string) => h.db.from(table) } }));
vi.mock("@/lib/api-auth", () => ({
  requireAdminOrResearcher: vi.fn(async () => ({ profile_id: "researcher" })),
}));
vi.mock("@/lib/csv-utils", () => ({ convertRowsToCsv: h.csv }));

import { NextRequest } from "next/server";
import { GET } from "@/app/api/admin/export-dataset/route";
import { CRITERION_KEYS } from "@/lib/label-validity";

type Sub = {
  profile_id: string;
  review_status: string;
  teacher?: readonly string[];
  auto?: readonly string[];
  scoredAnswer?: string;
};

async function exportRows(subs: Sub[]) {
  h.db = createFakeSupabase({
    trn_submissions: subs.map((s, i) => ({
      submission_id: `s${i}`, profile_id: s.profile_id, task_id: "t1", batch_id: "b1",
      submitted_at: "v1", review_status: s.review_status,
    })),
    trn_submission_rubric_scores: subs.flatMap((s, i) =>
      (s.auto ?? CRITERION_KEYS).map((criterion_key) => ({
        submission_id: `s${i}`, criterion_key, criterion_score: 1, max_criterion_score: 5,
      })),
    ),
    trn_teacher_criterion_scores: subs.flatMap((s, i) =>
      (s.teacher ?? CRITERION_KEYS).map((criterion_key) => ({
        submission_id: `s${i}`, criterion_key, criterion_score: 1.5, max_criterion_score: 2,
        answer_submitted_at: s.scoredAnswer ?? "v1",
      })),
    ),
  });
  const res = await GET(new NextRequest("http://localhost/api/admin/export-dataset?type=outcome"));
  expect(res.status).toBe(200);
  const calls = h.csv.mock.calls as unknown as [Record<string, unknown>[]][];
  return calls[0][0];
}

describe("GET /api/admin/export-dataset?type=outcome — label_validity", () => {
  beforeEach(() => h.csv.mockClear());

  it("exports teacher scores when the whole learner-batch is reviewed and teacher-scored", async () => {
    const rows = await exportRows([
      { profile_id: "p1", review_status: "completed" },
      { profile_id: "p1", review_status: "completed" },
    ]);
    for (const row of rows) {
      expect(row).toMatchObject({ label_validity: "teacher_reviewed", label_source: "teacher_reviewed", total_2c3l_score: 75, at_risk: 0 });
    }
  });

  it("is pilot_only for every row of a partly reviewed learner-batch, without affecting other learners", async () => {
    const rows = await exportRows([
      { profile_id: "p1", review_status: "completed" },
      { profile_id: "p1", review_status: "submitted" },
      { profile_id: "p2", review_status: "completed" },
    ]);
    expect(rows.map((r) => r.label_validity)).toEqual(["pilot_only", "pilot_only", "teacher_reviewed"]);
    expect(rows.map((r) => r.is_teacher_reviewed)).toEqual([true, false, true]);
    expect(rows[0]).toMatchObject({ label_source: "auto_generated", total_2c3l_score: 20 });
  });

  it("does not validate from automatic, partial or outdated teacher scores", async () => {
    const rows = await exportRows([
      { profile_id: "p1", review_status: "completed", teacher: [] },
      { profile_id: "p2", review_status: "completed", teacher: CRITERION_KEYS.slice(0, 4) },
      { profile_id: "p3", review_status: "completed", scoredAnswer: "v0" },
      { profile_id: "p4", review_status: "completed", teacher: [], auto: [] },
    ]);
    expect(rows.map((r) => r.label_validity)).toEqual(["pilot_only", "pilot_only", "pilot_only", "invalid"]);
  });
});
