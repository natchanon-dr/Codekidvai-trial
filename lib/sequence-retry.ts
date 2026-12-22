// ---------------------------------------------------------------------------
// Retry policy for per-session sequence numbers (trn_event_logs.event_order,
// trn_attempts.attempt_no). Both are UNIQUE per session and are allocated as
// max + 1; a writer that loses the race gets a unique violation and retries.
//
// Retrying immediately made concurrent writers re-read the same max and
// collide again until one ran out of retries: under a burst of runs on one
// session, a run's sql_success / sql_error event failed after its attempt was
// already stored (partial write, 400 to the student). Exponential backoff with
// full jitter spreads the retries so each writer gets a free number.
//
// Pure and dependency-free: used by server routes and by the browser client.
// ---------------------------------------------------------------------------

export const UNIQUE_VIOLATION = "23505";
export const MAX_SEQUENCE_RETRIES = 8;
const BASE_DELAY_MS = 15;
const MAX_DELAY_MS = 400;

/** Upper bound of the wait before retry `attempt` (1-based): 15, 30, 60 … capped. */
export function retryDelayCapMs(attempt: number): number {
  return Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** (attempt - 1));
}

type InsertResult = { error: { code?: string; message: string } | null };

/**
 * Runs `tryInsert` (which must read the next number itself) until it succeeds.
 * Only unique violations are retried; any other error is thrown at once.
 */
export async function insertWithSequenceRetry(
  tryInsert: () => Promise<InsertResult>,
  options: { maxRetries?: number; random?: () => number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<void> {
  const maxRetries = options.maxRetries ?? MAX_SEQUENCE_RETRIES;
  const random = options.random ?? Math.random;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let attempt = 1; ; attempt++) {
    const { error } = await tryInsert();
    if (!error) return;
    if (error.code !== UNIQUE_VIOLATION || attempt >= maxRetries) throw new Error(error.message);
    await sleep(Math.floor(random() * retryDelayCapMs(attempt)));
  }
}
