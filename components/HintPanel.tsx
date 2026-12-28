"use client";
import { useRef, useState } from "react";

type HintPanelProps = {
  hints: string[];
  /** Called once per hint, with its 1-based number and the hint total. */
  onReveal: (hintNumber: number, hintTotal: number) => void;
};

// Hints are shown one at a time, only when the student asks for the next one,
// so each reveal is a real help-seeking action that can be logged.
export default function HintPanel({ hints, onReveal }: HintPanelProps) {
  const [revealed, setRevealed] = useState(0);
  // Mirrors `revealed` synchronously so a fast double-click cannot reveal
  // (and log) the same hint twice before React re-renders.
  const revealedRef = useRef(0);
  const hasMore = revealed < hints.length;

  function revealNext() {
    if (revealedRef.current >= hints.length) return;
    const next = revealedRef.current + 1;
    revealedRef.current = next;
    setRevealed(next);
    onReveal(next, hints.length);
  }

  return (
    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 shadow-sm">
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs font-bold text-amber-700 uppercase tracking-wide">Hints</p>
        <span className="text-[11px] text-amber-700">{revealed}/{hints.length}</span>
      </div>
      {revealed > 0 && (
        <ul className="space-y-2 mb-3">
          {hints.slice(0, revealed).map((hint, i) => (
            <li key={i} className="flex items-start gap-2 text-sm text-amber-800 leading-relaxed">
              <span className="mt-0.5 flex-shrink-0 w-4 h-4 rounded-full bg-amber-200 text-amber-700 text-[10px] font-bold flex items-center justify-center">
                {i + 1}
              </span>
              {hint}
            </li>
          ))}
        </ul>
      )}
      {hasMore ? (
        <button
          type="button"
          onClick={revealNext}
          className="px-3 py-1.5 text-xs font-semibold border border-amber-300 text-amber-700 rounded-lg hover:bg-amber-100 transition-colors"
        >
          {revealed === 0 ? "ดูคำใบ้" : "ดูคำใบ้ถัดไป"} ({revealed + 1}/{hints.length})
        </button>
      ) : (
        <p className="text-[11px] text-amber-600">แสดงคำใบ้ครบแล้ว</p>
      )}
    </div>
  );
}
