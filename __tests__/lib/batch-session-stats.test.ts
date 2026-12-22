import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }));

import { statsForBatch, summarizeBatchSessions } from "@/lib/analysis/batch-session-stats";

const row = (batch_id: string, session_id: string, profile_id: string) => ({ batch_id, session_id, profile_id });

describe("summarizeBatchSessions", () => {
  it("counts distinct sessions and learners per batch, never per class", () => {
    const stats = summarizeBatchSessions([
      row("b1", "s1", "p1"),
      row("b1", "s2", "p1"),
      row("b1", "s3", "p2"),
      row("b2", "s4", "p1"), // same learner, other batch of the same class
    ]);
    expect(stats.get("b1")).toEqual({ session_count: 3, learner_count: 2 });
    expect(stats.get("b2")).toEqual({ session_count: 1, learner_count: 1 });
  });

  it("does not double-count a session that appears twice (overlapping pages)", () => {
    const stats = summarizeBatchSessions([row("b1", "s1", "p1"), row("b1", "s1", "p1")]);
    expect(stats.get("b1")).toEqual({ session_count: 1, learner_count: 1 });
  });
});

describe("statsForBatch", () => {
  const stats = summarizeBatchSessions([row("b1", "s1", "p1")]);
  it("returns the batch's stats", () => {
    expect(statsForBatch(stats, "b1")).toEqual({ session_count: 1, learner_count: 1 });
  });
  it.each([null, undefined, "", "unknown"])("returns zeros for %s", (bid) => {
    expect(statsForBatch(stats, bid)).toEqual({ session_count: 0, learner_count: 0 });
  });
});
