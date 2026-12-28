// The five 2C3L criteria. Maxima follow the approved weights 30/20/20/15/15 on
// a 10-point scale; migration 031 enforces the same values. Client-safe.

export const CRITERIA = [
  { key: "c1_correctness_result", code: "C1", label: "Correctness", max: 3 },
  { key: "c2_semantic_consistency", code: "C2", label: "Consistency of Semantics", max: 2 },
  { key: "l1_logical_reasoning", code: "L1", label: "Logical Reasoning", max: 2 },
  { key: "l2_learning_process", code: "L2", label: "Learning Process", max: 1.5 },
  { key: "l3_difficulty_complexity", code: "L3", label: "Level of Difficulty", max: 1.5 },
] as const;

export type CriterionKey = (typeof CRITERIA)[number]["key"];
export type CriterionScores = Record<CriterionKey, number>;

/** Returns all five scores, or an error message. Partial scoring is refused. */
export function parseCriterionScores(input: unknown): { scores: CriterionScores } | { error: string } {
  const source = (input ?? {}) as Record<string, unknown>;
  const scores = {} as CriterionScores;
  for (const { key, code, max } of CRITERIA) {
    const raw = source[key];
    const value = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
    if (typeof value !== "number" || !Number.isFinite(value)) return { error: `${code} needs a score.` };
    if (value < 0 || value > max) return { error: `${code} must be between 0 and ${max}.` };
    if (Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) return { error: `${code} can have at most two decimals.` };
    scores[key] = value;
  }
  return { scores };
}
