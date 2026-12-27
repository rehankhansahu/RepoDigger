-- ============================================================================
-- Repo Quiz Generator Ã¢â‚¬â€ Supabase PostgreSQL Schema & Row Level Security (RLS)
-- ============================================================================

create schema if not exists private;

-- 1. User Profiles Table (automatically populated on Google Sign-In)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  full_name text,
  avatar_url text,
  role text not null default 'user' check (role in ('user', 'teacher', 'admin')),
  is_active boolean not null default true,
  is_signed_in boolean not null default true,
  is_restricted boolean not null default false,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

alter table public.profiles
  drop constraint if exists profiles_role_check;

alter table public.profiles
  add constraint profiles_role_check
  check (role in ('user', 'teacher', 'admin'));

-- 2. Restricted Emails Table (Admin can pre-block or restrict any email)
create table if not exists public.restricted_emails (
  email text primary key,
  reason text,
  restricted_by text,
  created_at timestamptz not null default now()
);

-- 3. Shared Quizzes Table (Admin publishes repo MCQs as a shareable ?quiz=<id> URL)
create table if not exists public.shared_quizzes (
  id text primary key,
  title text not null,
  repo_full_name text not null,
  repo_url text,
  language text not null default 'en',
  questions jsonb not null,
  strict_proctoring boolean not null default true,
  assigned_emails text[] not null default '{}'::text[],
  time_limit_minutes integer,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_by_email text,
  created_at timestamptz not null default now()
);

-- 4. Student Quiz Attempts & Anti-Cheat Violations Table
create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  quiz_id text references public.shared_quizzes(id) on delete cascade,
  quiz_title text,
  repo_full_name text,
  user_id uuid references auth.users(id) on delete cascade,
  user_email text not null,
  user_name text,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed', 'terminated_cheating')),
  score integer not null default 0,
  total_questions integer not null default 0,
  answers jsonb not null default '{}'::jsonb,
  questions_snapshot jsonb not null default '[]'::jsonb,
  time_limit_minutes integer,
  timed_out boolean not null default false,
  violation_reason text,
  violation_events jsonb not null default '[]'::jsonb,
  started_at timestamptz not null default now(),
  completed_at timestamptz
);

-- 5. Global App Settings (Super Admin controls Read-Only Mode)
create table if not exists public.app_settings (
  id text primary key default 'global',
  read_only_mode boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text
);

insert into public.app_settings (id, read_only_mode)
values ('global', false)
on conflict (id) do nothing;

alter table public.app_settings enable row level security;

create or replace function private.is_read_only_mode()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select read_only_mode from public.app_settings where id = 'global' limit 1),
    false
  );
$$;

grant execute on function private.is_read_only_mode() to authenticated, anon;

drop policy if exists "Anyone reads app settings" on public.app_settings;
create policy "Anyone reads app settings"
  on public.app_settings for select
  to anon, authenticated
  using (true);

drop policy if exists "Admins manage app settings" on public.app_settings;
create policy "Admins manage app settings"
  on public.app_settings for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- Performance indexes
create index if not exists idx_shared_quizzes_created_by on public.shared_quizzes(created_by);
create index if not exists idx_shared_quizzes_assigned_emails on public.shared_quizzes using gin (assigned_emails);
create index if not exists idx_quiz_attempts_quiz_id on public.quiz_attempts(quiz_id);
create index if not exists idx_quiz_attempts_user_id on public.quiz_attempts(user_id);
create index if not exists idx_quiz_attempts_started_at on public.quiz_attempts(started_at desc);

-- Private helper: checks whether current authenticated user is an active, unrestricted admin
create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
      and is_active = true
      and is_restricted = false
  );
$$;

-- Private helper: checks whether current authenticated user is an active, unrestricted teacher or admin
create or replace function private.is_teacher_or_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role in ('teacher', 'admin')
      and is_active = true
      and is_restricted = false
  );
$$;

grant usage on schema private to authenticated;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.is_teacher_or_admin() to authenticated;
revoke all on function private.is_admin() from public, anon;
revoke all on function private.is_teacher_or_admin() from public, anon;

-- Trigger function: creates/updates public.profiles when a user signs in via Google OAuth
create or replace function private.handle_auth_user_upsert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_name text;
  v_avatar text;
  v_restricted boolean;
  v_role text;
