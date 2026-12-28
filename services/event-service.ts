import { supabase } from "@/lib/supabase-client";
import type { EventLogInput } from "@/types/dataset";
import { insertWithSequenceRetry, tryAtomicInsert } from "@/lib/sequence-retry";

export function calculateDurationFromStart(startedAt: string): number {
  return Math.max(0, Math.round((Date.now() - new Date(startedAt).getTime()) / 1000));
}

// event_order is UNIQUE per session and is also written by the server routes
// and the insert_block_event RPC. Use max + 1 and retry on a unique-violation
// race (with backoff, lib/sequence-retry.ts) instead of the old count + 1,
// which could collide or reuse numbers.

export async function getNextEventOrder(sessionId: string): Promise<number> {
  const { data, error } = await supabase
    .from("trn_event_logs")
    .select("event_order")
    .eq("session_id", sessionId)
    .order("event_order", { ascending: false })
    .limit(1);
  if (error) throw error;
  const top = data?.[0]?.event_order;
  return (typeof top === "number" ? top : 0) + 1;
}

// Client events of one session are written one after another, in the order
// they happened. Writing them concurrently (e.g. two quick hint reveals) made
// both read the same max(event_order); the loser retried and was stored AFTER
// the later action, so event_order no longer matched the real sequence that
// Sequential Analysis reads.
const sessionQueues = new Map<string, Promise<void>>();

export function logLearningEvent(input: EventLogInput): Promise<void> {
  // Timestamp the action when it happens, not when its queued write runs.
  const eventTime = new Date().toISOString();
  const previous = sessionQueues.get(input.session_id) ?? Promise.resolve();
  const write = previous.catch(() => {}).then(() => insertLearningEvent(input, eventTime));
  sessionQueues.set(input.session_id, write);
  write
    .catch(() => {})
    .finally(() => {
      if (sessionQueues.get(input.session_id) === write) sessionQueues.delete(input.session_id);
    });
  return write;
}

async function insertLearningEvent(input: EventLogInput, now: string): Promise<void> {
  // Atomic path (migration 030) allocates event_order under the session lock
  // and updates last_event_at itself.
  const atomic = await tryAtomicInsert(() => supabase.rpc("insert_learning_event", {
    p_session_id: input.session_id,
    p_profile_id: input.profile_id,
    p_task_id: input.task_id,
    p_event_type: input.event_type,
    p_event_value: input.event_value ?? null,
    p_duration_from_start: input.duration_from_start ?? null,
    p_metadata_json: input.metadata_json ?? null,
    p_event_time: now,
  }));
  if (atomic) return;

  await insertWithSequenceRetry(async () => {
    const eventOrder = await getNextEventOrder(input.session_id);
    return supabase.from("trn_event_logs").insert({
      session_id: input.session_id,
      profile_id: input.profile_id,
      task_id: input.task_id,
      event_order: eventOrder,
      event_type: input.event_type,
      event_value: input.event_value ?? null,
      duration_from_start: input.duration_from_start ?? null,
      metadata_json: input.metadata_json ?? null,
      event_time: now,
    });
  });
  await supabase.from("trn_learning_sessions").update({ last_event_at: now }).eq("session_id", input.session_id);
}
