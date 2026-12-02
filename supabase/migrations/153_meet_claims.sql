-- Claim a meet, like claiming a business profile. Meets nobody owns on TUNR
-- (imported from Instagram, found online, or added by TUNR) can be claimed by
-- their real host, who then manages them: edit, co-hosts, tickets, lot
-- alerts, promotion.
--
-- It has to be verified:
--   * Instantly, if the claimant is already a verified host (011) for the
--     meet's host name or its Instagram handle.
--   * Otherwise with the same proof as host verification: TUNR gives a
--     one-time code, the claimant puts it in the bio of the Instagram account
--     that runs the meet, and an admin who can see both approves it.
-- A meet listed under another verified host's name can only be claimed by
-- that host. Nothing changes hands until it's verified.
--
--   start_meet_claim(event, instagram, note)   → claimed (instant) | pending + code
--   my_meet_claim(event)                       → can I claim it, and my claim's state
--   withdraw_meet_claim(event)
--   admin_meet_claims(status) / admin_decide_meet_claim(id, approve, note)

alter table public.events add column if not exists claimed_at timestamptz;

create table if not exists public.meet_claims (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  instagram_handle text check (instagram_handle is null or instagram_handle ~ '^[A-Za-z0-9._]{1,30}$'),
  method text not null check (method in ('verified_host', 'instagram_code')),
  code text not null default public.gen_verification_code(),
  note text check (char_length(note) <= 300),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  admin_note text check (char_length(admin_note) <= 300),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists meet_claims_one_open on public.meet_claims (event_id, user_id) where status = 'pending';
create index if not exists meet_claims_queue on public.meet_claims (status, created_at);
alter table public.meet_claims enable row level security;
revoke all on public.meet_claims from public, anon, authenticated;

-- The verified host (if any) whose name or Instagram this meet is listed under.
create or replace function public.meet_verified_owner(e public.events)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select vh.user_id from public.verified_hosts vh
   where vh.user_id is not null
     and (public.normalize_host(vh.host) = public.normalize_host(ltrim(e.host, '@'))
          or lower(coalesce(vh.instagram_handle, '')) = lower(ltrim(btrim(e.host), '@')))
   limit 1;
$$;
revoke execute on function public.meet_verified_owner(public.events) from public, anon, authenticated;

-- Hands the meet over (the host name stays; the badge follows verified_hosts).
create or replace function public.transfer_claimed_meet(p_event uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- The owner guard (029) only lets a meet change hands with these set.
  perform set_config('tunr.allow_verified_write', 'on', true);
  perform set_config('tunr.allow_handover', 'on', true);
  update public.events e
     set created_by = p_user,
         claimed_at = now(),
         verified = exists (select 1 from public.verified_hosts vh
                             where vh.user_id = p_user and public.normalize_host(vh.host) = public.normalize_host(e.host))
   where e.id = p_event;
  perform set_config('tunr.allow_verified_write', 'off', true);
  perform set_config('tunr.allow_handover', 'off', true);
end;
$$;
revoke execute on function public.transfer_claimed_meet(uuid, uuid) from public, anon, authenticated;

create or replace function public.my_meet_claim(p_event uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  e public.events;
  c public.meet_claims;
  v_owner uuid;
begin
  select * into e from public.events where id = p_event;
  if not found or coalesce(e.hidden, false) then
    return jsonb_build_object('claimable', false, 'reason', 'not_found');
  end if;
  select * into c from public.meet_claims where event_id = p_event and user_id = v_uid order by created_at desc limit 1;
  v_owner := public.meet_verified_owner(e);
  return jsonb_build_object(
    'claimable', e.created_by is null and (v_owner is null or v_owner = v_uid),
    'reason', case when e.created_by is not null then 'owned' when v_owner is not null and v_owner is distinct from v_uid then 'host_reserved' end,
    'instant', v_uid is not null and v_owner = v_uid,
    'suggested_instagram', case when ltrim(btrim(e.host), '@') ~ '^[A-Za-z0-9._]{1,30}$' then ltrim(btrim(e.host), '@') end,
    'claim', case when c.id is null then null else jsonb_build_object(
      'status', c.status, 'code', case when c.status = 'pending' then c.code end, 'instagram', c.instagram_handle,
      'admin_note', c.admin_note, 'created_at', c.created_at) end);
end;
$$;
revoke execute on function public.my_meet_claim(uuid) from public, anon;
grant execute on function public.my_meet_claim(uuid) to authenticated;

create or replace function public.start_meet_claim(p_event uuid, p_instagram text default null, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  e public.events;
  c public.meet_claims;
  v_owner uuid;
  v_handle text := nullif(lower(ltrim(btrim(coalesce(p_instagram, '')), '@')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  if not public.email_confirmed(v_uid) then
    return jsonb_build_object('status', 'unconfirmed');
  end if;
  select * into e from public.events where id = p_event for update;
  if not found or coalesce(e.hidden, false) then
    return jsonb_build_object('status', 'not_found');
  end if;
  if e.created_by is not null then
    return jsonb_build_object('status', 'owned'); -- already has a host on TUNR
  end if;
  v_owner := public.meet_verified_owner(e);
  if v_owner is not null and v_owner <> v_uid then
    return jsonb_build_object('status', 'host_reserved'); -- listed under another verified host
  end if;

  -- Already a verified host for this name: no code needed.
  if v_owner = v_uid then
    insert into public.meet_claims (event_id, user_id, instagram_handle, method, status, decided_at)
    values (p_event, v_uid, (select instagram_handle from public.verified_hosts where user_id = v_uid limit 1), 'verified_host', 'approved', now());
    perform public.transfer_claimed_meet(p_event, v_uid);
    update public.meet_claims set status = 'rejected', admin_note = 'The verified host claimed it.', decided_at = now()
     where event_id = p_event and status = 'pending' and user_id <> v_uid;
    return jsonb_build_object('status', 'claimed');
  end if;

  if v_handle is null or v_handle !~ '^[a-z0-9._]{1,30}$' then
    return jsonb_build_object('status', 'bad_instagram');
  end if;
  if char_length(coalesce(v_note, '')) > 300 then
    return jsonb_build_object('status', 'bad_note');
  end if;
  select * into c from public.meet_claims where event_id = p_event and user_id = v_uid and status = 'pending';
  if found then
    update public.meet_claims set instagram_handle = v_handle, note = public.clean_words(v_note) where id = c.id returning * into c;
    return jsonb_build_object('status', 'pending', 'code', c.code, 'instagram', c.instagram_handle);
  end if;
  if (select count(*) from public.meet_claims where user_id = v_uid and status = 'pending') >= 5
     or (select count(*) from public.meet_claims where user_id = v_uid and created_at > now() - interval '1 day') >= 10 then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  insert into public.meet_claims (event_id, user_id, instagram_handle, method, note)
  values (p_event, v_uid, v_handle, 'instagram_code', public.clean_words(v_note))
  returning * into c;
  perform public.notify_admins('meet_claim', left('🏁 Meet claim to check: ' || e.title, 120),
    '@' || v_handle || ' says they host it. Check the code in their Instagram bio: Settings → Admin → Meet claims.',
    'meet-claim:' || c.id);
  return jsonb_build_object('status', 'pending', 'code', c.code, 'instagram', c.instagram_handle);
end;
$$;
revoke execute on function public.start_meet_claim(uuid, text, text) from public, anon;
grant execute on function public.start_meet_claim(uuid, text, text) to authenticated;

create or replace function public.withdraw_meet_claim(p_event uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.meet_claims set status = 'withdrawn', decided_at = now()
   where event_id = p_event and user_id = auth.uid() and status = 'pending';
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function public.withdraw_meet_claim(uuid) from public, anon;
grant execute on function public.withdraw_meet_claim(uuid) to authenticated;

-- ---------- admins ----------
create or replace function public.admin_meet_claims(p_status text default 'pending')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admins_only';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'status', c.status, 'method', c.method, 'code', c.code, 'instagram', c.instagram_handle, 'note', c.note,
      'admin_note', c.admin_note, 'created_at', c.created_at, 'decided_at', c.decided_at,
      'claimant', p.username, 'claimant_id', c.user_id,
      'claimant_verified_hosts', (select jsonb_agg(vh.host) from public.verified_hosts vh where vh.user_id = c.user_id),
      'event_id', e.id, 'event_title', e.title, 'event_host', e.host, 'start_at', e.start_at, 'recurrence', e.recurrence,
      'source_url', e.source_url, 'owned', e.created_by is not null,
      'other_claims', (select count(*) from public.meet_claims o where o.event_id = c.event_id and o.status = 'pending' and o.id <> c.id))
      order by c.created_at)
      from public.meet_claims c
      join public.events e on e.id = c.event_id
      left join public.profiles p on p.id = c.user_id
     where c.status = coalesce(p_status, c.status)), '[]'::jsonb);
end;
$$;
revoke execute on function public.admin_meet_claims(text) from public, anon;
grant execute on function public.admin_meet_claims(text) to authenticated;

create or replace function public.admin_decide_meet_claim(p_id uuid, p_approve boolean, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.meet_claims;
  e public.events;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  o record;
begin
  if not public.is_admin() then
    raise exception 'admins_only';
  end if;
  select * into c from public.meet_claims where id = p_id for update;
  if not found or c.status <> 'pending' then
    return jsonb_build_object('status', 'not_pending');
  end if;
  select * into e from public.events where id = c.event_id for update;
  if char_length(coalesce(v_note, '')) > 300 then
    return jsonb_build_object('status', 'bad_note');
  end if;
  if not coalesce(p_approve, false) then
    if v_note is null then
      return jsonb_build_object('status', 'note_needed');
    end if;
    update public.meet_claims set status = 'rejected', admin_note = v_note, decided_by = auth.uid(), decided_at = now() where id = p_id;
    perform public.notify(c.user_id, 'meet_claim', left('Your claim for ' || e.title || ' wasn''t approved', 120), v_note,
      'meet:' || e.id, 'meet-claim-decided:' || c.id);
    return jsonb_build_object('status', 'ok');
  end if;
  if e.created_by is not null then
    return jsonb_build_object('status', 'owned');
  end if;
  if public.meet_verified_owner(e) is not null and public.meet_verified_owner(e) <> c.user_id then
    return jsonb_build_object('status', 'host_reserved');
  end if;
  update public.meet_claims set status = 'approved', admin_note = v_note, decided_by = auth.uid(), decided_at = now() where id = p_id;
  perform public.transfer_claimed_meet(e.id, c.user_id);
  perform public.notify(c.user_id, 'meet_claim', left('✅ You now manage ' || e.title, 120),
    'Your claim was verified. Edit it, add co-hosts, sell tickets and send lot alerts from the meet.', 'meet:' || e.id,
    'meet-claim-decided:' || c.id);
  -- Anyone else waiting on the same meet is told.
  for o in select * from public.meet_claims where event_id = e.id and status = 'pending' and id <> p_id loop
    update public.meet_claims set status = 'rejected', admin_note = 'Another claim was verified.', decided_by = auth.uid(), decided_at = now() where id = o.id;
    perform public.notify(o.user_id, 'meet_claim', left('Your claim for ' || e.title || ' wasn''t approved', 120),
      'Another claim for this meet was verified. If you think that''s wrong, report the meet.', 'meet:' || e.id, 'meet-claim-decided:' || o.id);
  end loop;
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function public.admin_decide_meet_claim(uuid, boolean, text) from public, anon;
grant execute on function public.admin_decide_meet_claim(uuid, boolean, text) to authenticated;
