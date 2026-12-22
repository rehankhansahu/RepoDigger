-- ============================================================================
-- Migration: Secure Shared/Proctored Quiz Answers, Server Scoring & Timer
-- Safe to re-run (CREATE OR REPLACE / DROP POLICY IF EXISTS / DROP TRIGGER IF EXISTS)
-- ============================================================================

create schema if not exists private;

-- 1. Strip correctAnswer and explanation before sending questions to students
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

-- 2. Dynamically drop permissive SELECT policies on shared_quizzes and INSERT/UPDATE
--    policies on quiz_attempts regardless of their live names; flag any ALL policies via NOTICE.
do $$
declare
  r record;
begin
  for r in
    select tablename, policyname, cmd
    from pg_policies
    where schemaname = 'public'
      and tablename in ('shared_quizzes', 'quiz_attempts')
  loop
    if r.cmd = 'ALL' then
      raise notice 'Found ALL policy on public.%: % (kept intact — verify it does not grant student access)', r.tablename, r.policyname;
    elsif r.tablename = 'shared_quizzes' and r.cmd = 'SELECT' then
      execute format('drop policy if exists %I on public.shared_quizzes', r.policyname);
    elsif r.tablename = 'quiz_attempts' and r.cmd in ('INSERT', 'UPDATE') then
      execute format('drop policy if exists %I on public.quiz_attempts', r.policyname);
    end if;
  end loop;
end $$;

create policy "Creators and admins read shared quizzes"
  on public.shared_quizzes for select
  to authenticated
  using (
    private.is_admin()
    or created_by = (select auth.uid())
  );

-- 3. Block direct student UPDATE/INSERT tampering on quiz_attempts (admin & trusted RPCs only)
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
  raise exception 'Direct modification of quiz attempts is not allowed.';
end;
$$;

drop trigger if exists trg_protect_quiz_attempt_columns on public.quiz_attempts;
create trigger trg_protect_quiz_attempt_columns
  before update on public.quiz_attempts
  for each row
  execute function private.protect_quiz_attempt_columns();

create policy "Students insert own attempts"
  on public.quiz_attempts for insert
  to authenticated
  with check (
    private.is_admin()
    or current_setting('app.quiz_rpc', true) = '1'
  );

create policy "Students update own active attempts or admin updates"
  on public.quiz_attempts for update
  to authenticated
  using (
    private.is_admin()
    or current_setting('app.quiz_rpc', true) = '1'
  )
  with check (
    private.is_admin()
    or current_setting('app.quiz_rpc', true) = '1'
  );

-- 4. SECURITY DEFINER RPC: get_student_quiz(p_quiz_id text)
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
  v_is_admin boolean := private.is_admin();
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or not v_profile.is_active or v_profile.is_restricted then
    raise exception 'Your account is restricted or inactive.';
  end if;

  if exists (select 1 from public.restricted_emails where lower(email) = v_email) then
    raise exception 'Your email is restricted.';
  end if;

  if private.is_read_only_mode() and not v_is_admin then
    raise exception 'Site is currently in Read-Only Mode.';
  end if;

  select * into v_quiz from public.shared_quizzes where id = p_quiz_id;
  if not found then
    return null;
  end if;

  if not v_quiz.is_active and not v_is_admin and v_quiz.created_by <> v_uid then
    raise exception 'This quiz URL is closed.';
  end if;

  if coalesce(array_length(v_quiz.assigned_emails, 1), 0) > 0
     and not v_is_admin
     and v_quiz.created_by <> v_uid
     and not (v_email = any(v_quiz.assigned_emails)) then
    raise exception 'You are not assigned to this quiz.';
  end if;

  return jsonb_build_object(
    'id', v_quiz.id,
    'title', v_quiz.title,
    'repo_full_name', v_quiz.repo_full_name,
    'repo_url', v_quiz.repo_url,
    'language', v_quiz.language,
    'strict_proctoring', v_quiz.strict_proctoring,
    'time_limit_minutes', v_quiz.time_limit_minutes,
    'created_by_email', v_quiz.created_by_email,
    'is_active', v_quiz.is_active,
    'assigned_emails', v_quiz.assigned_emails,
    'questions', private.sanitize_questions_for_student(v_quiz.questions)
  );
end;
$$;

