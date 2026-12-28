"use client";

import { useState } from "react";
import { CRITERIA, parseCriterionScores, type CriterionScores } from "@/lib/criteria";

/** Five 2C3L inputs for one answer. Automatic scores are not shown, so they cannot anchor the teacher. */
export function CriterionScoreEditor({
  initialScores,
  onSave,
}: {
  initialScores: Partial<CriterionScores>;
  onSave: (scores: CriterionScores) => Promise<void>;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(CRITERIA.map(({ key }) => [key, initialScores[key]?.toString() ?? ""])),
  );
  const [saved, setSaved] = useState(CRITERIA.every(({ key }) => initialScores[key] !== undefined));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = parseCriterionScores(values);
  const total = "scores" in parsed ? Object.values(parsed.scores).reduce((sum, value) => sum + value, 0) : null;

  async function save() {
    if ("error" in parsed) {
      setError(parsed.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(parsed.scores);
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to save 2C3L scores.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-3 py-2">
      {CRITERIA.map(({ key, code, label, max }) => (
        <label key={key} className="text-xs font-semibold text-[#64748B]" title={label}>
          <span className="block">{code} <span className="font-normal">/{max}</span></span>
          <input
            type="number"
            min={0}
            max={max}
            step={0.25}
            aria-label={`${code} ${label}, out of ${max}`}
            value={values[key]}
            onChange={(event) => {
              setValues((current) => ({ ...current, [key]: event.target.value }));
              setSaved(false);
              setError(null);
            }}
            className="mt-1 h-8 w-16 rounded-lg border border-[#FED7AA] bg-white px-2 text-center text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#F37021]"
          />
        </label>
      ))}
      <p className="pb-1.5 text-sm font-semibold text-[#0F172A]">
        2C3L: {total === null ? "-" : `${Math.round(total * 1000) / 100}%`}
      </p>
      <button
        type="button"
        onClick={save}
        disabled={saving || saved}
        className="h-8 rounded-lg bg-[#F37021] px-3 text-xs font-semibold text-white hover:bg-[#C2410C] disabled:opacity-50"
      >
        {saving ? "Saving..." : saved ? "Saved" : "Save 2C3L"}
      </button>
      {error && <p role="alert" className="w-full text-xs font-semibold text-red-600">{error}</p>}
    </div>
  );
}
