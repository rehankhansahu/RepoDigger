-- ============================================================================
-- Migration: Answers Only At End (Shared Quizzes) + Admin-Controlled Retake
-- Safe to re-run (IF NOT EXISTS / CREATE OR REPLACE).
-- ============================================================================

create schema if not exists private;

-- 1. Retake columns on public.quiz_attempts
alter table public.quiz_attempts
  add column if not exists retake_allowed boolean not null default false,
  add column if not exists retake_count integer not null default 0,
  add column if not exists retake_allowed_by text null,
  add column if not exists retake_allowed_at timestamptz null;

-- 2. get_student_quiz(p_quiz_id text): NEVER return answers/explanations unless completed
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
      when v_attempt.id is not null and v_attempt.status = 'completed' and not coalesce(v_attempt.retake_allowed, false)
        then v_quiz.questions
      else private.sanitize_questions_for_student(v_quiz.questions)
    end
  );
end;
$$;

-- 3. start_attempt(p_quiz_id text): supports admin-allowed retake resetting same row in place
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

  v_safe_questions := private.sanitize_questions_for_student(v_quiz.questions);

  select * into v_existing
  from public.quiz_attempts
  where quiz_id = p_quiz_id and user_id = v_uid
  order by started_at desc
  limit 1
  for update;

  if found then
    if coalesce(v_existing.retake_allowed, false) then
      perform set_config('app.quiz_rpc', '1', true);
      update public.quiz_attempts
      set
        status = 'in_progress',
        score = 0,
        total_questions = jsonb_array_length(v_safe_questions),
        answers = '{}'::jsonb,
        questions_snapshot = v_safe_questions,
        time_limit_minutes = v_quiz.time_limit_minutes,
        timed_out = false,
        violation_reason = null,
        violation_events = '[]'::jsonb,
        violated_at = null,
        warning_count = 0,
        resolution = null,
        admin_note = null,
        resolved_by = null,
        resolved_at = null,
        started_at = now(),
        completed_at = null,
        retake_allowed = false,
        retake_count = coalesce(retake_count, 0) + 1
      where id = v_existing.id
      returning * into v_created;
      return v_created;
    end if;

    if v_existing.status in ('completed', 'terminated_cheating') then
      raise exception 'QUIZ_ALREADY_DONE:%', v_existing.status;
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

-- 4. submit_answer(p_attempt_id uuid, p_question_id text, p_choice text):
--    Returns ONLY { saved: true, answered_count, total } — NO correct, NO correctAnswer, NO explanation!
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
  v_deadline timestamptz;
  v_new_answers jsonb;
  v_answered_count integer := 0;
  v_total integer := 0;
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

  v_new_answers := coalesce(v_attempt.answers, '{}'::jsonb) || jsonb_build_object(p_question_id, v_choice);
  select count(*) into v_answered_count from jsonb_object_keys(v_new_answers);
  v_total := jsonb_array_length(coalesce(v_quiz.questions, '[]'::jsonb));

  perform set_config('app.quiz_rpc', '1', true);
  update public.quiz_attempts
  set answers = v_new_answers
  where id = p_attempt_id;

  return jsonb_build_object(
    'saved', true,
    'answered_count', v_answered_count,
    'total', v_total
  );
end;
$$;

-- 5. get_attempt_state(p_attempt_id uuid): NO answers/explanations while in_progress or terminated_cheating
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
    v_questions := private.sanitize_questions_for_student(coalesce(v_quiz.questions, v_attempt.questions_snapshot, '[]'::jsonb));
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

-- 6. NEW RPC: get_attempt_review(p_attempt_id uuid) — strictly only when status = 'completed'
create or replace function public.get_attempt_review(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_attempt public.quiz_attempts%rowtype;
  v_quiz public.shared_quizzes%rowtype;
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

  if v_attempt.status <> 'completed' then
    raise exception 'NOT_ALLOWED: Review is only available after quiz completion.';
  end if;

  return jsonb_build_object(
    'attempt', to_jsonb(v_attempt),
    'questions', coalesce(v_quiz.questions, v_attempt.questions_snapshot, '[]'::jsonb)
  );
end;
$$;

-- 7. NEW RPC: admin_allow_retake(p_attempt_id uuid, p_note text)
create or replace function public.admin_allow_retake(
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
    raise exception 'NOT_ALLOWED: Only Super Admin or quiz creator can allow a retake.';
  end if;

  if v_quiz.id is null or not v_quiz.is_active then
    raise exception 'QUIZ_CLOSED: Cannot allow retake because this quiz is closed.';
  end if;

  v_note := coalesce(nullif(trim(p_note), ''), 'Retake allowed by instructor.');
  v_event := jsonb_build_object(
    'type', 'retake_allowed',
    'reason', v_note,
    'actor', v_email,
    'timestamp', now()
  );

  perform set_config('app.quiz_rpc', '1', true);
  update public.quiz_attempts
  set
    retake_allowed = true,
    retake_allowed_by = v_email,
    retake_allowed_at = now(),
    admin_note = coalesce(nullif(trim(p_note), ''), admin_note),
    violation_events = coalesce(violation_events, '[]'::jsonb) || jsonb_build_array(v_event)
  where id = p_attempt_id
  returning * into v_attempt;

  return v_attempt;
end;
$$;

-- 8. Grants
revoke all on function public.get_student_quiz(text) from public, anon;
grant execute on function public.get_student_quiz(text) to authenticated;

revoke all on function public.start_attempt(text) from public, anon;
grant execute on function public.start_attempt(text) to authenticated;

revoke all on function public.submit_answer(uuid, text, text) from public, anon;
grant execute on function public.submit_answer(uuid, text, text) to authenticated;

revoke all on function public.get_attempt_state(uuid) from public, anon;
grant execute on function public.get_attempt_state(uuid) to authenticated;

revoke all on function public.get_attempt_review(uuid) from public, anon;
grant execute on function public.get_attempt_review(uuid) to authenticated;

revoke all on function public.admin_allow_retake(uuid, text) from public, anon;
grant execute on function public.admin_allow_retake(uuid, text) to authenticated;
