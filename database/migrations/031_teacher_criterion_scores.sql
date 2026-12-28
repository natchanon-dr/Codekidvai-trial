-- 031_teacher_criterion_scores.sql
-- Teacher-entered 2C3L criterion scores, stored apart from automatic ones.
--
-- Problem:
--   trn_submission_rubric_scores holds the automatic (rule-based) scores written
--   on every submit, and deletes and rewrites them on a resubmit. Teachers had
--   nowhere to record their own C1–L3 scores, so a "teacher-reviewed" label was
--   really an automatic score plus a status change. The Phase 4 contract treats
--   auto-scored C2–L3 as invalid ground truth.
--
-- Solution:
--   One new table with one row per submission × criterion.
--   answer_submitted_at records WHICH answer was scored (a copy of
--   trn_submissions.submitted_at). After a resubmit the two differ, so the old
--   scores stop counting without being deleted.
--   Maxima follow the approved 2C3L weights 30/20/20/15/15 on a 10-point scale,
--   so sum(score) / 10 * 100 is the weighted 2C3L total.
--
-- Access:
--   RLS is on with no policies: only server routes using the service role can
--   read or write. Students cannot see these scores through the public API.
--
-- Backward compatibility:
--   Additive only: no existing table, column, row or policy changes. The app
--   works without this table (scoring is shown as unavailable and no label is
--   validated), so code and migration can be deployed in either order.
--   Rollback (deletes teacher scores): drop table public.trn_teacher_criterion_scores;
--
-- Run order: after 030_atomic_session_sequence.sql

begin;

create table if not exists public.trn_teacher_criterion_scores (
  teacher_criterion_score_id uuid primary key default gen_random_uuid(),
  submission_id        uuid          not null references public.trn_submissions(submission_id) on delete cascade,
  criterion_key        varchar(100)  not null,
  criterion_score      numeric(4,2)  not null,
  max_criterion_score  numeric(4,2)  not null,
  answer_submitted_at  timestamptz   not null,
  scored_by            uuid          references public.mst_profiles(profile_id) on delete set null,
  scored_at            timestamptz   not null default now(),
  constraint trn_teacher_criterion_scores_unique unique (submission_id, criterion_key),
  constraint chk_teacher_criterion_score_range check (criterion_score >= 0 and criterion_score <= max_criterion_score),
  constraint chk_teacher_criterion_max check (
    (criterion_key = 'c1_correctness_result'    and max_criterion_score = 3.0) or
    (criterion_key = 'c2_semantic_consistency'  and max_criterion_score = 2.0) or
    (criterion_key = 'l1_logical_reasoning'     and max_criterion_score = 2.0) or
    (criterion_key = 'l2_learning_process'      and max_criterion_score = 1.5) or
    (criterion_key = 'l3_difficulty_complexity' and max_criterion_score = 1.5)
  )
);

alter table public.trn_teacher_criterion_scores enable row level security;
revoke all on public.trn_teacher_criterion_scores from anon, authenticated;
grant select, insert, update, delete on public.trn_teacher_criterion_scores to service_role;

-- Make the table visible to the REST API without waiting for a restart.
notify pgrst, 'reload schema';

commit;
