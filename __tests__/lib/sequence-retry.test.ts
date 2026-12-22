import { describe, expect, it, vi } from "vitest";
import { insertWithSequenceRetry, retryDelayCapMs, tryAtomicInsert, UNIQUE_VIOLATION } from "@/lib/sequence-retry";

const dup = { error: { code: UNIQUE_VIOLATION, message: "duplicate key" } };
const ok = { error: null };
const noSleep = () => Promise.resolve();

describe("retryDelayCapMs", () => {
  it("doubles from 15 ms and is capped at 400 ms", () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(retryDelayCapMs)).toEqual([15, 30, 60, 120, 240, 400, 400]);
  });
});

describe("insertWithSequenceRetry", () => {
  it("returns after the first successful insert", async () => {
    const tryInsert = vi.fn().mockResolvedValue(ok);
    await insertWithSequenceRetry(tryInsert, { sleep: noSleep });
    expect(tryInsert).toHaveBeenCalledTimes(1);
  });

  it("retries unique violations, re-reading the number each time, until it succeeds", async () => {
    const tryInsert = vi.fn().mockResolvedValueOnce(dup).mockResolvedValueOnce(dup).mockResolvedValue(ok);
    await insertWithSequenceRetry(tryInsert, { sleep: noSleep });
    expect(tryInsert).toHaveBeenCalledTimes(3);
  });

  it("waits a jittered delay within the cap between retries", async () => {
    const tryInsert = vi.fn().mockResolvedValueOnce(dup).mockResolvedValueOnce(dup).mockResolvedValue(ok);
    const sleep = vi.fn().mockResolvedValue(undefined);
    await insertWithSequenceRetry(tryInsert, { sleep, random: () => 0.5 });
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([7, 15]); // floor(0.5 * 15), floor(0.5 * 30)
  });

  it("throws immediately on a non-unique error", async () => {
    const tryInsert = vi.fn().mockResolvedValue({ error: { code: "42501", message: "permission denied" } });
    await expect(insertWithSequenceRetry(tryInsert, { sleep: noSleep })).rejects.toThrow("permission denied");
    expect(tryInsert).toHaveBeenCalledTimes(1);
  });

  it("gives up after maxRetries unique violations", async () => {
    const tryInsert = vi.fn().mockResolvedValue(dup);
    await expect(insertWithSequenceRetry(tryInsert, { sleep: noSleep, maxRetries: 4 })).rejects.toThrow("duplicate key");
    expect(tryInsert).toHaveBeenCalledTimes(4);
  });
});

describe("tryAtomicInsert", () => {
  it("returns true when the RPC succeeds", async () => {
    await expect(tryAtomicInsert(async () => ({ error: null }))).resolves.toBe(true);
  });

  it.each(["PGRST202", "42883"])("returns false (use fallback) when the RPC is missing: %s", async (code) => {
    await expect(tryAtomicInsert(async () => ({ error: { code, message: "not found" } }))).resolves.toBe(false);
  });

  it("throws on any other RPC error (e.g. not the session owner)", async () => {
    await expect(
      tryAtomicInsert(async () => ({ error: { code: "42501", message: "Session not found or not owned by current user" } })),
    ).rejects.toThrow("not owned");
  });
});
