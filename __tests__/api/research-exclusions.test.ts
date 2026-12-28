/** The research team's own test account must not appear in any research result. */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase } from "../helpers/fake-supabase";
import { RESEARCH_EXCLUDED_ACCOUNTS, withoutExcludedAccounts } from "@/lib/research-exclusions";

const h = vi.hoisted(() => ({
  db: null as unknown as { from: (table: string) => unknown },
  csv: vi.fn(() => ""),
}));
vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: { from: (table: string) => h.db.from(table) } }));
vi.mock("@/lib/api-auth", () => ({ requireAdminOrResearcher: vi.fn(async () => ({ profile_id: "researcher" })) }));
vi.mock("@/lib/csv-utils", () => ({ convertRowsToCsv: h.csv }));

import { GET as exportDataset } from "@/app/api/admin/export-dataset/route";
import { GET as teacherReview } from "@/app/api/researcher/teacher-review/route";
import { POST as createTagRun } from "@/app/api/researcher/final-result-analysis/route";
import { fetchBatchSessionStats } from "@/lib/analysis/batch-session-stats";

const [mine] = RESEARCH_EXCLUDED_ACCOUNTS;
const people = [
  { profile_id: mine.profile_id, participant_code: mine.participant_code },
  { profile_id: "p1", participant_code: "P1" },
];
let db: ReturnType<typeof createFakeSupabase>;

beforeEach(() => {
  h.csv.mockClear();
  const rows = people.map((p, i) => ({ ...p, batch_id: "b1", session_id: `s${i}`, submission_id: `sub${i}`, task_id: "t1", review_status: "submitted", submitted_at: "v1", event_id: i, attempt_id: `a${i}`, event_order: 1, event_type: "run" }));
  db = createFakeSupabase({
    mst_profiles: people,
    trn_submissions: rows,
    trn_learning_sessions: rows,
    vw_dataset_session_level: rows,
    vw_dataset_attempt_level: rows,
    vw_dataset_sequence_level: rows,
    vw_dataset_raw_event_log: rows,
  });
  h.db = db;
});

describe("research exclusions", () => {
  it("matches on either identifier and keeps everyone else", () => {
    expect(withoutExcludedAccounts([{ profile_id: mine.profile_id }, { participant_code: mine.participant_code }, { profile_id: "p1" }, { profile_id: null }]))
      .toEqual([{ profile_id: "p1" }, { profile_id: null }]);
  });

  it.each(["outcome", "session", "attempt", "sequence", "raw_event"])("leaves the account out of the %s export and records it", async (type) => {
    const res = await exportDataset(new NextRequest(`http://localhost/x?type=${type}`));
    expect(res.status).toBe(200);
    const [rows] = (h.csv.mock.calls as unknown as [{ participant_code: string }[]][])[0];
    expect(rows.map((row) => row.participant_code)).toEqual(["P1"]);
    expect(db.tables.trn_dataset_exports[0]).toMatchObject({ row_count: 1, filter_json: { excluded_participants: [mine.participant_code] } });
  });

  it("leaves the account out of labels and participant counts", async () => {
    const { records, summary } = await (await teacherReview(new NextRequest("http://localhost/x"))).json();
    expect(records.map((r: { participant_code: string }) => r.participant_code)).toEqual(["P1"]);
    expect(summary.total_participants).toBe(1);
  });

  it("leaves the account out of a new TAG run", async () => {
    db.tables.mst_datasets = [{ id: "d1", code: "D1", name: "D1", task_set_id: "b1" }];
    const res = await createTagRun(new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify({ dataset_id: "d1" }) }));
    expect(res.status).toBeLessThan(300);
    const { learners } = db.tables.mst_pipeline_run_results[0].result as { learners: { participant_code: string }[] };
    expect(learners.map((l) => l.participant_code)).toEqual(["P1"]);
  });

  it("leaves the account out of dataset session counts", async () => {
    expect((await fetchBatchSessionStats(["b1"])).get("b1")).toEqual({ session_count: 1, learner_count: 1 });
  });

  it("is applied in every file that reads learner data for research", () => {
    const files = ["app/api/researcher", "lib/analysis"].flatMap((dir) =>
      readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts")).map((f) => path.join(dir, f)));
    const unfiltered = [...files, "app/api/admin/export-dataset/route.ts"].filter((file) => {
      const source = readFileSync(file, "utf8");
      return /from\(\s*"(trn_submissions|trn_learning_sessions|trn_attempts|trn_event_logs|vw_dataset_\w+)"/.test(source)
        && !source.includes("withoutExcludedAccounts(");
    });
    expect(unfiltered).toEqual([]);
  });
});
