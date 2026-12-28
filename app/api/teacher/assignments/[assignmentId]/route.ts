import { NextRequest, NextResponse } from "next/server";
import { requireTeacherOrAdmin } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getBatchFamily, isAssignmentBatch } from "@/lib/batch-family";
import { fetchAllByIds } from "@/lib/supabase-paging";
import { getTaskAccess } from "@/lib/teacher-access";

type BatchRow = {
  batch_id: string;
  batch_code: string | null;
  batch_name: string | null;
  batch_type: string | null;
  created_by: string | null;
  set_type_id?: number | null;
};

type UpdateAssignmentBody = {
  status?: string;
  task_title?: string;
  task_description?: string;
  problem_statement?: string;
  expected_answer?: string;
  max_score?: number;
  scoring_rubric_json?: unknown;
};

type AssignmentRow = {
  assignment_id: string;
  batch_id: string;
  profile_id: string;
  task_id: string;
  status: string | null;
  assigned_order: number | null;
  assigned_at: string | null;
  completed_at: string | null;
};

type SubmissionRow = {
  submission_id: string;
  profile_id: string;
  task_id: string;
  batch_id?: string | null;
  final_answer_text: string | null;
  final_score: number | null;
  is_passed: boolean | null;
  submitted_at: string | null;
  created_at: string | null;
};

function getTaskPrefixes(family: string) {
  if (family === "lab") return ["LQT", "LQB", "LER", "LSP"];
  if (family === "exam") return ["XQT", "XQB", "XER", "XSP"];
  return ["AQT", "AQB", "AER", "ASP"];
}

async function getBatches() {
  const first = await supabaseAdmin
    .from("mst_experiment_batches")
    .select("batch_id, batch_code, batch_name, batch_type, created_by, set_type_id");
  if (!first.error) return (first.data ?? []) as BatchRow[];

  const fallback = await supabaseAdmin
    .from("mst_experiment_batches")
    .select("batch_id, batch_code, batch_name, batch_type, created_by");
  if (fallback.error) throw fallback.error;
  return (fallback.data ?? []) as BatchRow[];
}

