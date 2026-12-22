// ---------------------------------------------------------------------------
// Hint-open events — help-seeking evidence for Behavioral Analysis.
//
// Hints are revealed one at a time, on the student's request, and each reveal
// is logged as a trn_event_logs row with event_type = 'hint_open'. That is the
// event the dataset views already count as total_hints (migrations 004, 017),
// which stayed at 0 while the task page showed every hint up front.
//
// This module only defines the event shape. It does not define a help-seeking
// or hint-dependency feature: those formulas need a methodology decision
// (see lib/analysis/behavioral.ts, "Deferred").
// ---------------------------------------------------------------------------

export const HINT_OPEN_EVENT_TYPE = "hint_open";

export type HintOpenEvent = {
  event_type: typeof HINT_OPEN_EVENT_TYPE;
  /** 1-based hint number, e.g. "hint_2". */
  event_value: string;
  metadata_json: { hint_number: number; hint_total: number };
};

/**
 * Builds the event for revealing hint `hintNumber` (1-based) of `hintTotal`.
 * Throws on an out-of-range number so a UI bug cannot write a bad row.
 */
export function buildHintOpenEvent(hintNumber: number, hintTotal: number): HintOpenEvent {
  if (!Number.isInteger(hintTotal) || hintTotal < 1) {
    throw new RangeError(`hintTotal must be a positive integer, got ${hintTotal}`);
  }
  if (!Number.isInteger(hintNumber) || hintNumber < 1 || hintNumber > hintTotal) {
    throw new RangeError(`hintNumber must be between 1 and ${hintTotal}, got ${hintNumber}`);
  }
  return {
    event_type: HINT_OPEN_EVENT_TYPE,
    event_value: `hint_${hintNumber}`,
    metadata_json: { hint_number: hintNumber, hint_total: hintTotal },
  };
}
