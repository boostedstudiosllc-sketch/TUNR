-- 166: feature switches. Admins turn whole features on and off from
-- Settings → Admin → Features, so TUNR can launch simple and switch things
-- on later. The list of features and what each one hides lives in
-- src/lib/featureRules.js; a feature with no row here is on.
--
-- Switching off hides a feature in the app. It doesn't delete anything:
-- members' posts, flicks, messages and points are all still there when it
-- comes back on.

create table if not exists public.feature_flags (
  id text primary key check (id ~ '^[a-z][a-z_]{1,39}$'),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
alter table public.feature_flags enable row level security;

-- Everyone (signed in or not) needs to know what's switched on.
drop policy if exists "everyone reads feature switches" on public.feature_flags;
create policy "everyone reads feature switches" on public.feature_flags for select to anon, authenticated using (true);
drop policy if exists "admins add feature switches" on public.feature_flags;
create policy "admins add feature switches" on public.feature_flags for insert to authenticated with check (public.is_admin());
drop policy if exists "admins flip feature switches" on public.feature_flags;
create policy "admins flip feature switches" on public.feature_flags for update to authenticated using (public.is_admin()) with check (public.is_admin());

revoke all on public.feature_flags from anon, authenticated;
grant select on public.feature_flags to anon, authenticated;
grant insert, update on public.feature_flags to authenticated;

-- Who flipped it and when, set by the database, not the phone.
create or replace function public.feature_flags_stamp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;
drop trigger if exists feature_flags_stamp on public.feature_flags;
create trigger feature_flags_stamp before insert or update on public.feature_flags
  for each row execute function public.feature_flags_stamp();

-- Every flip lands in the admin log (094).
drop trigger if exists log_admin_change on public.feature_flags;
create trigger log_admin_change after insert or update or delete on public.feature_flags
  for each row execute function public.log_admin_change();
