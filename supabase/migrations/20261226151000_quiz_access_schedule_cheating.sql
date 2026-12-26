-- ============================================================================
-- Migration: Quiz Access Control, Schedule Window, Cheating Alerts & Server Controls
-- Safe to re-run (IF NOT EXISTS / CREATE OR REPLACE / DROP CONSTRAINT IF EXISTS)
-- Backward-compatible signatures for all existing RPCs.
-- ============================================================================

create schema if not exists private;

-- 1. New columns on public.shared_quizzes
alter table public.shared_quizzes
  add column if not exists access_mode text not null default 'everyone',
  add column if not exists starts_at timestamptz null,
  add column if not exists ends_at timestamptz null,
  add column if not exists schedule_mode text not null default 'none';

-- Normalize existing assigned_emails (lowercase, trim, dedupe) & backfill access_mode
update public.shared_quizzes
set assigned_emails = coalesce(
  (
    select array_agg(distinct lower(trim(e)))
    from unnest(coalesce(assigned_emails, '{}'::text[])) as e
    where trim(e) <> ''
  ),
  '{}'::text[]
);

update public.shared_quizzes
set access_mode = case
  when coalesce(array_length(assigned_emails, 1), 0) > 0 then 'specific'
  else 'everyone'
end;

-- Ensure window rows (if any) are valid before adding checks
update public.shared_quizzes
set schedule_mode = 'none'
where schedule_mode = 'window'
  and (starts_at is null or ends_at is null or ends_at <= starts_at or time_limit_minutes is null or time_limit_minutes <= 0);

alter table public.shared_quizzes drop constraint if exists shared_quizzes_access_mode_check;
alter table public.shared_quizzes add constraint shared_quizzes_access_mode_check
  check (access_mode in ('everyone', 'specific'));

alter table public.shared_quizzes drop constraint if exists shared_quizzes_specific_emails_check;
alter table public.shared_quizzes add constraint shared_quizzes_specific_emails_check
  check (access_mode <> 'specific' or coalesce(array_length(assigned_emails, 1), 0) > 0);

alter table public.shared_quizzes drop constraint if exists shared_quizzes_schedule_mode_check;
alter table public.shared_quizzes add constraint shared_quizzes_schedule_mode_check
  check (schedule_mode in ('none', 'window'));

alter table public.shared_quizzes drop constraint if exists shared_quizzes_window_check;
alter table public.shared_quizzes add constraint shared_quizzes_window_check
  check (
    schedule_mode <> 'window'
    or (
      starts_at is not null
      and ends_at is not null
      and ends_at > starts_at
      and time_limit_minutes is not null
      and time_limit_minutes > 0
    )
  );

-- 2. New columns on public.quiz_attempts
alter table public.quiz_attempts
  add column if not exists violated_at timestamptz null,
  add column if not exists warning_count integer not null default 0,
  add column if not exists resolution text null,
  add column if not exists admin_note text null,
  add column if not exists resolved_by text null,
  add column if not exists resolved_at timestamptz null;

alter table public.quiz_attempts drop constraint if exists quiz_attempts_resolution_check;
alter table public.quiz_attempts add constraint quiz_attempts_resolution_check
  check (resolution is null or resolution in ('warned_continued', 'submitted_by_admin'));

-- 3. Private helpers
create or replace function private.attempt_deadline(
  p_started_at timestamptz,
  p_time_limit_minutes integer
)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select case
    when p_started_at is not null and p_time_limit_minutes is not null and p_time_limit_minutes > 0
      then p_started_at + make_interval(mins => p_time_limit_minutes)
    else null
  end;
$$;

create or replace function private.sanitize_questions_for_student(p_questions jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    (
      select jsonb_agg(
        jsonb_strip_nulls(
          jsonb_build_object(
            'id', elem -> 'id',
            'difficulty', elem -> 'difficulty',
            'question', elem -> 'question',
            'codeSnippet', elem -> 'codeSnippet',
            'options', elem -> 'options',
            'sourceFile', elem -> 'sourceFile'
          )
        )
        order by ord
      )
      from jsonb_array_elements(coalesce(p_questions, '[]'::jsonb)) with ordinality as t(elem, ord)
    ),
    '[]'::jsonb
  );
