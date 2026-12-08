-- 164: backup email (163) fixes from the security check.
--
-- 1. Limits held only one request at a time. recovery_take counted, then
--    added; two requests at once both saw room, so a burst of parallel
--    requests got past every limit (codes, recovery links). Each check now
--    takes a lock for its key first.
-- 2. "That email is already on another TUNR account" (in_use) answered
--    without counting, so any member could check address after address to
--    see who is on TUNR, including who uses an address as a backup. Asking
--    now counts toward the limit before that answer: 5 an hour, 10 a day.
-- 3. Many accounts could each send codes to one inbox. Now an address gets
--    at most 3 codes an hour and 5 a day, whoever asks (address_wait).
-- 4. The address shape let in strings the mailer reads differently
--    ("x<a@evil.com>" is stored as is but mailed to a@evil.com), so one inbox
--    could back up many accounts. Plain addresses only now: letters, digits
--    and . _ % + ' - before the @, a dotted domain after it, nothing else.
-- 5. Every email TUNR's server sends comes out of one daily budget (200),
--    because the Gmail sender is shared with Supabase's sign-up and password
--    emails: spending its daily quota would stop those too. Out of budget:
--    busy. The server's recovery route spends it too (api/_routes/recover.js).

-- ---------- 4. plain addresses only ----------
create or replace function public.backup_email_shape_ok(p text)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $$
  select p is not null
     and char_length(p) <= 254
     and p ~* '^[a-z0-9._%+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$';
$$;
revoke execute on function public.backup_email_shape_ok(text) from public, anon, authenticated;

alter table public.backup_emails drop constraint if exists backup_emails_email_shape;
alter table public.backup_emails add constraint backup_emails_email_shape
  check (email is null or public.backup_email_shape_ok(email)) not valid;
alter table public.backup_emails drop constraint if exists backup_emails_pending_shape;
alter table public.backup_emails add constraint backup_emails_pending_shape
  check (pending_email is null or public.backup_email_shape_ok(pending_email)) not valid;

-- ---------- 1. one check per key at a time ----------
-- The lock lasts until the caller's transaction ends (each server request is
-- one), so the next request for that key sees this one's send.
create or replace function public.recovery_take(p_key text, p_max int, p_minutes int)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtext('recovery:' || p_key));
  delete from public.recovery_sends where at < now() - interval '1 day';
  if (select count(*) from public.recovery_sends where key = p_key and at > now() - make_interval(mins => p_minutes)) >= p_max then
    return false;
  end if;
  insert into public.recovery_sends (key) values (p_key);
  return true;
end;
$$;

-- Room left under a limit, without counting a send.
create or replace function public.recovery_room(p_key text, p_max int, p_minutes int)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtext('recovery:' || p_key));
  return (select count(*) from public.recovery_sends where key = p_key and at > now() - make_interval(mins => p_minutes)) < p_max;
end;
$$;

-- ---------- 5. the daily email budget ----------
create or replace function public.mail_budget_take()
returns boolean
language sql
security definer
set search_path = public
as $$
  select public.recovery_take('mail', 200, 1440);
$$;

create or replace function public.mail_budget_left()
returns int
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtext('recovery:mail'));
  return greatest(0, 200 - (select count(*) from public.recovery_sends where key = 'mail' and at > now() - interval '1440 minutes'))::int;
end;
$$;

-- ---------- 2, 3, 4, 5 in starting a backup email ----------
-- Status: ok | not_confirmed | bad_email | same_as_login | wait | in_use |
--         address_wait | busy
create or replace function public.backup_email_start(p_user uuid, p_email text, p_code_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_used text;
begin
  if not public.email_confirmed(p_user) then
    return jsonb_build_object('status', 'not_confirmed');
  end if;
  if not public.backup_email_shape_ok(v_email) then
    return jsonb_build_object('status', 'bad_email');
  end if;
  -- Their own sign-in email: nothing to learn from that answer.
  if exists (select 1 from auth.users u where u.id = p_user and lower(u.email) = v_email) then
    return jsonb_build_object('status', 'same_as_login');
  end if;
  -- Counted before saying whether it's taken.
  if not public.recovery_room('code:' || p_user::text, 10, 1440)
     or not public.recovery_take('code:' || p_user::text, 5, 60) then
    return jsonb_build_object('status', 'wait');
  end if;
  v_used := public.backup_email_used(v_email, p_user);
  if v_used is not null then
    return jsonb_build_object('status', v_used);
  end if;
  if not public.recovery_room('code-to:' || v_email, 5, 1440)
     or not public.recovery_take('code-to:' || v_email, 3, 60) then
    return jsonb_build_object('status', 'address_wait');
  end if;
  if not public.mail_budget_take() then
    return jsonb_build_object('status', 'busy');
  end if;
  insert into public.backup_emails (user_id, pending_email, code_hash, code_expires, code_tries, updated_at)
  values (p_user, v_email, p_code_hash, now() + interval '15 minutes', 0, now())
  on conflict (user_id) do update
    set pending_email = excluded.pending_email,
        code_hash = excluded.code_hash,
        code_expires = excluded.code_expires,
        code_tries = 0,
        updated_at = now();
  return jsonb_build_object('status', 'ok', 'email', v_email);
end;
$$;

revoke execute on function public.recovery_take(text, int, int) from public, anon, authenticated;
revoke execute on function public.recovery_room(text, int, int) from public, anon, authenticated;
revoke execute on function public.mail_budget_take() from public, anon, authenticated;
revoke execute on function public.mail_budget_left() from public, anon, authenticated;
revoke execute on function public.backup_email_start(uuid, text, text) from public, anon, authenticated;
grant execute on function public.recovery_take(text, int, int) to service_role;
grant execute on function public.recovery_room(text, int, int) to service_role;
grant execute on function public.mail_budget_take() to service_role;
grant execute on function public.mail_budget_left() to service_role;
grant execute on function public.backup_email_start(uuid, text, text) to service_role;
