"use client";

// ---------------------------------------------------------------------------
// Final Result Analysis — one of the five parallel Analysis paths (see
// docs/RESEARCHER_ANALYSIS_ARCHITECTURE_CONTRACT.md). Input: Final Result /
// Final Submission only. Method: Traditional Auto Grading (TAG). There is no
// separate "TAG Analysis" nav item — TAG lives inside this page.
//
// TERMINOLOGY: "TAG" here = Traditional Auto Grading, the NEW thesis-facing
// meaning. This is DISTINCT from the legacy/internal "TAG" = Temporal
// Assessment Graph used in Sequential Analysis / Model Results' seed
// stability section. See docs/TAG_TERMINOLOGY.md for the full inventory.
//
// M5.31-R1b: per explicit user instruction, this now follows the SAME
// "1 Dataset -> N independent Analysis runs" pattern as Sequential
// Analysis — dataset row -> expand -> Runs list -> View Result per run.
// Unlike Sequential, a run here has no model to train: pressing "Run"
// computes a snapshot synchronously (real trn_submissions.is_passed /
// final_score outcome) and the run lands on "completed" immediately —
// there is no pending/running progress window in practice, but the same
// status vocabulary is kept for consistency with the other Analysis
// pages. Requires migration 028 (adds 'final_result' to the run_type /
// analysis_type CHECK constraints).
// ---------------------------------------------------------------------------

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase-client";
import { ResearcherBreadcrumb } from "@/app/researcher/_components/ResearcherBreadcrumb";
import { AnalysisDatasetContext } from "@/app/researcher/_components/AnalysisDatasetContext";
import { DatasetFilterBar } from "@/app/researcher/_components/DatasetFilterBar";
import { DumbbellIcon, PaperAirplaneIcon, StarIcon } from "@/app/researcher/_components/DatasetIcons";
import { DATASET_TASK_LABEL, EMPTY_DATASET_FILTERS, matchesDatasetFilters, type DatasetFilters } from "@/lib/analysis/dataset-filters";
import { FinalResultDetailModal } from "@/app/researcher/_components/FinalResultDetailModal";
import { StatusBadge } from "@/app/researcher/_components/AnalysisPrimitives";
import { TaskTypeIcon } from "@/lib/task-type-utils";

const PAGE_SIZE = 10;

type FinalResultRunRecord = {
  id: string;
  dataset_id: string;
  status: string;
  created_at: string;
  completed_at: string | null;
  error_summary: string | null;
};

type TagDatasetRecord = {
  id: string;
  code: string;
  name: string;
  batch_type: string;
  set_family: string;
  task_type: string | null;
  class_name: string | null;
  active: boolean;
  created_at: string;
  session_count: number;
  learner_count: number;
  usage_status: "used" | "not_used";
  runs: FinalResultRunRecord[];
};

type ListResponse = {
  data_warning: string;
  note: string;
  datasets: TagDatasetRecord[];
  filter_options: { batch_types: string[]; set_families: string[]; task_types: string[] };
};

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------