begin
  v_email := lower(coalesce(new.email, ''));
  v_name := coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(v_email, '@', 1));
  v_avatar := coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture', '');
  select exists (select 1 from public.restricted_emails where lower(email) = v_email) into v_restricted;
  v_role := case when v_email = 'sahurehan2032@gmail.com' then 'admin' else 'user' end;

  insert into public.profiles (id, email, full_name, avatar_url, role, is_signed_in, is_restricted, last_seen_at)
  values (new.id, v_email, v_name, v_avatar, v_role, true, coalesce(v_restricted, false), now())
  on conflict (id) do update set
    email = excluded.email,
    full_name = coalesce(nullif(excluded.full_name, ''), public.profiles.full_name),
    avatar_url = coalesce(nullif(excluded.avatar_url, ''), public.profiles.avatar_url),
    role = case when v_email = 'sahurehan2032@gmail.com' then 'admin' else public.profiles.role end,
    is_signed_in = true,
    is_restricted = public.profiles.is_restricted or coalesce(v_restricted, false),
    last_seen_at = now();

  return new;
end;
$$;

revoke all on function private.handle_auth_user_upsert() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert or update on auth.users
  for each row execute function private.handle_auth_user_upsert();

-- Guard trigger: prevents non-admins from escalating their own role or clearing deactivation/restriction
create or replace function private.guard_profile_privilege_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    new.role := old.role;
    new.is_active := old.is_active;
    new.is_restricted := old.is_restricted;
  end if;
  return new;
end;
$$;

revoke all on function private.guard_profile_privilege_columns() from public, anon, authenticated;

drop trigger if exists trg_guard_profile_privilege_columns on public.profiles;
create trigger trg_guard_profile_privilege_columns
  before update on public.profiles
  for each row execute function private.guard_profile_privilege_columns();

-- Enable Row Level Security (RLS)
alter table public.profiles enable row level security;
alter table public.restricted_emails enable row level security;
alter table public.shared_quizzes enable row level security;
alter table public.quiz_attempts enable row level security;

-- Profiles Policies
drop policy if exists "Users read own profile or admin reads all" on public.profiles;
create policy "Users read own profile or admin reads all"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id or private.is_admin());

drop policy if exists "Users insert own profile" on public.profiles;
create policy "Users insert own profile"
  on public.profiles for insert
  to authenticated
  with check (
    (select auth.uid()) = id
    and (role = 'user' or lower(email) = 'sahurehan2032@gmail.com')
    and is_active = true
  );

drop policy if exists "Users update own profile or admin updates all" on public.profiles;
create policy "Users update own profile or admin updates all"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id or private.is_admin())
  with check ((select auth.uid()) = id or private.is_admin());

-- Restricted Emails Policies
drop policy if exists "Users check own email restriction or admin reads all" on public.restricted_emails;
create policy "Users check own email restriction or admin reads all"
  on public.restricted_emails for select
  to authenticated
  using (lower(email) = lower(coalesce((select auth.jwt()) ->> 'email', '')) or private.is_admin());

drop policy if exists "Admins manage restricted emails" on public.restricted_emails;
create policy "Admins manage restricted emails"
  on public.restricted_emails for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

-- Shared Quizzes & Quiz Attempts Policy Cleanup (re-runnable; flags any ALL policies via NOTICE)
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
      raise notice 'Found ALL policy on public.%: % (kept intact Ã¢â‚¬â€ verify it does not grant student access)', r.tablename, r.policyname;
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

drop policy if exists "Admins manage shared quizzes" on public.shared_quizzes;
drop policy if exists "Admins and teachers manage shared quizzes" on public.shared_quizzes;
drop policy if exists "Admins and owners manage shared quizzes" on public.shared_quizzes;
create policy "Admins manage shared quizzes"
  on public.shared_quizzes for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

drop policy if exists "Mentors insert own shared quizzes" on public.shared_quizzes;
create policy "Mentors insert own shared quizzes"
  on public.shared_quizzes for insert
  to authenticated
  with check (
    not private.is_read_only_mode()
    and created_by = (select auth.uid())
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.role in ('teacher', 'admin')
        and p.is_active = true
        and p.is_restricted = false
    )
  );

drop policy if exists "Mentors update own shared quizzes" on public.shared_quizzes;
create policy "Mentors update own shared quizzes"
  on public.shared_quizzes for update
  to authenticated
  using (
    not private.is_read_only_mode()
    and created_by = (select auth.uid())
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.role in ('teacher', 'admin')
        and p.is_active = true
        and p.is_restricted = false
    )
  )
  with check (
    not private.is_read_only_mode()
    and created_by = (select auth.uid())
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.role in ('teacher', 'admin')
        and p.is_active = true
        and p.is_restricted = false
    )
  );

drop policy if exists "Mentors delete own shared quizzes" on public.shared_quizzes;
create policy "Mentors delete own shared quizzes"
  on public.shared_quizzes for delete
  to authenticated
  using (
    not private.is_read_only_mode()
    and created_by = (select auth.uid())
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.role in ('teacher', 'admin')
        and p.is_active = true
        and p.is_restricted = false
    )
  );

