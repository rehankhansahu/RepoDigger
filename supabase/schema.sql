-- ============================================================================
-- Repo Quiz Generator — Supabase PostgreSQL Schema & Row Level Security (RLS)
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

-- Shared Quizzes Policies
drop policy if exists "Authenticated active users read active shared quizzes" on public.shared_quizzes;
create policy "Authenticated active users read active shared quizzes"
  on public.shared_quizzes for select
  to authenticated
  using (
    private.is_admin()
    or (
      is_active = true
      and exists (
        select 1 from public.profiles p
        where p.id = (select auth.uid()) and p.is_active = true and p.is_restricted = false
      )
    )
  );

drop policy if exists "Admins manage shared quizzes" on public.shared_quizzes;
drop policy if exists "Admins and teachers manage shared quizzes" on public.shared_quizzes;
create policy "Admins and owners manage shared quizzes"
  on public.shared_quizzes for all
  to authenticated
  using (
    private.is_admin()
    or (
      not private.is_read_only_mode()
      and created_by = (select auth.uid())
      and exists (
        select 1 from public.profiles p
        where p.id = (select auth.uid()) and p.is_active = true and p.is_restricted = false
      )
    )
  )
  with check (
    private.is_admin()
    or (
      not private.is_read_only_mode()
      and created_by = (select auth.uid())
      and exists (
        select 1 from public.profiles p
        where p.id = (select auth.uid()) and p.is_active = true and p.is_restricted = false
      )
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
    (select auth.uid()) = user_id
    and (private.is_admin() or not private.is_read_only_mode())
  );

drop policy if exists "Students update own active attempts or admin updates" on public.quiz_attempts;
create policy "Students update own active attempts or admin updates"
  on public.quiz_attempts for update
  to authenticated
  using (
    private.is_admin()
    or (not private.is_read_only_mode() and (select auth.uid()) = user_id and status <> 'terminated_cheating')
  )
  with check (
    private.is_admin()
    or (not private.is_read_only_mode() and (select auth.uid()) = user_id)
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