export default function FinalResultAnalysisPage() {
  const router = useRouter();
  const profileRef = useRef<HTMLDivElement>(null);

  const [profileOpen, setProfileOpen] = useState(false);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [participantCode, setParticipantCode] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);

  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [filters, setFilters] = useState<DatasetFilters>(EMPTY_DATASET_FILTERS);

  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [resultTarget, setResultTarget] = useState<{ runId: string; datasetCode: string } | null>(null);
  const [runningDatasetId, setRunningDatasetId] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  useEffect(() => {
    async function init() {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.push("/auth/login"); return; }

      const { data: { user } } = await supabase.auth.getUser();
      const { data: prof } = await supabase
        .from("mst_profiles")
        .select("display_name, participant_code, role")
        .eq("auth_user_id", session.user.id)
        .single();

      if (prof && prof.role !== "researcher" && prof.role !== "admin") {
        router.push("/student/dashboard");
        return;
      }

      setDisplayName(prof?.display_name ?? null);
      setEmail(user?.email ?? null);
      setParticipantCode(prof?.participant_code ?? null);
      setToken(session.access_token);
    }
    void init();
  }, [router]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push("/auth/login");
  }

  const loadData = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { router.push("/auth/login"); return; }

    setLoading(true);
    setError(null);

    const res = await fetch("/api/researcher/final-result-analysis", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });

    if (!res.ok) {
      const j = await res.json().catch(() => ({ error: "Request failed" }));
      setError((j as { error?: string }).error ?? "Failed to load data.");
      setLoading(false);
      return;
    }

    setData(await res.json() as ListResponse);
    setLoading(false);
  }, [router]);

  useEffect(() => { queueMicrotask(() => { void loadData(); }); }, [loadData]);

  async function runAnalysis(datasetId: string) {
    if (!token || runningDatasetId) return;
    setRunningDatasetId(datasetId);
    setRunError(null);
    try {
      const res = await fetch("/api/researcher/final-result-analysis", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ dataset_id: datasetId }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({ error: "Request failed" }));
        setRunError((j as { error?: string }).error ?? "Failed to run analysis.");
        return;
      }
      setExpandedIds((prev) => new Set(prev).add(datasetId));
      void loadData();
    } finally {
      setRunningDatasetId(null);
    }
  }

  const filteredDatasets = (data?.datasets ?? []).filter((ds) => {
    if (!matchesDatasetFilters(ds, filters)) return false;
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filteredDatasets.length / PAGE_SIZE));
  const pagedDatasets = filteredDatasets.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  if (loading && !data) {
    return <div className="min-h-screen bg-[#FFF7ED] flex items-center justify-center text-sm text-[#64748B]">Loading...</div>;
  }

  if (error && !data) {
    return (
      <div className="min-h-screen bg-[#FFF7ED] flex items-center justify-center">
        <div className="rounded-xl border border-red-200 bg-red-50 px-6 py-4 text-sm text-red-700 max-w-md">
          <p className="font-semibold mb-1">Error loading data</p>
          <p>{error}</p>
          <button onClick={() => void loadData()} className="mt-3 text-xs text-red-600 underline">Retry</button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FFF7ED]">
      {/* Header */}
      <header className="bg-white border-b border-[#FED7AA] px-6 py-3 flex items-center justify-between">
        <div>
          <p className="font-bold text-[#0F172A] text-sm">CodeKidVai Researcher</p>
          <p className="text-xs text-[#64748B]">Research data access portal</p>
        </div>
        <div className="relative" ref={profileRef}>
          <button
            onClick={() => setProfileOpen((v) => !v)}
            className="w-8 h-8 rounded-full bg-[#FED7AA] flex items-center justify-center hover:bg-[#F37021] hover:text-white transition-colors text-[#F37021] border border-[#FED7AA]"
            title="Profile"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
            </svg>
          </button>
          {profileOpen && (
            <div className="absolute right-0 top-10 w-64 bg-white border border-[#FED7AA] rounded-2xl shadow-lg z-50 p-4 space-y-3">
              <div>
                <p className="text-xs text-[#94A3B8] uppercase tracking-wide mb-0.5">Name</p>
                <p className="text-sm font-semibold text-[#0F172A]">{displayName ?? "—"}</p>
              </div>
              <div>
                <p className="text-xs text-[#94A3B8] uppercase tracking-wide mb-0.5">Email</p>
                <p className="text-sm text-[#0F172A] break-all">{email ?? "—"}</p>
              </div>
              <hr className="border-[#FED7AA]" />
              <div>
                <p className="text-xs text-[#94A3B8] uppercase tracking-wide mb-0.5">Participant Code</p>
                <p className="text-sm font-mono font-semibold text-[#64748B]">{participantCode ?? "—"}</p>
              </div>
              <hr className="border-[#FED7AA]" />
              <button
                onClick={handleLogout}
                className="w-full py-1.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-600 hover:bg-red-100 transition-colors"
              >
                Sign Out
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-8 space-y-6">
        <ResearcherBreadcrumb current="Final Result Analysis" showExclusions />

        {/* Title */}
        <div>
          <h1 className="text-xl font-bold text-[#0F172A]">Final Result Analysis</h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            Dataset &#8594; Run &#8594; Final Result records (Traditional Auto Grading)
          </p>
          <p className="text-[11px] text-amber-700 mt-1 italic">
            &quot;TAG&quot; here means Traditional Auto Grading, not the Temporal Assessment Graph used in Sequential Analysis / Model Results.
          </p>
        </div>

        {data && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 space-y-1">
            <p>{data.data_warning}</p>
            <p>{data.note}</p>
          </div>
        )}

        {runError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">{runError}</div>
        )}

        <AnalysisDatasetContext
          source={{ kind: "catalog", total: data?.datasets.length ?? 0, shown: filteredDatasets.length }}
          method="Traditional Auto Grading (TAG)"
        />

        {/* ── Filters ── */}
        <DatasetFilterBar filters={filters} onChange={(next) => { setFilters(next); setPage(1); }} />

        {/* ── Dataset Table ── */}
        <section className="bg-white rounded-2xl border border-[#FED7AA] overflow-hidden">
          {loading ? (
            <p className="text-sm text-[#94A3B8] py-6 text-center">Loading…</p>
          ) : error ? (
            <div className="m-4 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700">{error}</div>
          ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px]">
              <thead>
                <tr className="bg-[#FFF7ED] border-b-2 border-[#FED7AA]">
                  {[
                    { label: "Code",      align: "left"   },
                    { label: "Name",      align: "left"   },
                    { label: "Batch",     align: "center" },
                    { label: "Activity",  align: "center" },
                    { label: "Task Type", align: "center" },
                    { label: "Sessions",  align: "center" },
                    { label: "Learners",  align: "center" },
                    { label: "Usage",     align: "center" },
                    { label: "Runs",      align: "center" },
                    { label: "",          align: "center" },
                  ].map(({ label, align }, i) => (
                    <th key={i} className={`px-3 py-2.5 text-[10px] font-bold text-[#F37021] uppercase tracking-widest whitespace-nowrap ${align === "center" ? "text-center" : "text-left"}`}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pagedDatasets.length === 0 && (
                  <tr>
                    <td colSpan={10} className="text-center py-10 text-[#94A3B8] text-sm">No datasets found.</td>
                  </tr>
                )}
                {pagedDatasets.map((ds) => {
                  const isExpanded = expandedIds.has(ds.id);
                  return (
                    <Fragment key={ds.id}>
                      <tr
                        className="border-b border-[#F1F5F9] hover:bg-[#FFFBF7] transition-colors cursor-pointer"
                        onClick={() => toggleExpanded(ds.id)}
                      >
                        <td className="px-4 py-3.5 whitespace-nowrap align-middle">
                          <span className="font-mono text-[11px] font-bold text-[#F37021] bg-[#FFF7ED] border border-[#FED7AA] px-2 py-1 rounded-lg tracking-widest">
                            {ds.code}
                          </span>
                        </td>
                        <td className="px-3 py-3.5 align-middle min-w-[140px]">
                          <span className="text-xs text-[#0F172A] font-medium leading-snug">{ds.name}</span>
                        </td>
                        <td className="px-2 py-3.5 text-center align-middle">
                          {ds.batch_type === "main"  && <span title="Main"  className="inline-flex items-center justify-center text-[#F37021]"><StarIcon className="w-4 h-4" /></span>}
                          {ds.batch_type === "trial" && <span title="Trial" className="inline-flex items-center justify-center text-[#F37021]"><DumbbellIcon className="w-4 h-4" /></span>}
                          {ds.batch_type === "pilot" && <span title="Pilot" className="inline-flex items-center justify-center text-[#F37021]"><PaperAirplaneIcon className="w-4 h-4" /></span>}
                          {!["main","trial","pilot"].includes(ds.batch_type) && <span className="text-[10px] text-[#94A3B8]">{ds.batch_type || "—"}</span>}
                        </td>
                        <td className="px-2 py-3.5 text-center align-middle">
                          <span title={ds.set_family} className="inline-flex items-center justify-center text-[#64748B]">
                            {ds.set_family === "assignment" && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4"><rect x="9" y="2" width="6" height="4" rx="1"/><path d="M4 6h16v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M9 14h6"/><path d="M9 18h4"/></svg>}
                            {ds.set_family === "lab"        && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4"><path d="M9 3h6v7l4 8H5L9 10z"/><line x1="6" y1="14" x2="18" y2="14"/></svg>}
                            {ds.set_family === "exam"       && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>}
                            {!["assignment","lab","exam"].includes(ds.set_family) && <span className="text-[10px] text-[#94A3B8]">{ds.set_family || "—"}</span>}
                          </span>
                        </td>
                        <td className="px-2 py-3.5 text-center align-middle">
                          {ds.task_type ? (
                            <span title={DATASET_TASK_LABEL[ds.task_type] ?? ds.task_type} className="inline-flex items-center justify-center text-[#64748B]">
                              <TaskTypeIcon type={ds.task_type} />
                            </span>
                          ) : (
                            <span title="All (Exam)" className="text-[10px] font-mono font-bold text-[#94A3B8]">EX</span>
                          )}
                        </td>
                        <td className="px-2 py-3.5 text-center align-middle">
                          <span className="font-mono text-xs text-[#475569]">{ds.session_count}</span>
                        </td>
                        <td className="px-2 py-3.5 text-center align-middle">
                          <span className="font-mono text-xs text-[#475569]">{ds.learner_count}</span>
                        </td>
                        <td className="px-2 py-3.5 text-center align-middle">
                          {ds.usage_status === "used" ? (
                            <span title="Used" className="inline-flex items-center justify-center text-amber-500">
                              <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4" aria-hidden="true"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>
                            </span>
                          ) : (
                            <span title="Not used" className="inline-flex items-center justify-center text-[#CBD5E1]">
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-4 h-4" aria-hidden="true"><circle cx="12" cy="12" r="9" /></svg>
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-3.5 text-center align-middle">
                          <span className="inline-flex items-center justify-center min-w-[2rem] font-mono text-xs font-semibold text-[#0F172A] bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-2 py-0.5">
                            {ds.runs.length}
                          </span>
                        </td>
                        <td className="px-3 py-3.5 text-center align-middle">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              onClick={(e) => { e.stopPropagation(); void runAnalysis(ds.id); }}
                              disabled={runningDatasetId === ds.id}
                              title="Run Final Result Analysis"
                              className="p-1 rounded hover:bg-[#FED7AA] text-[#F37021] disabled:opacity-40 transition-colors"
                              aria-label="Run Final Result Analysis"
                            >
                              {runningDatasetId === ds.id ? (
                                <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}><path d="M12 2a10 10 0 0 1 10 10" strokeLinecap="round"/></svg>
                              ) : (
                                <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4" aria-hidden="true"><path d="M5 3l14 9-14 9V3z" /></svg>
                              )}
                            </button>
                            <svg
                              viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
                              strokeLinecap="round" strokeLinejoin="round"
                              className={`w-4 h-4 text-[#94A3B8] transition-transform ${isExpanded ? "rotate-180" : ""}`}
                              aria-hidden="true"
                            >
                              <polyline points="6 9 12 15 18 9" />
                            </svg>
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        ds.runs.length === 0 ? (
                          <tr className="border-b border-[#F1F5F9] bg-[#F8FAFC]">
                            <td colSpan={10} className="pl-10 py-3 text-[#94A3B8] text-xs italic">
                              No runs yet — press ▶ Run to compute a Final Result snapshot for this dataset.
                            </td>
                          </tr>
                        ) : (
                          ds.runs.map((run, idx) => {
                            const runNumber = String(ds.runs.length - idx).padStart(3, "0");
                            return (
                              <tr key={run.id} className="border-b border-[#F1F5F9] bg-[#FAFAFA]">
                                <td className="pl-8 pr-2 py-2.5 align-middle" colSpan={2}>
                                  <span className="font-mono text-xs font-semibold text-[#F37021]">#{runNumber}</span>
                                </td>
                                <td className="px-3 py-2.5 align-middle text-xs text-[#64748B]" colSpan={3}>
                                  {new Date(run.created_at).toLocaleString()}
                                </td>
                                <td className="px-3 py-2.5 align-middle" colSpan={2}>
                                  <StatusBadge status={run.status} />
                                </td>
                                <td className="px-2 py-2.5 align-middle text-[10px] text-red-600" colSpan={2}>
                                  {run.error_summary ?? ""}
                                </td>
                                <td className="px-3 py-2.5 text-center align-middle">
                                  <button
                                    onClick={(e) => { e.stopPropagation(); setResultTarget({ runId: run.id, datasetCode: ds.code }); }}
                                    disabled={run.status !== "completed"}
                                    title={run.status === "completed" ? "View Result" : "No result available"}
                                    className="p-1 rounded hover:bg-[#FED7AA] text-[#F37021] disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                                    aria-label="View Result"
                                  >
                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M2 12s3.636-7 10-7 10 7 10 7-3.636 7-10 7-10-7-10-7z" />
                                      <circle cx="12" cy="12" r="3" />
                                    </svg>
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-[#FED7AA] bg-[#FFF7ED]">
              <span className="text-xs text-[#64748B]">
                Page {page} of {totalPages} ({filteredDatasets.length} datasets)
              </span>
              <div className="flex gap-2">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="px-3 py-1 rounded-lg text-xs border border-[#FED7AA] bg-white text-[#F37021] hover:bg-[#FFF7ED] disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Previous
                </button>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                  className="px-3 py-1 rounded-lg text-xs border border-[#FED7AA] bg-white text-[#F37021] hover:bg-[#FFF7ED] disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
      </main>

      {resultTarget && token && (
        <FinalResultDetailModal
          runId={resultTarget.runId}
          datasetCode={resultTarget.datasetCode}
          token={token}
          onClose={() => setResultTarget(null)}
        />
      )}
    </div>
  );
}