-- Quiz Attempts Policies
drop policy if exists "Students read own attempts and admins read all" on public.quiz_attempts;
drop policy if exists "Students read own attempts, teachers read own quiz attempts, admins read all" on public.quiz_attempts;
create policy "Students read own attempts, quiz creators read their quiz attempts, admins read all"
  on public.quiz_attempts for select
  to authenticated
  using (
    (select auth.uid()) = user_id
    or private.is_admin()
    or exists (
      select 1 from public.shared_quizzes sq
      where sq.id = quiz_attempts.quiz_id and sq.created_by = (select auth.uid())
    )
  );

drop policy if exists "Students insert own attempts" on public.quiz_attempts;
create policy "Students insert own attempts"
  on public.quiz_attempts for insert
  to authenticated
  with check (
    private.is_admin()
    or current_setting('app.quiz_rpc', true) = '1'
  );

drop policy if exists "Students update own active attempts or admin updates" on public.quiz_attempts;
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

drop policy if exists "Admins delete attempts" on public.quiz_attempts;
drop policy if exists "Admins and owning teachers delete attempts" on public.quiz_attempts;
create policy "Admins and quiz creators delete attempts"
  on public.quiz_attempts for delete
  to authenticated
  using (
    private.is_admin()
    or (
      not private.is_read_only_mode()
      and exists (
        select 1 from public.shared_quizzes sq
        where sq.id = quiz_attempts.quiz_id and sq.created_by = (select auth.uid())
      )
    )
  );

-- Enable Realtime for Admin live monitoring (attempts/cheating alerts & user registrations)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'quiz_attempts'
  ) then
    alter publication supabase_realtime add table public.quiz_attempts;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'profiles'
  ) then
    alter publication supabase_realtime add table public.profiles;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'app_settings'
  ) then
    alter publication supabase_realtime add table public.app_settings;
  end if;
end $$;


-- ==================== Access, Schedule, Cheating & Server Controls (Merged Migration) ====================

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

-- 4. RPC: get_student_quiz(p_quiz_id text) Ã¢â‚¬â€ backward-compatible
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

-- 5. RPC: get_assigned_quizzes_for_student() Ã¢â‚¬â€ backward-compatible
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

-- 6. RPC: start_attempt(p_quiz_id text) Ã¢â‚¬â€ enforces access, schedule window, single attempt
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

-- 10. NEW RPC: get_attempt_state(p_attempt_id uuid) Ã¢â‚¬â€ safe state restoration after refresh/reopen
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

-- ==================== Results at End, Fullscreen & Admin-Allowed Retake ====================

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
--    Returns ONLY { saved: true, answered_count, total } â€” NO correct, NO correctAnswer, NO explanation!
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

-- 6. NEW RPC: get_attempt_review(p_attempt_id uuid) â€” strictly only when status = 'completed'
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

-- ============================================================================
-- Mentor Requests & Approval Flow
-- ============================================================================

create table if not exists public.mentor_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null,
  institution text,
  reason text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note text,
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_mentor_requests_one_pending
  on public.mentor_requests(user_id)
  where status = 'pending';

create index if not exists idx_mentor_requests_user_created
  on public.mentor_requests(user_id, created_at desc);

alter table public.mentor_requests enable row level security;

drop policy if exists "Users read own mentor requests or admin reads all" on public.mentor_requests;
create policy "Users read own mentor requests or admin reads all"
  on public.mentor_requests for select
  to authenticated
  using (user_id = (select auth.uid()) or private.is_admin());

drop policy if exists "Admins delete mentor requests" on public.mentor_requests;
create policy "Admins delete mentor requests"
  on public.mentor_requests for delete
  to authenticated
  using (private.is_admin());

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'mentor_requests'
  ) then
    alter publication supabase_realtime add table public.mentor_requests;
  end if;
end $$;

create or replace function public.request_mentor_access(
  p_full_name text,
  p_institution text,
  p_reason text
)
returns public.mentor_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_profile public.profiles%rowtype;
  v_name text;
  v_inst text;
  v_reason text;
  v_recent_count integer;
  v_row public.mentor_requests%rowtype;
