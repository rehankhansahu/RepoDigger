-- ============================================================================
-- Mentor Approval Flow: mentor_requests table, RLS, RPCs, shared_quizzes lock, backfill
-- Safe to re-run (idempotent)
-- ============================================================================

-- 1. mentor_requests table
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

-- Add mentor_requests to supabase_realtime publication safely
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

-- 2. RPC: request_mentor_access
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

  if exists (
    select 1 from public.mentor_requests
    where user_id = v_uid and status = 'pending'
  ) then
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
  where user_id = v_uid
    and created_at >= now() - interval '24 hours';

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

-- 3. RPC: get_my_mentor_status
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

  select coalesce(role, 'user') into v_role
  from public.profiles
  where id = v_uid;

  select * into v_req
  from public.mentor_requests
  where user_id = v_uid
  order by created_at desc
  limit 1;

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

-- 4. RPC: admin_decide_mentor_request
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

  select * into v_req
  from public.mentor_requests
  where id = p_request_id
  for update;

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

-- 5. RPC: admin_revoke_mentor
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

  update public.profiles
  set role = 'user'
  where id = p_user_id
    and role = 'teacher'
  returning * into v_profile;

  if v_profile.id is null then
    select * into v_profile from public.profiles where id = p_user_id;
  end if;

  return v_profile;
end;
$$;

revoke all on function public.admin_revoke_mentor(uuid) from public, anon;
grant execute on function public.admin_revoke_mentor(uuid) to authenticated;

-- 6. Enforce mentor-only publishing on public.shared_quizzes (drop & recreate robustly)
do $$
declare
  r record;
begin
  for r in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'shared_quizzes'
  loop
    execute format('drop policy if exists %I on public.shared_quizzes', r.policyname);
  end loop;
end $$;

create policy "Creators and admins read shared quizzes"
  on public.shared_quizzes for select
  to authenticated
  using (
    private.is_admin()
    or created_by = (select auth.uid())
  );

create policy "Admins manage shared quizzes"
  on public.shared_quizzes for all
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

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

-- 7. Backfill existing quiz creators and teachers/admins
update public.profiles
set role = 'teacher'
where role = 'user'
  and id in (
    select distinct created_by
    from public.shared_quizzes
    where created_by is not null
  );

insert into public.mentor_requests (
  user_id,
  email,
  full_name,
  institution,
  reason,
  status,
  admin_note,
  decided_by,
  decided_at
)
select
  p.id,
  lower(p.email),
  coalesce(nullif(trim(p.full_name), ''), split_part(p.email, '@', 1)),
  null,
  'Existing mentor/admin access backfilled during approval migration.',
  'approved',
  'Existing mentor/admin account',
  'system backfill',
  now()
from public.profiles p
where p.role in ('teacher', 'admin')
  and not exists (
    select 1 from public.mentor_requests mr
    where mr.user_id = p.id and mr.status = 'approved'
  );
