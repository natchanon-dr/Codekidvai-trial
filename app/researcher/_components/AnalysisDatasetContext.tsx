"use client";

// ---------------------------------------------------------------------------
// AnalysisDatasetContext — shared "which dataset am I looking at" context
// bar for the five Analysis pages (Master Scope §24–26; see also
// docs/RESEARCHER_ANALYSIS_ARCHITECTURE_CONTRACT.md).
//
// Purpose: let a researcher navigating Final Result -> Behavioral ->
// Sequential -> Semantic -> BSSI Analysis immediately see, in the same
// place and the same visual language, what data each view is built on and
// which method the path uses (Master Scope §10 model mapping).
//
// Three honest states (never invent a dataset link that doesn't exist):
//   - "dataset":  one selected canonical mst_datasets row.
//   - "catalog":  the page lists live mst_datasets rows; the researcher
//                 picks one in the table below.
//   - "unlinked": the page reads frozen pipeline artifacts that are NOT yet
//                 linked to a canonical mst_datasets row (M5.32 audit §E-1).
//
// All values come from the caller's real API data or fixed contract text —
// this component never invents or defaults a number. Any field the caller
// doesn't have is omitted (not shown as 0 or "—" pretending to be real).
// ---------------------------------------------------------------------------

export type DatasetContextInfo = {
  code: string;
  name: string;
  batch_type?: string;
  set_family?: string;
  task_type?: string | null;
  learner_count?: number;
  session_count?: number;
  split_method?: string;
  label_source?: string;
  label_validity?: string;
};

export type AnalysisContextSource =
  | { kind: "dataset"; dataset: DatasetContextInfo }
  | { kind: "catalog"; total: number; shown: number }
  | { kind: "unlinked"; artifact: string; note: string };

type Props = {
  source: AnalysisContextSource;
  /** Method / model family of this Analysis path (Master Scope §10), e.g. "Traditional Auto Grading (TAG)". */
  method: string;
  /**
   * Label for `method`. Use "Target Models" for paths whose models are the
   * scope's target but may not be trained/wired yet, so the bar never implies
   * a model is live. Defaults to "Method".
   */
  methodLabel?: string;
  /** Label-validity flag from the API, when the page has one. */
  labelValidity?: string;
};

function Field({ label, value, mono = false }: { label: string; value: string | number; mono?: boolean }) {
  return (
    <div className="flex flex-col">
      <span className="text-[9px] text-[#94A3B8] uppercase tracking-wide">{label}</span>
      <span className={`text-xs font-semibold text-[#0F172A] ${mono ? "font-mono" : ""}`}>{value}</span>
    </div>
  );
}

function SourceFields({ source }: { source: AnalysisContextSource }) {
  switch (source.kind) {
    case "dataset": {
      const d = source.dataset;
      return (
        <>
          <div className="flex flex-col">
            <span className="text-[9px] text-[#94A3B8] uppercase tracking-wide">Dataset</span>
            <span className="text-sm font-mono font-bold text-[#F37021]">{d.code}</span>
          </div>
          <Field label="Name" value={d.name} />
          {d.batch_type && <Field label="Batch" value={d.batch_type} />}
          {d.set_family && <Field label="Activity" value={d.set_family} />}
          {d.task_type && <Field label="Task Type" value={d.task_type} />}
          {d.learner_count !== undefined && <Field label="Learners" value={d.learner_count} />}
          {d.session_count !== undefined && <Field label="Sessions" value={d.session_count} />}
          {d.split_method && <Field label="Split" value={d.split_method} />}
          {d.label_source && <Field label="Label Source" value={d.label_source} />}
          {d.label_validity && <Field label="Label Validity" value={d.label_validity} />}
        </>
      );
    }
    case "catalog":
      return (
        <>
          <div className="flex flex-col">
            <span className="text-[9px] text-[#94A3B8] uppercase tracking-wide">Canonical Dataset</span>
            <span className="text-sm font-mono font-bold text-[#F37021]">mst_datasets</span>
          </div>
          <Field label="Datasets" value={source.shown === source.total ? source.total : `${source.shown} of ${source.total}`} />
          <span className="text-[11px] text-[#64748B] italic">Select a dataset below to run or view this analysis.</span>
        </>
      );
    case "unlinked":
      return (
        <>
          <div className="flex flex-col">
            <span className="text-[9px] text-[#94A3B8] uppercase tracking-wide">Canonical Dataset</span>
            <span className="text-xs font-bold text-amber-700">Not linked</span>
          </div>
          <Field label="Data Source" value={source.artifact} />
        </>
      );
  }
}

export function AnalysisDatasetContext({ source, method, methodLabel = "Method", labelValidity }: Props) {
  return (
    <div
      className="bg-white border border-[#FED7AA] rounded-2xl px-5 py-3 flex flex-wrap items-center gap-x-6 gap-y-2"
      aria-label="Analysis dataset context"
    >
      <SourceFields source={source} />
      <Field label={methodLabel} value={method} />
      {labelValidity && source.kind !== "dataset" && <Field label="Label Validity" value={labelValidity} mono />}
      {source.kind === "unlinked" && (
        <span className="basis-full text-[11px] text-amber-700 italic">{source.note}</span>
      )}
    </div>
  );
}
