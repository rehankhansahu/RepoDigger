-- ============================================================================
-- Migration: Create missing public.app_settings & private.is_read_only_mode()
-- Exact definitions from supabase/schema.sql, safe to re-run.
-- ============================================================================

create schema if not exists private;
grant usage on schema private to authenticated;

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

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'app_settings'
  ) then
    alter publication supabase_realtime add table public.app_settings;
  end if;
end $$;
