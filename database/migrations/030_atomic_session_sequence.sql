-- 030_atomic_session_sequence.sql
-- Atomic event_order / attempt_no allocation for all learning events and attempts.
--
-- Problem (2026-12-22 student↔researcher transaction test):
--   trn_event_logs.event_order and trn_attempts.attempt_no are UNIQUE per
--   session and were allocated in application code as max + 1, retried on a
--   unique violation. Concurrent writers on one session (server routes, the
--   browser client, insert_block_event) kept re-reading the same max. Under a
--   burst of runs a request ran out of retries and failed with 400 after part
--   of the run was already stored (an attempt without its sql_success /
--   sql_error event). Backoff in the app reduced but could not remove this.
--
-- Solution:
--   Two SECURITY DEFINER functions that take the SAME session-scoped advisory
--   lock as insert_block_event (027), compute max + 1 inside the lock and
--   insert — so every writer of a session's sequence is serialised in the DB.
--
-- Callers:
--   - Browser (authenticated JWT): must own the session (auth.uid()).
--   - Server routes using the service-role key (e.g. leave-session): allowed.
--   Block events keep their own validated path (insert_block_event).
--
-- Backward compatibility:
--   Additive only (two new functions, no table change). The app falls back to
--   its previous retry path when these functions are absent, so code and
--   migration can be deployed in either order.
--   Rollback:
--     drop function public.insert_learning_event(uuid, uuid, uuid, varchar, text, int, jsonb, timestamptz);
--     drop function public.insert_learning_attempt(uuid, uuid, uuid, varchar, text, jsonb, boolean, numeric, varchar, text, int);
--
-- Run order: after 029_seed_academy_members_maqt0003.sql

-- ─── Shared guard: caller may write to this session ─────────────────────────

create or replace function public.assert_session_writer(
  p_session_id uuid,
  p_profile_id uuid,
  p_task_id    uuid
)
returns void
language plpgsql security definer set search_path = public stable
as $$
declare
  v_is_service boolean :=
    coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role';
begin
  if not exists (
    select 1
    from   public.trn_learning_sessions s
    join   public.mst_profiles          pr on pr.profile_id = s.profile_id
    where  s.session_id = p_session_id
      and  s.profile_id = p_profile_id
      and  s.task_id    = p_task_id
      and  (v_is_service or pr.auth_user_id = auth.uid())
  ) then
    raise exception 'Session not found or not owned by current user'
      using errcode = 'insufficient_privilege';
  end if;
end;
$$;

revoke all on function public.assert_session_writer(uuid, uuid, uuid) from public, anon, authenticated;

-- Same key derivation as insert_block_event (027), so all writers of one
-- session queue behind one lock.
create or replace function public.session_sequence_lock_key(p_session_id uuid)
returns bigint
language sql immutable
as $$
  select ('x' || substr(replace(p_session_id::text, '-', ''), 1, 16))::bit(64)::bigint;
$$;

-- ─── 1. Events ───────────────────────────────────────────────────────────────

create or replace function public.insert_learning_event(
  p_session_id          uuid,
  p_profile_id          uuid,
  p_task_id             uuid,
  p_event_type          varchar,
  p_event_value         text        default null,
  p_duration_from_start int         default null,
  p_metadata_json       jsonb       default null,
  p_event_time          timestamptz default null
)
returns table (event_id uuid, event_order int)
language plpgsql security definer set search_path = public
as $$
declare
  v_event_order int;
  v_event_id    uuid;
  v_time        timestamptz := coalesce(p_event_time, clock_timestamp());
begin
  perform public.assert_session_writer(p_session_id, p_profile_id, p_task_id);

  if p_event_type in ('block_add', 'block_delete', 'block_move', 'block_submit') then
    raise exception 'Block events must use insert_block_event'
      using errcode = 'invalid_parameter_value';
  end if;

  perform pg_advisory_xact_lock(public.session_sequence_lock_key(p_session_id));

  select coalesce(max(el.event_order), 0) + 1
  into   v_event_order
  from   public.trn_event_logs el
  where  el.session_id = p_session_id;

  insert into public.trn_event_logs (
    session_id, profile_id, task_id,
    event_order, event_type, event_value,
    duration_from_start, metadata_json, event_time
  ) values (
    p_session_id, p_profile_id, p_task_id,
    v_event_order, p_event_type, p_event_value,
    p_duration_from_start, p_metadata_json, v_time
  )
  returning trn_event_logs.event_id into v_event_id;

  update public.trn_learning_sessions
  set    last_event_at = greatest(coalesce(last_event_at, v_time), v_time)
  where  session_id    = p_session_id;

  return query select v_event_id, v_event_order;
end;
$$;

revoke all on function public.insert_learning_event(uuid, uuid, uuid, varchar, text, int, jsonb, timestamptz) from public, anon;
grant execute on function public.insert_learning_event(uuid, uuid, uuid, varchar, text, int, jsonb, timestamptz) to authenticated, service_role;

-- ─── 2. Attempts ─────────────────────────────────────────────────────────────

create or replace function public.insert_learning_attempt(
  p_session_id        uuid,
  p_profile_id        uuid,
  p_task_id           uuid,
  p_attempt_type      varchar,
  p_answer_text       text    default null,
  p_answer_json       jsonb   default null,
  p_is_correct        boolean default null,
  p_score             numeric default null,
  p_error_type        varchar default null,
  p_error_message     text    default null,
  p_execution_time_ms int     default null
)
returns table (attempt_id uuid, attempt_no int)
language plpgsql security definer set search_path = public
as $$
declare
  v_attempt_no int;
  v_attempt_id uuid;
begin
  perform public.assert_session_writer(p_session_id, p_profile_id, p_task_id);

  perform pg_advisory_xact_lock(public.session_sequence_lock_key(p_session_id));

  select coalesce(max(a.attempt_no), 0) + 1
  into   v_attempt_no
  from   public.trn_attempts a
  where  a.session_id = p_session_id;

  insert into public.trn_attempts (
    session_id, profile_id, task_id, attempt_no, attempt_type,
    answer_text, answer_json, is_correct, score,
    error_type, error_message, execution_time_ms
  ) values (
    p_session_id, p_profile_id, p_task_id, v_attempt_no, p_attempt_type,
    p_answer_text, p_answer_json, p_is_correct, p_score,
    p_error_type, p_error_message, p_execution_time_ms
  )
  returning trn_attempts.attempt_id into v_attempt_id;

  return query select v_attempt_id, v_attempt_no;
end;
$$;

revoke all on function public.insert_learning_attempt(uuid, uuid, uuid, varchar, text, jsonb, boolean, numeric, varchar, text, int) from public, anon;
grant execute on function public.insert_learning_attempt(uuid, uuid, uuid, varchar, text, jsonb, boolean, numeric, varchar, text, int) to authenticated, service_role;