begin
  if v_uid is null then
    raise exception 'NOT_ALLOWED: Authentication required';
  end if;
  if private.is_read_only_mode() and not private.is_admin() then
    raise exception 'READ_ONLY: Website is currently in Read-Only Mode';
  end if;
  select * into v_profile from public.profiles where id = v_uid;
  if v_profile.id is null or not v_profile.is_active or v_profile.is_restricted then
    raise exception 'ACCOUNT_RESTRICTED: Your account is deactivated or restricted';
  end if;
  v_email := lower(coalesce(nullif((select auth.jwt()) ->> 'email', ''), v_profile.email, ''));
  if exists (select 1 from public.restricted_emails where lower(email) = v_email) then
    raise exception 'ACCOUNT_RESTRICTED: Your email is restricted';
  end if;
  if v_profile.role in ('teacher', 'admin') then
    raise exception 'MENTOR_ALREADY_APPROVED: Your account already has mentor access';
  end if;
  if exists (select 1 from public.mentor_requests where user_id = v_uid and status = 'pending') then
    raise exception 'MENTOR_REQUEST_PENDING: You already have a pending mentor request';
  end if;
  v_name := trim(coalesce(p_full_name, ''));
  v_inst := trim(coalesce(p_institution, ''));
  v_reason := trim(coalesce(p_reason, ''));
  if char_length(v_name) < 2 or char_length(v_name) > 80
     or char_length(v_inst) > 120
     or char_length(v_reason) < 10 or char_length(v_reason) > 500 then
    raise exception 'INVALID_INPUT: Name (2-80), institution (max 120), and reason (10-500) are required';
  end if;
  select count(*) into v_recent_count
  from public.mentor_requests
  where user_id = v_uid and created_at >= now() - interval '24 hours';
  if v_recent_count >= 5 then
    raise exception 'TOO_MANY_REQUESTS: Too many mentor requests in the last 24 hours';
  end if;
  insert into public.mentor_requests (user_id, email, full_name, institution, reason, status)
  values (v_uid, v_email, v_name, nullif(v_inst, ''), v_reason, 'pending')
  returning * into v_row;
  return v_row;
end;
$$;

revoke all on function public.request_mentor_access(text, text, text) from public, anon;
grant execute on function public.request_mentor_access(text, text, text) to authenticated;

create or replace function public.get_my_mentor_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text := 'user';
  v_req public.mentor_requests%rowtype;
begin
  if v_uid is null then
    raise exception 'NOT_ALLOWED: Authentication required';
  end if;
  select coalesce(role, 'user') into v_role from public.profiles where id = v_uid;
  select * into v_req from public.mentor_requests where user_id = v_uid order by created_at desc limit 1;
  return jsonb_build_object(
    'role', coalesce(v_role, 'user'),
    'latest_request',
    case
      when v_req.id is null then null
      else jsonb_build_object(
        'id', v_req.id,
        'status', v_req.status,
        'full_name', v_req.full_name,
        'institution', v_req.institution,
        'reason', v_req.reason,
        'admin_note', v_req.admin_note,
        'decided_by', v_req.decided_by,
        'created_at', v_req.created_at,
        'decided_at', v_req.decided_at
      )
    end
  );
end;
$$;

revoke all on function public.get_my_mentor_status() from public, anon;
grant execute on function public.get_my_mentor_status() to authenticated;

create or replace function public.admin_decide_mentor_request(
  p_request_id uuid,
  p_approve boolean,
  p_note text default null
)
returns public.mentor_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.mentor_requests%rowtype;
  v_admin_email text;
begin
  if not private.is_admin() then
    raise exception 'NOT_ALLOWED: Only Super Admin can decide mentor requests';
  end if;
  select * into v_req from public.mentor_requests where id = p_request_id for update;
  if v_req.id is null then
    raise exception 'INVALID_INPUT: Mentor request not found';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'REQUEST_ALREADY_DECIDED: This mentor request has already been decided';
  end if;
  v_admin_email := lower(coalesce((select auth.jwt()) ->> 'email', 'admin'));
  if p_approve then
    update public.profiles
    set role = case when role = 'admin' then 'admin' else 'teacher' end
    where id = v_req.user_id;
  end if;
  update public.mentor_requests
  set
    status = case when p_approve then 'approved' else 'rejected' end,
    admin_note = nullif(trim(coalesce(p_note, '')), ''),
    decided_by = v_admin_email,
    decided_at = now()
  where id = p_request_id
  returning * into v_req;
  return v_req;
end;
$$;

revoke all on function public.admin_decide_mentor_request(uuid, boolean, text) from public, anon;
grant execute on function public.admin_decide_mentor_request(uuid, boolean, text) to authenticated;

create or replace function public.admin_revoke_mentor(p_user_id uuid)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
begin
  if not private.is_admin() then
    raise exception 'NOT_ALLOWED: Only Super Admin can revoke mentor access';
  end if;
  update public.profiles set role = 'user' where id = p_user_id and role = 'teacher' returning * into v_profile;
  if v_profile.id is null then
    select * into v_profile from public.profiles where id = p_user_id;
  end if;
  return v_profile;
end;
$$;

revoke all on function public.admin_revoke_mentor(uuid) from public, anon;
grant execute on function public.admin_revoke_mentor(uuid) to authenticated;
