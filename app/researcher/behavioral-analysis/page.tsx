"use client";

// ---------------------------------------------------------------------------
// Behavioral Analysis — one of the five parallel Analysis paths (see
// docs/RESEARCHER_ANALYSIS_ARCHITECTURE_CONTRACT.md, M5.31-R4). Input:
// Behavioral Features. Predictive Models: LR / RF (not wired here yet — no
// model has been trained against these features; this page shows the
// real, live-computed feature values only).
//
// M5.31-R4 fix: this page was previously 100% static (hardcoded taxonomy,
// no API call) and mixed Sequential/legacy-TAG content ("Sequence-Tensor
// Features (EXP-A/EXP-B)", tag_node_count/tag_edge_count/tag_entropy) into
// the Behavioral taxonomy — those belong to Sequential Analysis, not here
// (see docs/TAG_TERMINOLOGY.md). This page now calls its own dedicated
// route (/api/researcher/behavioral-analysis), which reuses the exact same
// computeBehavioralResult() formula the pipeline worker uses, and shows
// ONLY the 8 implemented Behavioral features (Dummy/LR/RF domain) — the 6
// deferred features are listed honestly, not fabricated.
// ---------------------------------------------------------------------------

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase-client";
import { ResearcherBreadcrumb } from "@/app/researcher/_components/ResearcherBreadcrumb";
import { AnalysisDatasetContext } from "@/app/researcher/_components/AnalysisDatasetContext";
import { DatasetFilterBar } from "@/app/researcher/_components/DatasetFilterBar";
import { DumbbellIcon, PaperAirplaneIcon, StarIcon } from "@/app/researcher/_components/DatasetIcons";
import { DATASET_TASK_LABEL, EMPTY_DATASET_FILTERS, matchesDatasetFilters, type DatasetFilters } from "@/lib/analysis/dataset-filters";
import { TaskTypeIcon } from "@/lib/task-type-utils";

const PAGE_SIZE = 10;

type BehavioralResult = {
  implemented_feature_count: number;
  deferred_feature_count: number;
  deferred_features: string[];
  learner_count: number;
  aggregate: {
    avg_total_sessions: number;
    avg_attempt_success_rate: number;
    avg_error_rate: number;
    avg_submission_rate: number;
    avg_session_duration_seconds: number;
  };
};

type BehavioralDatasetRecord = {
  id: string;
  code: string;
  name: string;
  batch_type: string;
  set_family: string;
  task_type: string | null;
  active: boolean;
  created_at: string;
  behavioral: BehavioralResult | { error: string } | null;
};

type ListResponse = {
  note: string;
  data_warning: string;
  datasets: BehavioralDatasetRecord[];
  filter_options: { batch_types: string[]; set_families: string[]; task_types: string[] };
};

function isResult(b: BehavioralDatasetRecord["behavioral"]): b is BehavioralResult {
  return !!b && "aggregate" in b;
}

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------