$$;

create or replace function private.sanitize_questions_with_answered(
  p_questions jsonb,
  p_answers jsonb
)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    (
      select jsonb_agg(
        case
          when coalesce(p_answers, '{}'::jsonb) ? (elem ->> 'id') then elem
          else jsonb_strip_nulls(
            jsonb_build_object(
              'id', elem -> 'id',
              'difficulty', elem -> 'difficulty',
              'question', elem -> 'question',
              'codeSnippet', elem -> 'codeSnippet',
              'options', elem -> 'options',
              'sourceFile', elem -> 'sourceFile'
            )
          )
        end
        order by ord
      )
      from jsonb_array_elements(coalesce(p_questions, '[]'::jsonb)) with ordinality as t(elem, ord)
    ),
    '[]'::jsonb
  );
$$;

create or replace function private.protect_quiz_attempt_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_setting('app.quiz_rpc', true) = '1' or private.is_admin() then
    return new;
  end if;
  raise exception 'NOT_ALLOWED: Direct modification of quiz attempts is not allowed.';
end;
$$;

drop trigger if exists trg_protect_quiz_attempt_columns on public.quiz_attempts;
create trigger trg_protect_quiz_attempt_columns
  before update on public.quiz_attempts
  for each row
  execute function private.protect_quiz_attempt_columns();

-- Normalize assigned_emails on insert/update to shared_quizzes
create or replace function private.normalize_shared_quiz_emails()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.assigned_emails := coalesce(
    (
      select array_agg(distinct lower(trim(e)))
      from unnest(coalesce(new.assigned_emails, '{}'::text[])) as e
      where trim(e) <> ''
    ),
    '{}'::text[]
  );
  if new.access_mode is null then
    new.access_mode := case
      when coalesce(array_length(new.assigned_emails, 1), 0) > 0 then 'specific'
      else 'everyone'
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_normalize_shared_quiz_emails on public.shared_quizzes;
create trigger trg_normalize_shared_quiz_emails
  before insert or update on public.shared_quizzes
  for each row
  execute function private.normalize_shared_quiz_emails();

