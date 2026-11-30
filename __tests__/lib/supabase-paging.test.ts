import { describe, expect, it } from "vitest";
import { fetchAllPages, PAGE_SIZE } from "@/lib/supabase-paging";

function fakeTable(total: number) {
  const rows = Array.from({ length: total }, (_, i) => ({ id: i }));
  const calls: Array<[number, number]> = [];
  const page = async (from: number, to: number) => {
    calls.push([from, to]);
    return { data: rows.slice(from, to + 1), error: null };
  };
  return { page, calls };
}

describe("fetchAllPages", () => {
  it("returns every row past the 1000-row response cap", async () => {
    const t = fakeTable(PAGE_SIZE * 2 + 17);
    const rows = await fetchAllPages(t.page);
    expect(rows).toHaveLength(PAGE_SIZE * 2 + 17);
    expect(rows[rows.length - 1]).toEqual({ id: PAGE_SIZE * 2 + 16 });
    expect(t.calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it("stops after one request when the first page is short", async () => {
    const t = fakeTable(5);
    expect(await fetchAllPages(t.page)).toHaveLength(5);
    expect(t.calls).toHaveLength(1);
  });

  it("asks for one more page when the total is an exact multiple of the page size", async () => {
    const t = fakeTable(PAGE_SIZE);
    expect(await fetchAllPages(t.page)).toHaveLength(PAGE_SIZE);
    expect(t.calls).toHaveLength(2);
  });

  it("throws the query error", async () => {
    await expect(
      fetchAllPages(async () => ({ data: null, error: { message: "boom" } })),
    ).rejects.toThrow("boom");
  });
});