async function getSubmissions(assignmentId: string, profileIds: string[]): Promise<SubmissionRow[]> {
  return fetchAllByIds<SubmissionRow>(profileIds, (ids, from, to) =>
    supabaseAdmin
      .from("trn_submissions")
      .select("submission_id, profile_id, task_id, batch_id, final_answer_text, final_score, is_passed, submitted_at, created_at")
      .eq("task_id", assignmentId)
      .in("profile_id", ids)
      .order("submission_id", { ascending: true })
      .range(from, to),
  );
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ assignmentId: string }> },
) {
  try {
    const { assignmentId } = await params;
    const profile = await requireTeacherOrAdmin(request);
    const family = request.nextUrl.searchParams.get("family") ?? "assignment";
    const batches = (await getBatches()).filter((batch) => {
      if (family === "lab" || family === "exam") return getBatchFamily(batch) === family;
      return isAssignmentBatch(batch);
    });
    const visibleBatches = profile.role === "admin"
      ? batches
      : batches.filter((batch) => batch.created_by === profile.profile_id);
    const batchIds = visibleBatches.map((batch) => batch.batch_id);

    const { data: taskRow, error: taskError } = await supabaseAdmin
      .from("mst_tasks")
      .select("task_id, task_code, task_title, task_description, task_type, difficulty_level, learning_objective, problem_statement, expected_answer, expected_output_json, expected_concept, max_score, estimated_time_seconds, task_status, is_active, created_at, scoring_rubric_json, metadata_json")
      .eq("task_id", assignmentId)
      .maybeSingle();
    if (taskError) throw taskError;
    if (!taskRow) {
      return NextResponse.json({ error: "Assignment not found." }, { status: 404 });
    }
    // metadata_json is only needed for the access check, not in the response.
    const { metadata_json, ...task } = taskRow;
    const allowedPrefixes = getTaskPrefixes(family);
    const isFamilyTask = allowedPrefixes.some((prefix) => task.task_code?.startsWith(prefix));
    if (!isFamilyTask) {
      return NextResponse.json({ error: "Assignment not found." }, { status: 404 });
    }
    const access = await getTaskAccess({ task_id: task.task_id, metadata_json }, profile.profile_id, profile.role);
    if (!access.canView) {
      return NextResponse.json({ error: "You are not allowed to view this assignment." }, { status: 403 });
    }

    const assignments = await fetchAllByIds<AssignmentRow>(batchIds, (ids, from, to) =>
      supabaseAdmin
        .from("trn_task_assignments")
        .select("assignment_id, batch_id, profile_id, task_id, status, assigned_order, assigned_at, completed_at")
        .eq("task_id", assignmentId)
        .in("batch_id", ids)
        .order("assigned_order", { ascending: true })
        .order("assignment_id", { ascending: true })
        .range(from, to),
    );

    const profileIds = [...new Set(assignments.map((row) => row.profile_id))];
    const ownerIds = [...new Set(visibleBatches.map((batch) => batch.created_by).filter(Boolean))];
    const [{ data: studentRows, error: studentError }, submissionRows, { data: ownerRows, error: ownerError }] = await Promise.all([
      profileIds.length
        ? supabaseAdmin
            .from("mst_profiles")
            .select("profile_id, display_name, participant_code")
            .in("profile_id", profileIds)
        : Promise.resolve({ data: [], error: null }),
      getSubmissions(assignmentId, profileIds),
      ownerIds.length
        ? supabaseAdmin
            .from("mst_profiles")
            .select("profile_id, display_name, participant_code")
            .in("profile_id", ownerIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (studentError) throw studentError;
    if (ownerError) throw ownerError;

    const batchMap = new Map(visibleBatches.map((batch) => [batch.batch_id, batch]));
    const studentMap = new Map((studentRows ?? []).map((student) => [student.profile_id, student]));
    const ownerMap = new Map((ownerRows ?? []).map((owner) => [owner.profile_id, owner]));
    const firstBatch = visibleBatches.find((batch) => assignments.some((row) => row.batch_id === batch.batch_id));
    const submissions = submissionRows.filter((row) => !row.batch_id || batchIds.includes(row.batch_id));
    const submissionKeys = new Set(
      submissions.map((row) => row.batch_id
        ? `${row.batch_id}:${row.profile_id}:${row.task_id}`
        : `${row.profile_id}:${row.task_id}`),
    );

    return NextResponse.json({
      assignment: {
        ...task,
        can_edit: access.canEdit,
        owner: firstBatch?.created_by ? ownerMap.get(firstBatch.created_by) ?? null : null,
        assigned_students_count: profileIds.length,
        submissions_count: submissions.length,
        pending_count: assignments.filter((row) => {
          const batchKey = `${row.batch_id}:${row.profile_id}:${row.task_id}`;
          const taskKey = `${row.profile_id}:${row.task_id}`;
          return !submissionKeys.has(batchKey) && !submissionKeys.has(taskKey);
        }).length,
      },
      assigned_students: assignments.map((row) => ({
        ...row,
        batch: batchMap.get(row.batch_id) ?? null,
        student: studentMap.get(row.profile_id) ?? null,
      })),
      submissions: submissions.map((row) => ({
        ...row,
        student: studentMap.get(row.profile_id) ?? null,
        batch: row.batch_id ? batchMap.get(row.batch_id) ?? null : null,
      })),
    });
  } catch (error) {
    console.error("Teacher assignment detail API error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load assignment detail." },
      { status: 400 },
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ assignmentId: string }> },
) {
  try {
    const { assignmentId } = await params;
    const profile = await requireTeacherOrAdmin(request);
    const family = request.nextUrl.searchParams.get("family") ?? "assignment";
    const body = (await request.json()) as UpdateAssignmentBody;

    const { data: task, error: taskLoadError } = await supabaseAdmin
      .from("mst_tasks")
      .select("task_id, task_code, metadata_json")
      .eq("task_id", assignmentId)
      .maybeSingle();
    if (taskLoadError) throw taskLoadError;
    if (!task) {
      return NextResponse.json({ error: "Assignment not found." }, { status: 404 });
    }
    const allowedPrefixes = getTaskPrefixes(family);
    const isFamilyTask = allowedPrefixes.some((prefix) => task.task_code?.startsWith(prefix));
    if (!isFamilyTask) {
      return NextResponse.json({ error: "Assignment not found." }, { status: 404 });
    }

    const access = await getTaskAccess(task, profile.profile_id, profile.role);
    if (!access.canEdit) {
      return NextResponse.json(
        { error: "Only the teacher who created this task can change it." },
        { status: 403 },
      );
    }

    const updates: Record<string, string | number | boolean | Record<string, unknown> | null> = {
      updated_at: new Date().toISOString(),
    };
    if (body.status) {
      const makeActive = body.status === "active";
      updates.task_status = makeActive ? "published" : "archived";
      updates.is_active = makeActive;
    }
    if (typeof body.task_title === "string") {
      const title = body.task_title.trim();
      if (!title) throw new Error("Assignment name is required.");
      updates.task_title = title;
    }
    if (typeof body.task_description === "string") updates.task_description = body.task_description.trim() || null;
    if (typeof body.problem_statement === "string") updates.problem_statement = body.problem_statement.trim() || null;
    if (typeof body.expected_answer === "string") {
      updates.expected_answer = body.expected_answer.trim() || null;
      updates.expected_sql = body.expected_answer.trim() || null;
    }
    if (typeof body.max_score === "number") updates.max_score = Number(body.max_score);
    if ("scoring_rubric_json" in body) {
      updates.scoring_rubric_json = (body.scoring_rubric_json ?? null) as Record<string, unknown> | null;
    }

    const { error } = await supabaseAdmin
      .from("mst_tasks")
      .update(updates)
      .eq("task_id", assignmentId);
    if (error) throw error;

    return NextResponse.json({ ok: true, updates });
  } catch (error) {
    console.error("Teacher assignment update API error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to update assignment." },
      { status: 400 },
    );
  }
}
