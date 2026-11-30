"use client";

// ---------------------------------------------------------------------------
// DatasetFilterBar — the shared Search / Batch / Activity / Task filter row
// used by the dataset-catalog Analysis pages (Final Result, Behavioral,
// Sequential). Pages that need extra filters (e.g. Sequential's Run Status /
// Usage) pass them as children; trailing actions (e.g. Compare) go in
// `trailing`. Markup is unchanged from the per-page copies it replaces.
// ---------------------------------------------------------------------------

import type { ReactNode } from "react";
import { TaskTypeIcon } from "@/lib/task-type-utils";
import {
  DATASET_TASK_LABEL,
  DATASET_TASK_TYPES_IN_SCOPE,
  EMPTY_DATASET_FILTERS,
  hasActiveDatasetFilters,
  type DatasetFilters,
} from "@/lib/analysis/dataset-filters";
import { DumbbellIcon, PaperAirplaneIcon, StarIcon } from "./DatasetIcons";

const ACTIVE = "bg-[#F37021] text-white";
const IDLE = "text-[#64748B] hover:bg-[#FFF7ED]";

/** One labelled segmented-button group. Exported for page-specific extra filters. */
export function FilterGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs text-[#64748B] font-medium">{label}</label>
      <div className="flex rounded-xl border border-[#FED7AA] overflow-hidden bg-white">{children}</div>
    </div>
  );
}

function AllButton({ title, active, onClick }: { title: string; active: boolean; onClick: () => void }) {
  return (
    <button type="button" title={title} onClick={onClick}
      className={`px-3 py-2.5 text-xs font-semibold border-r border-[#FED7AA] transition-colors ${active ? ACTIVE : IDLE}`}>
      All
    </button>
  );
}

function IconButton({ title, active, last, onClick, children }: {
  title: string; active: boolean; last?: boolean; onClick: () => void; children: ReactNode;
}) {
  return (
    <button type="button" title={title} onClick={onClick}
      className={`flex items-center justify-center px-3 py-2.5 ${last ? "" : "border-r border-[#FED7AA]"} transition-colors ${active ? ACTIVE : IDLE}`}>
      {children}
    </button>
  );
}

const ACTIVITY_ICONS: Record<"assignment" | "lab" | "exam", ReactNode> = {
  assignment: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
      <path d="M9 5h6"/><path d="M9 12h6"/><path d="M9 17h4"/>
      <path d="M5 7.5 6.5 9 9 6"/><path d="M5 14.5 6.5 16 9 13"/>
      <rect x="4" y="3" width="16" height="18" rx="2"/>
    </svg>
  ),
  lab: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
      <path d="M10 2v6l-5 9a3 3 0 0 0 2.6 4.5h8.8A3 3 0 0 0 19 17L14 8V2"/>
      <path d="M8 2h8"/><path d="M7 15h10"/>
    </svg>
  ),
  exam: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/>
      <path d="M14 2v6h6"/><path d="M9 14h6"/><path d="M9 18h4"/>
    </svg>
  ),
};

// Batch options are kept exactly as before (main / trial / pilot); the
// batch_type vocabulary is an open decision (M5.32 audit §E-4).
const BATCH_OPTIONS = [
  { value: "main", title: "Main", icon: <StarIcon className="w-4 h-4" /> },
  { value: "trial", title: "Trial", icon: <DumbbellIcon className="w-4 h-4" /> },
  { value: "pilot", title: "Pilot", icon: <PaperAirplaneIcon className="w-4 h-4" /> },
] as const;

const ACTIVITY_OPTIONS = [
  { value: "assignment", title: "Assignment" },
  { value: "lab", title: "Lab" },
  { value: "exam", title: "Exam" },
] as const;

type Props = {
  filters: DatasetFilters;
  /** Called with the full next filter state; pages reset pagination here. */
  onChange: (next: DatasetFilters) => void;
  /** True when a page-specific extra filter (children) is active, so "Clear All" shows. */
  extraActive?: boolean;
  /** Clears page-specific extra filters; called by "Clear All" alongside the shared reset. */
  onClearExtra?: () => void;
  /** Page-specific extra filter groups, rendered after Task. */
  children?: ReactNode;
  /** Right-aligned actions (e.g. Compare). */
  trailing?: ReactNode;
};

export function DatasetFilterBar({ filters, onChange, extraActive = false, onClearExtra, children, trailing }: Props) {
  const set = (patch: Partial<DatasetFilters>) => onChange({ ...filters, ...patch });
  const toggle = (key: "batchType" | "setFamily" | "taskType", value: string) =>
    set({ [key]: filters[key] === value ? "" : value });

  return (
    <section className="bg-white border border-[#FED7AA] rounded-2xl p-5 flex flex-wrap items-end gap-4">
      {/* Search */}
      <div className="flex flex-col gap-1">
        <label className="text-xs text-[#64748B] font-medium">Search</label>
        <div className="relative">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z" />
          </svg>
          <input
            type="search"
            value={filters.search}
            onChange={(e) => set({ search: e.target.value })}
            placeholder="Code or name…"
            aria-label="Search datasets by code or name"
            className="pl-9 pr-3 py-2.5 border border-[#FED7AA] rounded-xl bg-[#FFF7ED] text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#F37021] w-44"
          />
        </div>
      </div>

      <FilterGroup label="Batch">
        <AllButton title="All batches" active={filters.batchType === ""} onClick={() => set({ batchType: "" })} />
        {BATCH_OPTIONS.map((o, i) => (
          <IconButton key={o.value} title={o.title} active={filters.batchType === o.value}
            last={i === BATCH_OPTIONS.length - 1} onClick={() => toggle("batchType", o.value)}>
            {o.icon}
          </IconButton>
        ))}
      </FilterGroup>

      <FilterGroup label="Activity">
        <AllButton title="All activities" active={filters.setFamily === ""} onClick={() => set({ setFamily: "" })} />
        {ACTIVITY_OPTIONS.map((o, i) => (
          <IconButton key={o.value} title={o.title} active={filters.setFamily === o.value}
            last={i === ACTIVITY_OPTIONS.length - 1} onClick={() => toggle("setFamily", o.value)}>
            {ACTIVITY_ICONS[o.value]}
          </IconButton>
        ))}
      </FilterGroup>

      <FilterGroup label="Task">
        <AllButton title="All task types" active={filters.taskType === ""} onClick={() => set({ taskType: "" })} />
        {DATASET_TASK_TYPES_IN_SCOPE.map((v, i) => (
          <IconButton key={v} title={DATASET_TASK_LABEL[v]} active={filters.taskType === v}
            last={i === DATASET_TASK_TYPES_IN_SCOPE.length - 1} onClick={() => toggle("taskType", v)}>
            <TaskTypeIcon type={v} />
          </IconButton>
        ))}
      </FilterGroup>

      {children}

      {(hasActiveDatasetFilters(filters) || extraActive) && (
        <button type="button" onClick={() => { onClearExtra?.(); onChange(EMPTY_DATASET_FILTERS); }}
          className="self-end pb-[11px] text-xs font-semibold text-[#F37021] hover:underline">
          Clear All
        </button>
      )}

      {trailing && (
        <>
          <div className="flex-1" />
          {trailing}
        </>
      )}
    </section>
  );
}
