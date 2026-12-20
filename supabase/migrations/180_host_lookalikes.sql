-- 180: a verified host's name can't be borrowed with invisible characters.
--
-- 012 made the host reservation ignore case and spaces at the ends ("TORQ",
-- " torq "), because those read as the same name. But normalize_host only
-- trims ordinary spaces, so "torq" followed by a tab, a non-breaking space,
-- an ideographic space or a line break, or with a zero-width space in it,
-- still got past the check while reading as "torq" to everyone
-- (found by the randomized check in supabase/tests/host_lookalikes.test.sql).
--
-- The reservation now compares a stricter key: invisible characters dropped,
-- every kind of space read as one space, then trimmed and lower-cased.
-- normalize_host itself (and the unique index on verified_hosts built on it)
-- is left as it is, so nothing existing is rewritten or re-indexed; only new
-- meets posted under a look-alike of someone else's verified name are
-- refused ('host_reserved', as before).

create or replace function public.host_lookalike_key(p_host text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select lower(btrim(regexp_replace(
    regexp_replace(coalesce(p_host, ''), '[\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]', '', 'g'),
    '[\s\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+', ' ', 'g')));
$$;

-- 012's trigger, with the reservation on the stricter key.
create or replace function public.enforce_event_verification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.created_by is null then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if coalesce(current_setting('tunr.allow_verified_write', true), '') <> 'on' then
      new.verified := old.verified;
      new.host := old.host;
    end if;
    return new;
  end if;

  if exists (
    select 1 from public.verified_hosts vh
    where public.host_lookalike_key(vh.host) = public.host_lookalike_key(new.host)
      and vh.user_id is distinct from new.created_by
  ) then
    raise exception 'host_reserved' using errcode = 'P0001';
  end if;

  new.verified := exists (
    select 1 from public.verified_hosts vh
    where public.normalize_host(vh.host) = public.normalize_host(new.host)
      and vh.user_id = new.created_by
  );

  return new;
end;
$$;