-- 4. RPC: get_student_quiz(p_quiz_id text) — backward-compatible
create or replace function public.get_student_quiz(p_quiz_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_profile public.profiles%rowtype;
  v_quiz public.shared_quizzes%rowtype;
  v_attempt public.quiz_attempts%rowtype;
  v_is_admin boolean := private.is_admin();
  v_is_owner boolean := false;
begin
  if v_uid is null then
    raise exception 'NOT_ALLOWED: Authentication required.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or not v_profile.is_active or v_profile.is_restricted then
    raise exception 'ACCOUNT_RESTRICTED: Your account is restricted or inactive.';
  end if;

  if exists (select 1 from public.restricted_emails where lower(email) = v_email) then
    raise exception 'ACCOUNT_RESTRICTED: Your email is restricted.';
  end if;

  if private.is_read_only_mode() and not v_is_admin then
    raise exception 'READ_ONLY: Site is currently in Read-Only Mode.';
  end if;

  select * into v_quiz from public.shared_quizzes where id = p_quiz_id;
  if not found then
    return null;
  end if;

  v_is_owner := (v_quiz.created_by = v_uid);

  if not v_quiz.is_active and not v_is_admin and not v_is_owner then
    raise exception 'QUIZ_CLOSED: This quiz URL is closed.';
  end if;

  if v_quiz.access_mode = 'specific'
     and not v_is_admin
     and not v_is_owner
     and not (v_email = any(coalesce(v_quiz.assigned_emails, '{}'::text[]))) then
    raise exception 'QUIZ_NOT_ASSIGNED: This quiz is assigned to specific student email(s).';
  end if;

  select * into v_attempt
  from public.quiz_attempts
  where quiz_id = p_quiz_id and user_id = v_uid
  order by started_at desc
  limit 1;

  if not found and not v_is_admin and not v_is_owner then
    if v_quiz.schedule_mode = 'window' and v_quiz.starts_at is not null and now() < v_quiz.starts_at then
      raise exception 'QUIZ_NOT_STARTED:%', to_char(v_quiz.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
    end if;
    if v_quiz.schedule_mode = 'window' and v_quiz.ends_at is not null and now() >= v_quiz.ends_at then
      raise exception 'QUIZ_ENDED: This quiz window has ended.';
    end if;
  end if;

  return jsonb_build_object(
    'id', v_quiz.id,
    'title', v_quiz.title,
    'repo_full_name', v_quiz.repo_full_name,
    'repo_url', v_quiz.repo_url,
    'language', v_quiz.language,
    'access_mode', v_quiz.access_mode,
    'schedule_mode', v_quiz.schedule_mode,
    'starts_at', v_quiz.starts_at,
    'ends_at', v_quiz.ends_at,
    'strict_proctoring', v_quiz.strict_proctoring,
    'time_limit_minutes', v_quiz.time_limit_minutes,
    'created_by_email', v_quiz.created_by_email,
    'is_active', v_quiz.is_active,
    'assigned_emails', v_quiz.assigned_emails,
    'questions', case
      when v_attempt.id is not null and v_attempt.status = 'completed' then v_quiz.questions
      when v_attempt.id is not null then private.sanitize_questions_with_answered(v_quiz.questions, v_attempt.answers)
      else private.sanitize_questions_for_student(v_quiz.questions)
    end
  );
end;
$$;

-- 5. RPC: get_assigned_quizzes_for_student() — backward-compatible
create or replace function public.get_assigned_quizzes_for_student()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_profile public.profiles%rowtype;
begin
  if v_uid is null or v_email = '' then
    return '[]'::jsonb;
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or not v_profile.is_active or v_profile.is_restricted then
    return '[]'::jsonb;
  end if;

  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'id', sq.id,
          'title', sq.title,
          'repo_full_name', sq.repo_full_name,
          'repo_url', sq.repo_url,
          'language', sq.language,
          'access_mode', sq.access_mode,
          'schedule_mode', sq.schedule_mode,
          'starts_at', sq.starts_at,
          'ends_at', sq.ends_at,
          'strict_proctoring', sq.strict_proctoring,
          'time_limit_minutes', sq.time_limit_minutes,
          'created_by_email', sq.created_by_email,
          'is_active', sq.is_active,
          'assigned_emails', sq.assigned_emails,
          'created_at', sq.created_at,
          'questions', private.sanitize_questions_for_student(sq.questions)
        )
        order by sq.created_at desc
      )
      from public.shared_quizzes sq
      where sq.is_active = true
        and sq.access_mode = 'specific'
        and v_email = any(coalesce(sq.assigned_emails, '{}'::text[]))
    ),
    '[]'::jsonb
  );
end;
$$;

-- 6. RPC: start_attempt(p_quiz_id text) — enforces access, schedule window, single attempt
create or replace function public.start_attempt(p_quiz_id text)
returns public.quiz_attempts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_profile public.profiles%rowtype;
  v_quiz public.shared_quizzes%rowtype;
  v_existing public.quiz_attempts%rowtype;
  v_created public.quiz_attempts%rowtype;
  v_safe_questions jsonb;
  v_deadline timestamptz;
  v_is_admin boolean := private.is_admin();
  v_is_owner boolean := false;
