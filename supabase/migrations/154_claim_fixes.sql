-- Claim a meet (153): fixes from the security review. Tests:
-- supabase/tests/meet_claim_fixes.test.sql.
--
-- 1. A verified host's NAME isn't proof. verified_hosts.host is the TUNR
--    username the host had when they opened their invite (024), which anyone
--    can set to a meet's host text (e.g. "locals_crew") before redeeming an
--    invite for their own Instagram. 153 let that name claim every unowned
--    meet listed under it instantly. Now only the Instagram account proven by
--    the invite DM (verified_hosts.instagram_handle) claims instantly. A name
--    still reserves the meet from strangers, but its holder goes through the
--    code-in-bio check like anyone else.
-- 2. A blank host ("", "@") matched every verified host with no Instagram on
--    file, and two matches were picked at random (limit 1). Blank hosts match
--    nobody; two accounts on one Instagram both go to an admin.
-- 3. Handles stored as "@Some.Crew" didn't match, and a stored handle that
--    failed meet_claims' format check made the instant claim error.
-- 4. Meets that shouldn't change hands: private, cancelled, one-offs that are
--    over (their ratings would follow the claimant), and meets with ticket
--    sales (an owner whose account was deleted: buyers, scans and future
--    payouts would go to the claimant). Re-checked when an admin approves,
--    with hidden meets too.
-- 5. admin_meet_claims returned events.source_url as is; an owner can write
--    any text there, so a claimed meet could put a javascript: link in front
--    of admins. Only http(s) links come back now.

-- "@Some.Crew " → "some.crew"
create or replace function public.meet_host_key(p_text text)
returns text
language sql
immutable
as $$
  select lower(btrim(ltrim(btrim(coalesce(p_text, '')), '@')));
$$;

-- How p_uid may claim this meet, going only by who it's listed under:
--   instant        the one verified account whose Instagram is the meet's host text
--   code           a claim with a code in the Instagram bio, checked by an admin
--   host_reserved  listed under someone else's verified Instagram or name
create or replace function public.meet_claim_route(e public.events, p_uid uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_key text := public.meet_host_key(e.host);
  v_proven uuid[];
  v_named uuid[];
begin
  if v_key = '' then
    return 'code';
  end if;
  select coalesce(array_agg(distinct vh.user_id), '{}') into v_proven
    from public.verified_hosts vh
   where vh.user_id is not null and public.meet_host_key(vh.instagram_handle) = v_key;
  if cardinality(v_proven) = 1 then
    return case when v_proven[1] = p_uid then 'instant' else 'host_reserved' end;
  elsif cardinality(v_proven) > 1 then
    return case when coalesce(p_uid = any (v_proven), false) then 'code' else 'host_reserved' end;
  end if;
  select coalesce(array_agg(distinct vh.user_id), '{}') into v_named
    from public.verified_hosts vh
   where vh.user_id is not null and public.meet_host_key(vh.host) = v_key;
  if cardinality(v_named) > 0 and not coalesce(p_uid = any (v_named), false) then
    return 'host_reserved';
  end if;
  return 'code';
end;
$$;
revoke execute on function public.meet_claim_route(public.events, uuid) from public, anon, authenticated;

-- Why this meet can't be claimed by anyone right now (null: it can).
create or replace function public.meet_claim_block(e public.events)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when coalesce(e.hidden, false) then 'not_found'
    when e.created_by is not null then 'owned'
    when e.visibility <> 'public' then 'not_found'
    when e.cancelled_at is not null then 'cancelled'
    when (e.recurrence is null and coalesce(e.end_at, e.start_at) < now() - interval '1 day')
      or (e.recurrence is not null and e.recurrence_until < current_date - 1) then 'past'
    when exists (select 1 from public.ticket_types t where t.event_id = e.id)
      or exists (select 1 from public.ticket_orders o where o.event_id = e.id) then 'has_tickets'
  end;
$$;
revoke execute on function public.meet_claim_block(public.events) from public, anon, authenticated;

-- Kept for anything that still calls it: the one account that can claim it instantly.
create or replace function public.meet_verified_owner(e public.events)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select min(vh.user_id::text)::uuid from public.verified_hosts vh
   where vh.user_id is not null
     and public.meet_host_key(e.host) <> ''
     and public.meet_host_key(vh.instagram_handle) = public.meet_host_key(e.host)
  having count(distinct vh.user_id) = 1;
$$;
revoke execute on function public.meet_verified_owner(public.events) from public, anon, authenticated;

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
  v_block text;
  v_route text;
begin
  select * into e from public.events where id = p_event;
  if not found or coalesce(e.hidden, false) or (e.visibility <> 'public' and e.created_by is null) then
    return jsonb_build_object('claimable', false, 'reason', 'not_found');
  end if;
  select * into c from public.meet_claims where event_id = p_event and user_id = v_uid order by created_at desc limit 1;
  v_block := public.meet_claim_block(e);
  v_route := public.meet_claim_route(e, v_uid);
  return jsonb_build_object(
    'claimable', v_block is null and v_route <> 'host_reserved',
    'reason', coalesce(v_block, case when v_route = 'host_reserved' then 'host_reserved' end),
    'instant', v_uid is not null and v_block is null and v_route = 'instant',
    'suggested_instagram', case when public.meet_host_key(e.host) ~ '^[a-z0-9._]{1,30}$' then public.meet_host_key(e.host) end,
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
  v_block text;
  v_route text;
  v_key text;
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
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  v_block := public.meet_claim_block(e);
  if v_block is not null then
    return jsonb_build_object('status', v_block);
  end if;
  v_route := public.meet_claim_route(e, v_uid);
  if v_route = 'host_reserved' then
    return jsonb_build_object('status', 'host_reserved'); -- listed under another verified host
  end if;

  -- The verified owner of the Instagram it's listed under: no code needed.
  if v_route = 'instant' then
    v_key := public.meet_host_key(e.host);
    insert into public.meet_claims (event_id, user_id, instagram_handle, method, status, decided_at)
    values (p_event, v_uid, case when v_key ~ '^[a-z0-9._]{1,30}$' then v_key end, 'verified_host', 'approved', now());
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
      'source_url', case when e.source_url ~* '^https?://[^\s]+$' then e.source_url end,
      'owned', e.created_by is not null,
      'instagram_matches_host', c.instagram_handle is not null and c.instagram_handle = public.meet_host_key(e.host),
      'problem', case when c.status = 'pending' then public.meet_claim_block(e) end,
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
  v_block text;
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
  -- The meet may have changed since the claim was filed.
  v_block := public.meet_claim_block(e);
  if v_block is not null then
    return jsonb_build_object('status', v_block);
  end if;
  if public.meet_claim_route(e, c.user_id) = 'host_reserved' then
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
