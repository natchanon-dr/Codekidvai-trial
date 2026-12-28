import { describe, expect, it } from "vitest";
import { getBatchFamily, isAssignmentBatch } from "@/lib/batch-family";
import { fetchAllByIds, ID_CHUNK_SIZE } from "@/lib/supabase-paging";
import { normalizeTaskOrder } from "@/lib/set-assignments";
import { vi } from "vitest";

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: {} }));

describe("getBatchFamily", () => {
  it.each([
    [{ batch_code: "SAQT0001", batch_type: "assignment_set", set_type_id: 1 }, "assignment"],
    [{ batch_code: "SX0001", batch_type: "exam_set", set_type_id: 2 }, "exam"],
    [{ batch_code: "SLQT0001", batch_type: "practice", set_type_id: null }, "lab"],
    [{ batch_code: "MOCK1", batch_type: "practice" }, "assignment"],
    [{ batch_code: "EXTRA1", batch_type: "assignment_set", set_type_id: 1 }, "assignment"],
    [undefined, "assignment"],
  ])("%o is %s", (batch, family) => expect(getBatchFamily(batch)).toBe(family));

  it("does not treat mock batches as assignment sets", () => {
    expect(isAssignmentBatch({ batch_code: "MOCK1", batch_type: "practice" })).toBe(false);
    expect(isAssignmentBatch({ batch_code: "SAQT0001" })).toBe(true);
  });
});

describe("fetchAllByIds", () => {
  it("splits long id lists and drops duplicates", async () => {
    const chunks: number[] = [];
    const ids = Array.from({ length: ID_CHUNK_SIZE + 5 }, (_, i) => `id${i}`);
    const rows = await fetchAllByIds([...ids, "id0"], async (chunk) => {
      chunks.push(chunk.length);
      return { data: chunk, error: null };
    });
    expect(chunks).toEqual([ID_CHUNK_SIZE, 5]);
    expect(rows).toHaveLength(ID_CHUNK_SIZE + 5);
  });
});

describe("normalizeTaskOrder", () => {
  it("orders by position and removes blanks and duplicates", () => {
    expect(normalizeTaskOrder([{ task_id: "b", assigned_order: 2 }, { task_id: "a", assigned_order: 1 }, { task_id: " " }, { task_id: "b", assigned_order: 3 }])).toEqual(["a", "b"]);
  });
});
