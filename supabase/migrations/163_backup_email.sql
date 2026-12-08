-- 163: a backup email, for getting back in when the sign-in email is lost.
--
-- A member adds a second email in Settings → Backup email. TUNR's server
-- (api/_routes/backup-email.js) emails a 6-digit code to it; typing the code
-- proves it's theirs. Then, from the sign-in screen, "Lost access to your
-- email?" (api/_routes/recover.js) emails a one-time sign-in link to the
-- backup address. Signed in, they can make the backup their sign-in email.
--
-- Members never read these tables directly: the codes stay on the server.
-- my_backup_email() tells the app what to show. Everything else is the
-- server's (service_role).

create table if not exists public.backup_emails (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text check (email is null or (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  verified_at timestamptz,
  pending_email text check (pending_email is null or (char_length(pending_email) <= 254 and pending_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  code_hash text,
  code_expires timestamptz,
  code_tries int not null default 0,
  updated_at timestamptz not null default now(),
  check ((email is null) = (verified_at is null))
);
-- One account per backup email, or a recovery link couldn't know where to go.
create unique index if not exists backup_emails_email_key on public.backup_emails (lower(email)) where email is not null;
alter table public.backup_emails enable row level security;
revoke all on public.backup_emails from public, anon, authenticated;

-- Sends counted for limits (codes and recovery links), by key.
create table if not exists public.recovery_sends (
  key text not null,
  at timestamptz not null default now()
);
create index if not exists recovery_sends_key_at on public.recovery_sends (key, at);
alter table public.recovery_sends enable row level security;
revoke all on public.recovery_sends from public, anon, authenticated;

-- True (and counted) if `key` has had fewer than p_max sends in p_minutes.
create or replace function public.recovery_take(p_key text, p_max int, p_minutes int)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.recovery_sends where at < now() - interval '1 day';
  if (select count(*) from public.recovery_sends where key = p_key and at > now() - make_interval(mins => p_minutes)) >= p_max then
    return false;
  end if;
  insert into public.recovery_sends (key) values (p_key);
  return true;
end;
$$;

-- Is this address already someone's sign-in email or backup?
create or replace function public.backup_email_used(p_email text, p_user uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when exists (select 1 from auth.users u where u.id = p_user and lower(u.email) = lower(p_email)) then 'same_as_login'
    when exists (select 1 from auth.users u where lower(u.email) = lower(p_email)) then 'in_use'
    when exists (select 1 from public.backup_emails b where lower(b.email) = lower(p_email) and b.user_id <> p_user) then 'in_use'
    else null
  end;
$$;

-- Start adding (or changing) a backup email: keep the code's hash for 15
-- minutes. The verified one, if any, stays until the new one is confirmed.
-- Status: ok | not_confirmed | bad_email | same_as_login | in_use | wait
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
  if char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('status', 'bad_email');
  end if;
  v_used := public.backup_email_used(v_email, p_user);
  if v_used is not null then
    return jsonb_build_object('status', v_used);
  end if;
  if not public.recovery_take('code:' || p_user::text, 5, 60) then
    return jsonb_build_object('status', 'wait');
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

-- Check the code. Five wrong tries and it has to be sent again.
-- Status: ok | no_code | expired | too_many_tries | bad_code (`left`) | in_use
create or replace function public.backup_email_verify(p_user uuid, p_code_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.backup_emails;
begin
  select * into r from public.backup_emails where user_id = p_user for update;
  if r.user_id is null or r.pending_email is null or r.code_hash is null then
    return jsonb_build_object('status', 'no_code');
  end if;
  if r.code_expires < now() then
    return jsonb_build_object('status', 'expired');
  end if;
  if r.code_tries >= 5 then
    return jsonb_build_object('status', 'too_many_tries');
  end if;
  if r.code_hash is distinct from p_code_hash then
    update public.backup_emails set code_tries = code_tries + 1, updated_at = now() where user_id = p_user;
    if r.code_tries + 1 >= 5 then
      return jsonb_build_object('status', 'too_many_tries');
    end if;
    return jsonb_build_object('status', 'bad_code', 'left', 5 - (r.code_tries + 1));
  end if;
  -- Taken while the code was out (someone signed up with it, or verified it first).
  if public.backup_email_used(r.pending_email, p_user) is not null then
    update public.backup_emails set pending_email = null, code_hash = null, code_expires = null, code_tries = 0 where user_id = p_user;
    return jsonb_build_object('status', 'in_use');
  end if;
  update public.backup_emails
    set email = r.pending_email, verified_at = now(),
        pending_email = null, code_hash = null, code_expires = null, code_tries = 0, updated_at = now()
    where user_id = p_user;
  perform public.notify(p_user, 'security', 'Backup email added',
    'You can get back into TUNR through ' || r.pending_email || ' if you lose your sign-in email.', null, null);
  return jsonb_build_object('status', 'ok', 'email', r.pending_email);
end;
$$;

-- Take the backup email off (and any code that's out).
create or replace function public.backup_email_remove(p_user uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.backup_emails where user_id = p_user;
$$;

-- The account a verified backup email belongs to, with its sign-in email.
create or replace function public.backup_email_owner(p_email text)
returns table (user_id uuid, login_email text, backup_email text)
language sql
stable
security definer
set search_path = public
as $$
  select b.user_id, u.email::text, b.email
  from public.backup_emails b
  join auth.users u on u.id = b.user_id
  where b.email is not null and lower(b.email) = lower(btrim(coalesce(p_email, '')));
$$;

-- What the app shows in Settings.
create or replace function public.my_backup_email()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when auth.uid() is null then null else coalesce(
    (select jsonb_build_object(
       'email', b.email,
       'verified_at', b.verified_at,
       'pending_email', case when b.code_expires > now() and b.code_tries < 5 then b.pending_email end)
     from public.backup_emails b where b.user_id = auth.uid()),
    jsonb_build_object('email', null, 'verified_at', null, 'pending_email', null)) end;
$$;

revoke execute on function public.recovery_take(text, int, int) from public, anon, authenticated;
revoke execute on function public.backup_email_used(text, uuid) from public, anon, authenticated;
revoke execute on function public.backup_email_start(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.backup_email_verify(uuid, text) from public, anon, authenticated;
revoke execute on function public.backup_email_remove(uuid) from public, anon, authenticated;
revoke execute on function public.backup_email_owner(text) from public, anon, authenticated;
grant execute on function public.recovery_take(text, int, int) to service_role;
grant execute on function public.backup_email_used(text, uuid) to service_role;
grant execute on function public.backup_email_start(uuid, text, text) to service_role;
grant execute on function public.backup_email_verify(uuid, text) to service_role;
grant execute on function public.backup_email_remove(uuid) to service_role;
grant execute on function public.backup_email_owner(text) to service_role;
revoke execute on function public.my_backup_email() from public, anon;
grant execute on function public.my_backup_email() to authenticated;