export default function BehavioralAnalysisPage() {
  const router = useRouter();
  const profileRef = useRef<HTMLDivElement>(null);

  const [profileOpen, setProfileOpen] = useState(false);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [participantCode, setParticipantCode] = useState<string | null>(null);

  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [filters, setFilters] = useState<DatasetFilters>(EMPTY_DATASET_FILTERS);

  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);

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

    const res = await fetch("/api/researcher/behavioral-analysis", {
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
        <ResearcherBreadcrumb current="Behavioral Analysis" showExclusions />

        {/* Title */}
        <div>
          <h1 className="text-xl font-bold text-[#0F172A]">Behavioral Analysis</h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            Behavioral Features → LR / RF (not yet trained). 8 live learner-level features.
          </p>
        </div>

        {data && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 space-y-1">
            <p className="font-semibold">{data.data_warning}</p>
            <p>{data.note}</p>
          </div>
        )}

        <AnalysisDatasetContext
          source={{ kind: "catalog", total: data?.datasets.length ?? 0, shown: filteredDatasets.length }}
          method="LR / RF"
          methodLabel="Target Models"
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
            <table className="w-full min-w-[820px]">
              <thead>
                <tr className="bg-[#FFF7ED] border-b-2 border-[#FED7AA]">
                  {[
                    { label: "Code",      align: "left"   },
                    { label: "Name",      align: "left"   },
                    { label: "Batch",     align: "center" },
                    { label: "Activity",  align: "center" },
                    { label: "Task Type", align: "center" },
                    { label: "Learners",  align: "center" },
                    { label: "Success", align: "center" },
                    { label: "Error", align: "center" },
                    { label: "Submitted", align: "center" },
                    { label: "Avg Dur (s)", align: "center" },
                    { label: "",          align: "center" },
                  ].map(({ label, align }, i) => (
                    <th key={i} className={`px-2 py-2.5 text-[10px] font-bold text-[#F37021] uppercase tracking-wide whitespace-nowrap ${align === "center" ? "text-center" : "text-left"}`}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pagedDatasets.length === 0 && (
                  <tr>
                    <td colSpan={11} className="text-center py-10 text-[#94A3B8] text-sm">No datasets found.</td>
                  </tr>
                )}
                {pagedDatasets.map((ds) => {
                  const isExpanded = expandedIds.has(ds.id);
                  const b = ds.behavioral;
                  const hasResult = isResult(b);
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
                        {hasResult ? (
                          <>
                            <td className="px-2 py-3.5 text-center align-middle">
                              <span className="font-mono text-xs text-[#475569]">{b.learner_count}</span>
                            </td>
                            <td className="px-2 py-3.5 text-center align-middle">
                              <span className="font-mono text-xs text-green-700">{pct(b.aggregate.avg_attempt_success_rate)}</span>
                            </td>
                            <td className="px-2 py-3.5 text-center align-middle">
                              <span className="font-mono text-xs text-red-600">{pct(b.aggregate.avg_error_rate)}</span>
                            </td>
                            <td className="px-2 py-3.5 text-center align-middle">
                              <span className="font-mono text-xs text-[#0F172A]">{pct(b.aggregate.avg_submission_rate)}</span>
                            </td>
                            <td className="px-2 py-3.5 text-center align-middle">
                              <span className="font-mono text-xs text-[#475569]">{Math.round(b.aggregate.avg_session_duration_seconds)}</span>
                            </td>
                          </>
                        ) : (
                          <td colSpan={5} className="px-3 py-3.5 text-center align-middle text-[10px] text-[#94A3B8] italic">
                            {b && "error" in b ? b.error : "No data."}
                          </td>
                        )}
                        <td className="px-3 py-3.5 text-center align-middle">
                          <svg
                            viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
                            strokeLinecap="round" strokeLinejoin="round"
                            className={`w-4 h-4 text-[#94A3B8] transition-transform mx-auto ${isExpanded ? "rotate-180" : ""}`}
                            aria-hidden="true"
                          >
                            <polyline points="6 9 12 15 18 9" />
                          </svg>
                        </td>
                      </tr>

                      {isExpanded && hasResult && (
                        <tr className="border-b border-[#F1F5F9] bg-[#FAFAFA]">
                          <td colSpan={11} className="px-8 py-3">
                            <div className="flex flex-wrap items-center gap-4 text-xs text-[#475569]">
                              <span>Avg sessions/learner: <strong className="text-[#0F172A]">{b.aggregate.avg_total_sessions}</strong></span>
                              <span>Implemented features: <strong className="text-[#0F172A]">{b.implemented_feature_count}/14</strong></span>
                              <span className="text-[#94A3B8] italic">
                                Deferred ({b.deferred_feature_count}): {b.deferred_features.join(", ")}
                              </span>
                            </div>
                          </td>
                        </tr>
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
    </div>
  );
}
