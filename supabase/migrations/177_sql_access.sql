-- SQL access: two holes in what the public API key can reach.
--
-- 1. The migration log. scripts/migrate.sh keeps public.schema_migrations,
--    the list of migrations already applied, and creates it itself, so no
--    migration ever turned row-level security on. Supabase gives anon and
--    authenticated full rights on new tables in public, so anyone with the
--    app's public key could add a row like '180_fix.sql' (that migration
--    would then be skipped forever, fix and all) or delete rows (old
--    migrations would run again). Now RLS is on and the API roles have no
--    rights on it; migrate.sh connects as the database owner, which isn't
--    affected.
--
-- 2. Helpers the rules use, callable as /rpc/ by anyone. They take any two
--    people (or any club member) and answer from tables the caller can't read:
--      blocked_between / blocked_either_way(a, b) → whether a and b blocked
--        each other, for any two people, even signed out;
--      restricted_on_event(author, meet) → whether the host restricted that
--        person, so a restricted member could ask about themselves (restricting
--        is meant to be unnoticed);
--      club_role(club, user) → anyone's role in a private club, signed out.
--    The rules (row-level policies and views) still need the full answer, so
--    each helper moves, unchanged, into the schema tunr_private, which the
--    API doesn't serve. Policies and views point at the function itself rather
--    than its name, so they follow it there. In public, a guarded helper of
--    the same name takes its place for everything that calls it by name:
--    the database's own functions (they run as the owner) get the full
--    answer; a direct call from the app only answers about the caller
--    themselves (blocks), or for the meet's host (restrictions), or for a
--    member of the club or a public club (club roles).
--
-- Future migrations that change one of these helpers should change the one
-- in tunr_private and leave the public guard alone.

-- ---------- 1. the migration log ----------
create table if not exists public.schema_migrations (
  version text primary key,
  applied_at timestamptz not null default now()
);
alter table public.schema_migrations enable row level security;
revoke all on table public.schema_migrations from public, anon, authenticated;

-- ---------- 2. the helpers ----------
create schema if not exists tunr_private;
revoke all on schema tunr_private from public;
grant usage on schema tunr_private to anon, authenticated, service_role;

do $$
declare
  f text;
begin
  foreach f in array array['blocked_between(uuid, uuid)', 'blocked_either_way(uuid, uuid)',
                           'restricted_on_event(uuid, uuid)', 'club_role(uuid, uuid)'] loop
    if to_regprocedure('tunr_private.' || f) is null then
      execute 'alter function public.' || f || ' set schema tunr_private';
    end if;
    -- The rules run as the visitor, so they need to be able to call it.
    execute 'grant execute on function tunr_private.' || f || ' to anon, authenticated, service_role';
  end loop;
end;
$$;

-- current_user is anon or authenticated only when the app calls the helper
-- directly (or a rule does, and the rules now use tunr_private's copy). Inside
-- the database's own security definer functions it's the owner.
create or replace function public.blocked_between(p_a uuid, p_b uuid)
returns boolean
language plpgsql
stable
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated')
     and auth.uid() is distinct from p_a and auth.uid() is distinct from p_b then
    raise exception 'not_allowed' using errcode = '42501', detail = 'Only your own blocks can be checked.';
  end if;
  return tunr_private.blocked_between(p_a, p_b);
end;
$$;

create or replace function public.blocked_either_way(p_a uuid, p_b uuid)
returns boolean
language plpgsql
stable
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated')
     and auth.uid() is distinct from p_a and auth.uid() is distinct from p_b then
    raise exception 'not_allowed' using errcode = '42501', detail = 'Only your own blocks can be checked.';
  end if;
  return tunr_private.blocked_either_way(p_a, p_b);
end;
$$;

create or replace function public.restricted_on_event(p_author uuid, p_event uuid)
returns boolean
language plpgsql
stable
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated')
     and not public.is_event_host(p_event) and not public.is_admin() then
    raise exception 'not_allowed' using errcode = '42501', detail = 'Only the meet''s hosts can check this.';
  end if;
  return tunr_private.restricted_on_event(p_author, p_event);
end;
$$;

create or replace function public.club_role(p_club uuid, p_user uuid default auth.uid())
returns text
language sql
stable
set search_path = public
as $$
  select case
    when current_user not in ('anon', 'authenticated')
      or p_user is not distinct from auth.uid()
      or public.is_admin()
      or coalesce(tunr_private.club_role(p_club, auth.uid()), '') in ('owner', 'admin', 'member')
      or exists (select 1 from public.clubs c where c.id = p_club and c.visibility = 'public')
    then tunr_private.club_role(p_club, p_user)
  end;
$$;

revoke execute on function public.blocked_between(uuid, uuid) from public;
revoke execute on function public.blocked_either_way(uuid, uuid) from public;
revoke execute on function public.restricted_on_event(uuid, uuid) from public;
revoke execute on function public.club_role(uuid, uuid) from public;
grant execute on function public.blocked_between(uuid, uuid) to anon, authenticated, service_role;
grant execute on function public.blocked_either_way(uuid, uuid) to anon, authenticated, service_role;
grant execute on function public.restricted_on_event(uuid, uuid) to anon, authenticated, service_role;
grant execute on function public.club_role(uuid, uuid) to anon, authenticated, service_role;
