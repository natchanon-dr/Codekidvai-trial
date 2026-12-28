/** Outcome export: label_validity follows the learner × batch gate (D4). */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockFrom, mockCsv } = vi.hoisted(() => ({ mockFrom: vi.fn(), mockCsv: vi.fn(() => "") }));

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: { from: mockFrom } }));
vi.mock("@/lib/api-auth", () => ({
  requireAdminOrResearcher: vi.fn(async () => ({ profile_id: "researcher" })),
}));
vi.mock("@/lib/csv-utils", () => ({ convertRowsToCsv: mockCsv }));

import { NextRequest } from "next/server";
import { GET } from "@/app/api/admin/export-dataset/route";
import { CRITERION_KEYS } from "@/lib/label-validity";

type Sub = { profile_id: string; review_status: string; criteria?: readonly string[] };

async function exportRows(subs: Sub[]) {
  const tables: Record<string, unknown[]> = {
    trn_submissions: subs.map((s, i) => ({
      submission_id: `s${i}`, profile_id: s.profile_id, task_id: "t1", batch_id: "b1",
      submitted_at: null, review_status: s.review_status,
    })),
    trn_submission_rubric_scores: subs.flatMap((s, i) =>
      (s.criteria ?? CRITERION_KEYS).map((criterion_key) => ({
        submission_id: `s${i}`, criterion_key, criterion_score: 4, max_criterion_score: 5,
      })),
    ),
  };
  mockFrom.mockImplementation((table: string) => {
    const result = { data: tables[table] ?? [], error: null };
    const chain = {
      select: () => chain,
      in: () => chain,
      insert: () => chain,
      then: (resolve: (v: typeof result) => void) => Promise.resolve(result).then(resolve),
    };
    return chain;
  });
  const res = await GET(new NextRequest("http://localhost/api/admin/export-dataset?type=outcome"));
  expect(res.status).toBe(200);
  const calls = mockCsv.mock.calls as unknown as [Record<string, unknown>[]][];
  return calls[0][0];
}

describe("GET /api/admin/export-dataset?type=outcome — label_validity", () => {
  beforeEach(() => {
    mockFrom.mockReset();
    mockCsv.mockClear();
  });

  it("is teacher_reviewed when the whole learner-batch is reviewed and scored", async () => {
    const rows = await exportRows([
      { profile_id: "p1", review_status: "completed" },
      { profile_id: "p1", review_status: "completed" },
    ]);
    expect(rows.map((r) => r.label_validity)).toEqual(["teacher_reviewed", "teacher_reviewed"]);
  });

  it("is pilot_only for every row of a partly reviewed learner-batch, without affecting other learners", async () => {
    const rows = await exportRows([
      { profile_id: "p1", review_status: "completed" },
      { profile_id: "p1", review_status: "submitted" },
      { profile_id: "p2", review_status: "completed" },
    ]);
    expect(rows.map((r) => r.label_validity)).toEqual(["pilot_only", "pilot_only", "teacher_reviewed"]);
    expect(rows.map((r) => r.is_teacher_reviewed)).toEqual([true, false, true]);
  });

  it("is not teacher_reviewed when criteria are missing", async () => {
    const [partial, none] = await exportRows([
      { profile_id: "p1", review_status: "completed", criteria: CRITERION_KEYS.slice(0, 4) },
      { profile_id: "p2", review_status: "completed", criteria: [] },
    ]);
    expect(partial.label_validity).toBe("pilot_only");
    expect(none.label_validity).toBe("invalid");
  });
});