-- 5. SECURITY DEFINER RPC: get_assigned_quizzes_for_student()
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
        and v_email = any(sq.assigned_emails)
    ),
    '[]'::jsonb
  );
end;
$$;

-- 6. SECURITY DEFINER RPC: start_attempt(p_quiz_id text)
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
  v_is_admin boolean := private.is_admin();
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or not v_profile.is_active or v_profile.is_restricted then
    raise exception 'Your account is restricted or inactive.';
  end if;

  if private.is_read_only_mode() and not v_is_admin then
    raise exception 'Site is currently in Read-Only Mode.';
  end if;

  select * into v_quiz from public.shared_quizzes where id = p_quiz_id and is_active = true;
  if not found then
    raise exception 'Quiz not found or closed.';
  end if;

  if coalesce(array_length(v_quiz.assigned_emails, 1), 0) > 0
     and not v_is_admin
     and v_quiz.created_by <> v_uid
     and not (v_email = any(v_quiz.assigned_emails)) then
    raise exception 'You are not assigned to this quiz.';
  end if;

  select * into v_existing
  from public.quiz_attempts
  where quiz_id = p_quiz_id and user_id = v_uid
  order by started_at desc
  limit 1;

  if found then
    return v_existing;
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

-- 7. SECURITY DEFINER RPC: submit_answer(p_attempt_id uuid, p_question_id text, p_choice text)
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
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  if v_choice not in ('A', 'B', 'C', 'D') then
    raise exception 'Invalid option selected.';
  end if;

  select * into v_attempt
  from public.quiz_attempts
  where id = p_attempt_id and user_id = v_uid
  for update;

  if not found then
    raise exception 'Quiz attempt not found.';
  end if;

  if v_attempt.status <> 'in_progress' then
    raise exception 'Quiz attempt is not active.';
  end if;

  if private.is_read_only_mode() and not private.is_admin() then
    raise exception 'Site is currently in Read-Only Mode.';
  end if;

  if v_attempt.time_limit_minutes is not null
     and v_attempt.time_limit_minutes > 0
     and now() > (v_attempt.started_at + make_interval(mins => v_attempt.time_limit_minutes)) then
    raise exception 'Quiz time limit has expired.';
  end if;

  if coalesce(v_attempt.answers, '{}'::jsonb) ? p_question_id then
    raise exception 'Question already answered.';
  end if;

  select * into v_quiz from public.shared_quizzes where id = v_attempt.quiz_id;
  if not found then
    raise exception 'Associated quiz not found.';
  end if;

  select elem into v_question
  from jsonb_array_elements(coalesce(v_quiz.questions, '[]'::jsonb)) as elem
  where elem ->> 'id' = p_question_id
  limit 1;

  if v_question is null then
    raise exception 'Question not found in quiz.';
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

-- 8. SECURITY DEFINER RPC: finish_attempt(p_attempt_id uuid)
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
  v_elem jsonb;
  v_qid text;
  v_user_ans text;
begin
  if v_uid is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_attempt
  from public.quiz_attempts
  where id = p_attempt_id and user_id = v_uid
  for update;

  if not found then
    raise exception 'Quiz attempt not found.';
  end if;

  if v_attempt.status in ('completed', 'terminated_cheating') then
    raise exception 'Quiz attempt already finalized.';
  end if;

  select * into v_quiz from public.shared_quizzes where id = v_attempt.quiz_id;
  if not found then
    raise exception 'Associated quiz not found.';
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

  if v_attempt.time_limit_minutes is not null
     and v_attempt.time_limit_minutes > 0
     and now() > (v_attempt.started_at + make_interval(mins => v_attempt.time_limit_minutes)) then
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

-- 9. SECURITY DEFINER RPC: report_cheating_violation(p_quiz_id text, p_attempt_id uuid, p_reason text)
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
  v_event jsonb := jsonb_build_object('reason', coalesce(p_reason, 'Violation detected'), 'timestamp', now());
begin
  if v_uid is null then
    raise exception 'Authentication required.';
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
    update public.quiz_attempts
    set
      status = 'terminated_cheating',
      score = case when v_total > 0 then v_score else score end,
      total_questions = case when v_total > 0 then v_total else total_questions end,
      violation_reason = coalesce(p_reason, 'Violation detected'),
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
    jsonb_build_array(v_event),
    now()
  )
  returning * into v_attempt;

  return v_attempt;
end;
$$;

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
