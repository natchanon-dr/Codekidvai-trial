"use client";
import Link from "next/link";
import { RESEARCH_EXCLUDED_ACCOUNTS } from "@/lib/research-exclusions";

interface Props {
  current: string;
  /** Set on pages with live counts, so the numbers can be explained. */
  showExclusions?: boolean;
}

export function ResearcherBreadcrumb({ current, showExclusions = false }: Props) {
  const excluded = RESEARCH_EXCLUDED_ACCOUNTS.length;
  return (
    <div className="space-y-1">
    <nav className="flex items-center gap-2 text-xs text-[#64748B]">
      <Link href="/researcher/dashboard" className="hover:text-[#F37021] transition-colors">
        Researcher Dashboard
      </Link>
      <svg className="w-3.5 h-3.5 text-[#CBD5E1]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
      </svg>
      <span className="font-semibold text-[#0F172A]">{current}</span>
    </nav>
    {showExclusions && excluded > 0 && (
      <p className="text-xs text-[#64748B]" title={RESEARCH_EXCLUDED_ACCOUNTS.map((a) => a.participant_code).join(", ")}>
        {excluded} test account{excluded === 1 ? "" : "s"} excluded from live data. Saved pipeline results are not recalculated.
      </p>
    )}
    </div>
  );
}