begin
  if v_uid is null then
    raise exception 'NOT_ALLOWED: Authentication required.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or not v_profile.is_active or v_profile.is_restricted then
    raise exception 'ACCOUNT_RESTRICTED: Your account is restricted or inactive.';
  end if;

  if exists (select 1 from public.restricted_emails where lower(email) = v_email) then
    raise exception 'ACCOUNT_RESTRICTED: Your email is restricted.';
  end if;

  if private.is_read_only_mode() and not v_is_admin then
    raise exception 'READ_ONLY: Site is currently in Read-Only Mode.';
  end if;

  select * into v_quiz from public.shared_quizzes where id = p_quiz_id;
  if not found then
    raise exception 'QUIZ_CLOSED: Quiz not found.';
  end if;

  v_is_owner := (v_quiz.created_by = v_uid);

  if not v_quiz.is_active and not v_is_admin and not v_is_owner then
    raise exception 'QUIZ_CLOSED: This quiz URL is closed.';
  end if;

  if v_quiz.access_mode = 'specific'
     and not v_is_admin
     and not v_is_owner
     and not (v_email = any(coalesce(v_quiz.assigned_emails, '{}'::text[]))) then
    raise exception 'QUIZ_NOT_ASSIGNED: You are not assigned to this quiz.';
  end if;

  select * into v_existing
  from public.quiz_attempts
  where quiz_id = p_quiz_id and user_id = v_uid
  order by started_at desc
  limit 1;

  if found then
    if v_existing.status in ('completed', 'terminated_cheating') then
      return v_existing;
    end if;
    v_deadline := private.attempt_deadline(v_existing.started_at, v_existing.time_limit_minutes);
    if v_deadline is not null and now() >= v_deadline then
      raise exception 'QUIZ_TIME_EXPIRED: Your quiz time limit has expired.';
    end if;
    return v_existing;
  end if;

  if not v_is_admin and not v_is_owner then
    if v_quiz.schedule_mode = 'window' and v_quiz.starts_at is not null and now() < v_quiz.starts_at then
      raise exception 'QUIZ_NOT_STARTED:%', to_char(v_quiz.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
    end if;
    if v_quiz.schedule_mode = 'window' and v_quiz.ends_at is not null and now() >= v_quiz.ends_at then
      raise exception 'QUIZ_ENDED: This quiz window has ended.';
    end if;
  end if;

  v_safe_questions := private.sanitize_questions_for_student(v_quiz.questions);
  perform set_config('app.quiz_rpc', '1', true);

  insert into public.quiz_attempts (
    quiz_id,
    quiz_title,
    repo_full_name,
    user_id,
    user_email,
    user_name,
    status,
    score,
    total_questions,
    answers,
    questions_snapshot,
    time_limit_minutes
  ) values (
    v_quiz.id,
    v_quiz.title,
    v_quiz.repo_full_name,
    v_uid,
    v_email,
    coalesce(v_profile.full_name, v_email),
    'in_progress',
    0,
    jsonb_array_length(v_safe_questions),
    '{}'::jsonb,
    v_safe_questions,
    v_quiz.time_limit_minutes
  )
  returning * into v_created;

  return v_created;
end;
$$;

-- 7. RPC: submit_answer(p_attempt_id uuid, p_question_id text, p_choice text)
create or replace function public.submit_answer(
  p_attempt_id uuid,
  p_question_id text,
  p_choice text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_attempt public.quiz_attempts%rowtype;
  v_quiz public.shared_quizzes%rowtype;
  v_choice text := upper(trim(coalesce(p_choice, '')));
  v_question jsonb;
  v_correct_answer text;
  v_explanation text;
  v_deadline timestamptz;
begin
  if v_uid is null then
    raise exception 'NOT_ALLOWED: Authentication required.';
  end if;

  if v_choice not in ('A', 'B', 'C', 'D') then
    raise exception 'NOT_ALLOWED: Invalid option selected.';
  end if;

  select * into v_attempt
  from public.quiz_attempts
  where id = p_attempt_id and user_id = v_uid
  for update;

  if not found then
    raise exception 'NOT_ALLOWED: Quiz attempt not found.';
  end if;

  if v_attempt.status <> 'in_progress' then
    raise exception 'QUIZ_ALREADY_DONE:%', v_attempt.status;
  end if;

  if private.is_read_only_mode() and not private.is_admin() then
    raise exception 'READ_ONLY: Site is currently in Read-Only Mode.';
  end if;

  v_deadline := private.attempt_deadline(v_attempt.started_at, v_attempt.time_limit_minutes);
  if v_deadline is not null and now() > v_deadline then
    raise exception 'QUIZ_TIME_EXPIRED: Quiz time limit has expired.';
  end if;

  if coalesce(v_attempt.answers, '{}'::jsonb) ? p_question_id then
    raise exception 'QUIZ_ALREADY_DONE:Question already answered.';
  end if;

  select * into v_quiz from public.shared_quizzes where id = v_attempt.quiz_id;
  if not found then
    raise exception 'QUIZ_CLOSED: Associated quiz not found.';
  end if;

  select elem into v_question
  from jsonb_array_elements(coalesce(v_quiz.questions, '[]'::jsonb)) as elem
  where elem ->> 'id' = p_question_id
  limit 1;

  if v_question is null then
    raise exception 'NOT_ALLOWED: Question not found in quiz.';
  end if;

  v_correct_answer := upper(coalesce(v_question ->> 'correctAnswer', ''));
  v_explanation := coalesce(v_question ->> 'explanation', '');

  perform set_config('app.quiz_rpc', '1', true);
  update public.quiz_attempts
  set answers = coalesce(answers, '{}'::jsonb) || jsonb_build_object(p_question_id, v_choice)
  where id = p_attempt_id;

  return jsonb_build_object(
    'correct', (v_choice = v_correct_answer),
    'correctAnswer', v_correct_answer,
    'explanation', v_explanation
  );
end;
$$;

-- 8. RPC: finish_attempt(p_attempt_id uuid)
create or replace function public.finish_attempt(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_attempt public.quiz_attempts%rowtype;
  v_quiz public.shared_quizzes%rowtype;
  v_score integer := 0;
  v_total integer := 0;
  v_timed_out boolean := false;
  v_deadline timestamptz;
  v_elem jsonb;
  v_qid text;
  v_user_ans text;
begin
  if v_uid is null then
    raise exception 'NOT_ALLOWED: Authentication required.';
  end if;

  select * into v_attempt
  from public.quiz_attempts
  where id = p_attempt_id and user_id = v_uid
  for update;

  if not found then
    raise exception 'NOT_ALLOWED: Quiz attempt not found.';
  end if;

  if v_attempt.status in ('completed', 'terminated_cheating') then
    raise exception 'QUIZ_ALREADY_DONE:%', v_attempt.status;
  end if;

  select * into v_quiz from public.shared_quizzes where id = v_attempt.quiz_id;
  if not found then
    raise exception 'QUIZ_CLOSED: Associated quiz not found.';
  end if;

  for v_elem in
    select value from jsonb_array_elements(coalesce(v_quiz.questions, '[]'::jsonb))
  loop
    v_total := v_total + 1;
    v_qid := v_elem ->> 'id';
    v_user_ans := upper(coalesce(v_attempt.answers ->> v_qid, ''));
    if v_user_ans <> '' and v_user_ans = upper(coalesce(v_elem ->> 'correctAnswer', '')) then
      v_score := v_score + 1;
    end if;
  end loop;

  v_deadline := private.attempt_deadline(v_attempt.started_at, v_attempt.time_limit_minutes);
  if v_deadline is not null and now() > v_deadline then
    v_timed_out := true;
  end if;

  perform set_config('app.quiz_rpc', '1', true);
  update public.quiz_attempts
  set
    status = 'completed',
    score = v_score,
    total_questions = v_total,
    timed_out = v_timed_out,
    questions_snapshot = v_quiz.questions,
    completed_at = now()
  where id = p_attempt_id
  returning * into v_attempt;

  return jsonb_build_object(
    'attempt', to_jsonb(v_attempt),
    'questions', v_quiz.questions
  );
end;
$$;

-- 9. RPC: report_cheating_violation(p_quiz_id text, p_attempt_id uuid, p_reason text)
create or replace function public.report_cheating_violation(
  p_quiz_id text,
  p_attempt_id uuid default null,
  p_reason text default 'Suspicious activity detected'
)
returns public.quiz_attempts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_profile public.profiles%rowtype;
  v_attempt public.quiz_attempts%rowtype;
  v_quiz public.shared_quizzes%rowtype;
  v_score integer := 0;
  v_total integer := 0;
  v_elem jsonb;
  v_qid text;
  v_user_ans text;
  v_event jsonb := jsonb_build_object(
    'type', 'violation',
    'reason', coalesce(p_reason, 'Violation detected'),
    'timestamp', now(),
    'actor', v_email
  );
begin
  if v_uid is null then
    raise exception 'NOT_ALLOWED: Authentication required.';
  end if;

  if p_attempt_id is not null then
    select * into v_attempt
    from public.quiz_attempts
    where id = p_attempt_id and user_id = v_uid
    for update;
  else
    select * into v_attempt
    from public.quiz_attempts
    where quiz_id = p_quiz_id and user_id = v_uid
    order by started_at desc
    limit 1
    for update;
  end if;

  select * into v_quiz from public.shared_quizzes where id = coalesce(v_attempt.quiz_id, p_quiz_id);

  if found and v_quiz.id is not null then
    for v_elem in
      select value from jsonb_array_elements(coalesce(v_quiz.questions, '[]'::jsonb))
    loop
      v_total := v_total + 1;
      v_qid := v_elem ->> 'id';
      v_user_ans := upper(coalesce(v_attempt.answers ->> v_qid, ''));
      if v_user_ans <> '' and v_user_ans = upper(coalesce(v_elem ->> 'correctAnswer', '')) then
        v_score := v_score + 1;
      end if;
    end loop;
  end if;

  perform set_config('app.quiz_rpc', '1', true);

  if v_attempt.id is not null then
    -- Preserve started_at & time_limit_minutes so background deadline keeps ticking
    update public.quiz_attempts
    set
      status = 'terminated_cheating',
      score = case when v_total > 0 then v_score else score end,
      total_questions = case when v_total > 0 then v_total else total_questions end,
      violation_reason = coalesce(p_reason, 'Violation detected'),
      violated_at = now(),
      violation_events = coalesce(violation_events, '[]'::jsonb) || jsonb_build_array(v_event),
      completed_at = now()
    where id = v_attempt.id
    returning * into v_attempt;
    return v_attempt;
  end if;

  select * into v_profile from public.profiles where id = v_uid;

  insert into public.quiz_attempts (
    quiz_id,
    quiz_title,
    repo_full_name,
    user_id,
    user_email,
    user_name,
    status,
    score,
    total_questions,
    answers,
    questions_snapshot,
    time_limit_minutes,
    violation_reason,
    violated_at,
    violation_events,
    completed_at
  ) values (
    p_quiz_id,
    coalesce(v_quiz.title, 'Repo Quiz'),
    coalesce(v_quiz.repo_full_name, ''),
    v_uid,
    v_email,
    coalesce(v_profile.full_name, v_email),
    'terminated_cheating',
    0,
    v_total,
    '{}'::jsonb,
    coalesce(private.sanitize_questions_for_student(v_quiz.questions), '[]'::jsonb),
    v_quiz.time_limit_minutes,
    coalesce(p_reason, 'Violation detected'),
    now(),
    jsonb_build_array(v_event),
    now()
  )
  returning * into v_attempt;

  return v_attempt;
end;
$$;

-- 10. NEW RPC: get_attempt_state(p_attempt_id uuid) — safe state restoration after refresh/reopen
create or replace function public.get_attempt_state(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_attempt public.quiz_attempts%rowtype;
  v_quiz public.shared_quizzes%rowtype;
  v_deadline timestamptz;
  v_questions jsonb;
  v_safe_attempt jsonb;
  v_is_admin boolean := private.is_admin();
begin
  if v_uid is null then
    raise exception 'NOT_ALLOWED: Authentication required.';
  end if;

  select * into v_attempt from public.quiz_attempts where id = p_attempt_id;
  if not found then
    raise exception 'NOT_ALLOWED: Attempt not found.';
  end if;

  select * into v_quiz from public.shared_quizzes where id = v_attempt.quiz_id;

  if v_attempt.user_id <> v_uid and not v_is_admin and (v_quiz.created_by is null or v_quiz.created_by <> v_uid) then
    raise exception 'NOT_ALLOWED: Access denied.';
  end if;

  v_deadline := private.attempt_deadline(v_attempt.started_at, v_attempt.time_limit_minutes);

  if v_attempt.status = 'completed' or v_is_admin or v_quiz.created_by = v_uid then
    v_questions := coalesce(v_quiz.questions, v_attempt.questions_snapshot, '[]'::jsonb);
  else
    v_questions := private.sanitize_questions_with_answered(coalesce(v_quiz.questions, '[]'::jsonb), v_attempt.answers);
  end if;

  v_safe_attempt := to_jsonb(v_attempt) || jsonb_build_object('questions_snapshot', v_questions);

  return jsonb_build_object(
    'attempt', v_safe_attempt,
    'questions', v_questions,
    'quiz', case
      when v_quiz.id is not null then jsonb_build_object(
        'id', v_quiz.id,
        'title', v_quiz.title,
        'repo_full_name', v_quiz.repo_full_name,
        'repo_url', v_quiz.repo_url,
        'language', v_quiz.language,
        'access_mode', v_quiz.access_mode,
        'schedule_mode', v_quiz.schedule_mode,
        'starts_at', v_quiz.starts_at,
        'ends_at', v_quiz.ends_at,
        'strict_proctoring', v_quiz.strict_proctoring,
        'time_limit_minutes', v_quiz.time_limit_minutes,
        'created_by_email', v_quiz.created_by_email,
        'is_active', v_quiz.is_active
      )
      else null
    end,
    'deadline', v_deadline,
    'server_now', now()
  );
end;
$$;

-- 11. NEW RPC: admin_warn_continue(p_attempt_id uuid, p_note text)
create or replace function public.admin_warn_continue(
  p_attempt_id uuid,
  p_note text default null
)
returns public.quiz_attempts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_attempt public.quiz_attempts%rowtype;
  v_quiz public.shared_quizzes%rowtype;
  v_deadline timestamptz;
  v_note text;
  v_event jsonb;
begin
  if v_uid is null then
    raise exception 'NOT_ALLOWED: Authentication required.';
  end if;

  select * into v_attempt from public.quiz_attempts where id = p_attempt_id for update;
  if not found then
    raise exception 'NOT_ALLOWED: Attempt not found.';
  end if;

  select * into v_quiz from public.shared_quizzes where id = v_attempt.quiz_id;

  if not private.is_admin() and (v_quiz.created_by is null or v_quiz.created_by <> v_uid) then
    raise exception 'NOT_ALLOWED: Only Super Admin or quiz creator can warn and resume.';
  end if;

  if v_attempt.status <> 'terminated_cheating' then
    raise exception 'QUIZ_ALREADY_DONE:%', v_attempt.status;
  end if;

  v_deadline := private.attempt_deadline(v_attempt.started_at, v_attempt.time_limit_minutes);
  if v_deadline is not null and now() >= v_deadline then
    raise exception 'QUIZ_TIME_EXPIRED: Background quiz time has already expired.';
  end if;

  v_note := coalesce(nullif(trim(p_note), ''), 'Final Warning: Resume quiz with your remaining time. Do not switch tabs or click outside.');
  v_event := jsonb_build_object(
    'type', 'admin_warning',
    'reason', v_note,
    'actor', v_email,
    'timestamp', now()
  );

  perform set_config('app.quiz_rpc', '1', true);
  update public.quiz_attempts
  set
    status = 'in_progress',
    completed_at = null,
    warning_count = coalesce(warning_count, 0) + 1,
    resolution = 'warned_continued',
    admin_note = v_note,
    resolved_by = v_email,
    resolved_at = now(),
    violation_reason = v_note,
    violation_events = coalesce(violation_events, '[]'::jsonb) || jsonb_build_array(v_event)
  where id = p_attempt_id
  returning * into v_attempt;

  return v_attempt;
end;
$$;

-- 12. NEW RPC: admin_submit_attempt(p_attempt_id uuid, p_note text)
create or replace function public.admin_submit_attempt(
  p_attempt_id uuid,
  p_note text default null
)
returns public.quiz_attempts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_attempt public.quiz_attempts%rowtype;
  v_quiz public.shared_quizzes%rowtype;
  v_deadline timestamptz;
  v_score integer := 0;
  v_total integer := 0;
  v_timed_out boolean := false;
  v_elem jsonb;
  v_qid text;
  v_user_ans text;
  v_note text;
  v_event jsonb;
begin
  if v_uid is null then
    raise exception 'NOT_ALLOWED: Authentication required.';
  end if;

  select * into v_attempt from public.quiz_attempts where id = p_attempt_id for update;
  if not found then
    raise exception 'NOT_ALLOWED: Attempt not found.';
  end if;

  select * into v_quiz from public.shared_quizzes where id = v_attempt.quiz_id;

  if not private.is_admin() and (v_quiz.created_by is null or v_quiz.created_by <> v_uid) then
    raise exception 'NOT_ALLOWED: Only Super Admin or quiz creator can submit this attempt.';
  end if;

  if v_attempt.status = 'completed' then
    raise exception 'QUIZ_ALREADY_DONE:completed';
  end if;

  if v_quiz.id is not null then
    for v_elem in
      select value from jsonb_array_elements(coalesce(v_quiz.questions, '[]'::jsonb))
    loop
      v_total := v_total + 1;
      v_qid := v_elem ->> 'id';
      v_user_ans := upper(coalesce(v_attempt.answers ->> v_qid, ''));
      if v_user_ans <> '' and v_user_ans = upper(coalesce(v_elem ->> 'correctAnswer', '')) then
        v_score := v_score + 1;
      end if;
    end loop;
  end if;

  v_deadline := private.attempt_deadline(v_attempt.started_at, v_attempt.time_limit_minutes);
  if v_deadline is not null and now() >= v_deadline then
    v_timed_out := true;
  end if;

  v_note := coalesce(nullif(trim(p_note), ''), 'Submitted by instructor.');
  v_event := jsonb_build_object(
    'type', 'submitted_by_admin',
    'reason', v_note,
    'actor', v_email,
    'timestamp', now()
  );

  perform set_config('app.quiz_rpc', '1', true);
  update public.quiz_attempts
  set
    status = 'completed',
    score = case when v_total > 0 then v_score else score end,
    total_questions = case when v_total > 0 then v_total else total_questions end,
    timed_out = v_timed_out,
    resolution = 'submitted_by_admin',
    admin_note = v_note,
    resolved_by = v_email,
    resolved_at = now(),
    questions_snapshot = coalesce(v_quiz.questions, questions_snapshot),
    completed_at = now(),
    violation_events = coalesce(violation_events, '[]'::jsonb) || jsonb_build_array(v_event)
  where id = p_attempt_id
  returning * into v_attempt;

  return v_attempt;
end;
$$;

-- 13. Ensure Realtime includes quiz_attempts
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'quiz_attempts'
  ) then
    alter publication supabase_realtime add table public.quiz_attempts;
  end if;
end $$;

-- 14. Grants (backward compatible + new RPCs)
revoke all on function public.get_student_quiz(text) from public, anon;
grant execute on function public.get_student_quiz(text) to authenticated;

revoke all on function public.get_assigned_quizzes_for_student() from public, anon;
grant execute on function public.get_assigned_quizzes_for_student() to authenticated;

revoke all on function public.start_attempt(text) from public, anon;
grant execute on function public.start_attempt(text) to authenticated;

revoke all on function public.submit_answer(uuid, text, text) from public, anon;
grant execute on function public.submit_answer(uuid, text, text) to authenticated;

revoke all on function public.finish_attempt(uuid) from public, anon;
grant execute on function public.finish_attempt(uuid) to authenticated;

revoke all on function public.report_cheating_violation(text, uuid, text) from public, anon;
grant execute on function public.report_cheating_violation(text, uuid, text) to authenticated;

revoke all on function public.get_attempt_state(uuid) from public, anon;
grant execute on function public.get_attempt_state(uuid) to authenticated;

revoke all on function public.admin_warn_continue(uuid, text) from public, anon;
grant execute on function public.admin_warn_continue(uuid, text) to authenticated;

revoke all on function public.admin_submit_attempt(uuid, text) from public, anon;
grant execute on function public.admin_submit_attempt(uuid, text) to authenticated;
