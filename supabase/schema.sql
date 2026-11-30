-- ============================================================================
-- Repo Quiz Generator — Supabase PostgreSQL Schema & Row Level Security (RLS)
-- Run this entire script in your Supabase Project -> SQL Editor.
-- ============================================================================

-- 1. User Profiles Table (automatically populated on Google Sign-In)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  full_name text,
  avatar_url text,
  role text not null default 'user' check (role in ('user', 'admin')),
  is_active boolean not null default true,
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
  violation_reason text,
  violation_events jsonb not null default '[]'::jsonb,
  started_at timestamptz not null default now(),
  completed_at timestamptz
);

-- Helper function: checks whether the current signed-in user is an admin
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
      and is_active = true
      and is_restricted = false
  );
$$;

-- Trigger function: creates/updates public.profiles when a user signs in via Google OAuth
create or replace function public.handle_auth_user_upsert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_name text;
  v_avatar text;
  v_restricted boolean;
begin
  v_email := lower(coalesce(new.email, ''));
  v_name := coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(v_email, '@', 1));
  v_avatar := coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture', '');
  select exists (select 1 from public.restricted_emails where lower(email) = v_email) into v_restricted;

  insert into public.profiles (id, email, full_name, avatar_url, is_restricted, last_seen_at)
  values (new.id, v_email, v_name, v_avatar, coalesce(v_restricted, false), now())
  on conflict (id) do update set
    email = excluded.email,
    full_name = coalesce(nullif(excluded.full_name, ''), public.profiles.full_name),
    avatar_url = coalesce(nullif(excluded.avatar_url, ''), public.profiles.avatar_url),
    is_restricted = public.profiles.is_restricted or coalesce(v_restricted, false),
    last_seen_at = now();

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert or update on auth.users
  for each row execute function public.handle_auth_user_upsert();

-- Enable Row Level Security (RLS)
alter table public.profiles enable row level security;
alter table public.restricted_emails enable row level security;
alter table public.shared_quizzes enable row level security;
alter table public.quiz_attempts enable row level security;

-- Profiles Policies
drop policy if exists "Users read own profile or admin reads all" on public.profiles;
create policy "Users read own profile or admin reads all"
  on public.profiles for select
  using (auth.uid() = id or public.is_admin());

drop policy if exists "Users insert own profile" on public.profiles;
create policy "Users insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "Users update own profile or admin updates all" on public.profiles;
create policy "Users update own profile or admin updates all"
  on public.profiles for update
  using (auth.uid() = id or public.is_admin());

-- Restricted Emails Policies
drop policy if exists "Users check own email restriction or admin reads all" on public.restricted_emails;
create policy "Users check own email restriction or admin reads all"
  on public.restricted_emails for select
  using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')) or public.is_admin());

drop policy if exists "Admins manage restricted emails" on public.restricted_emails;
create policy "Admins manage restricted emails"
  on public.restricted_emails for all
  using (public.is_admin())
  with check (public.is_admin());

-- Shared Quizzes Policies
drop policy if exists "Authenticated active users read active shared quizzes" on public.shared_quizzes;
create policy "Authenticated active users read active shared quizzes"
  on public.shared_quizzes for select
  using (
    public.is_admin()
    or (
      is_active = true
      and auth.uid() is not null
      and exists (
        select 1 from public.profiles p
        where p.id = auth.uid() and p.is_active = true and p.is_restricted = false
      )
    )
  );

drop policy if exists "Admins manage shared quizzes" on public.shared_quizzes;
create policy "Admins manage shared quizzes"
  on public.shared_quizzes for all
  using (public.is_admin())
  with check (public.is_admin());

-- Quiz Attempts Policies
drop policy if exists "Students read own attempts and admins read all" on public.quiz_attempts;
create policy "Students read own attempts and admins read all"
  on public.quiz_attempts for select
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Students insert own attempts" on public.quiz_attempts;
create policy "Students insert own attempts"
  on public.quiz_attempts for insert
  with check (auth.uid() = user_id);

drop policy if exists "Students update own attempts" on public.quiz_attempts;
create policy "Students update own attempts"
  on public.quiz_attempts for update
  using (auth.uid() = user_id or public.is_admin());

-- Enable Realtime for Admin live monitoring (attempts/cheating alerts & user registrations)
alter publication supabase_realtime add table public.quiz_attempts;
alter publication supabase_realtime add table public.profiles;

-- ============================================================================
-- IMPORTANT: After your Admin account signs in with Google the first time,
-- run this SQL (replace with your Gmail) to grant Admin role in the database:
--
--   update public.profiles
--   set role = 'admin', is_active = true, is_restricted = false
--   where lower(email) = lower('YOUR_ADMIN_GMAIL@gmail.com');
-- ============================================================================
