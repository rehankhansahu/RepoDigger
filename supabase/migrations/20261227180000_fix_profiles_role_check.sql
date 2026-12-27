-- Ensure public.profiles.role allows 'user', 'teacher', and 'admin'
alter table public.profiles
  drop constraint if exists profiles_role_check;

alter table public.profiles
  add constraint profiles_role_check
  check (role in ('user', 'teacher', 'admin'));
