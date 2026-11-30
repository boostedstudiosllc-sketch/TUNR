-- Fixes from the security review of 147-150 (already live):
--
--   * Recaps name nobody. The car list carried each car's photo link, and a
--     car photo's link has its owner's account id in it (vehicle-photos/<id>/),
--     so anyone signed in could read off exactly who checked in where. Cars
--     are now make and model only, like the attendee list (016). Members
--     hidden from leaderboards, and anyone blocked either way, aren't listed
--     or counted by make (still in the total); photos by someone blocked
--     either way aren't shown.
--   * Meet photos (in the gallery, the recap and its share card) must be a
--     TUNR upload from the poster's own folder. Any link was accepted, so a
--     member could put a tracking pixel or an unmoderated image from another
--     site in front of everyone who opened the recap.
--   * Host reputation can't be borrowed or bombed through a shared host name.
--     Anyone can post a meet under a host name nobody has verified, so pooling
--     every meet with that name let a copycat pull down a real host's rating
--     (and get them flagged to admins), or show the real host's rating on
--     their own meet. host_reputation(host, event) now counts the meets with
--     that name by the same account as that meet (imported listings, which
--     have no account, together). By name alone (the host's profile): a
--     verified host's own meets; an unverified name is still everyone's.
--   * A rating only counts while the check-in behind it does: a check-in
--     TUNR voided (fake GPS, say) takes its rating with it.
--   * Lot alerts: not from a meet TUNR took down or the host cancelled, not
--     from a co-host who hasn't confirmed their email, never to someone
--     blocked either way with the sender, and a taken-down meet shows none.
--   * The daily job: the recap step finds yesterday's check-ins with an index
--     instead of reading every check-in, and the Thursday digest looks up
--     this week's new shops once instead of once per member and checks a box
--     around each member before working out distances (about half the time:
--     20,000 members took 7.5s locally, close to the API's 8s limit; now 3.5s).

create index if not exists meet_checkins_occurrence_idx on public.meet_checkins (occurrence);

-- ---------- recaps: cars, never who ----------
create or replace function public.meet_recap(p_event uuid, p_day date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  e public.events;
  v_day date := p_day;
  v_count int;
  v_mine boolean;
  v_season jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  select * into e from public.events where id = p_event;
  if not found or coalesce(e.hidden, false) or not public.can_access_event(p_event) then
    return jsonb_build_object('status', 'not_found');
  end if;
  if v_day is null then
    select c.occurrence into v_day from public.meet_checkins c
     where c.event_id = p_event and c.voided_at is null and c.occurrence < public.atl_today() and c.occurrence > public.atl_today() - 30
     group by c.occurrence having count(*) >= 3
     order by c.occurrence desc limit 1;
  end if;
  -- Only days that are over, and not too long ago.
  if v_day is null or v_day >= public.atl_today() or v_day < public.atl_today() - 60 then
    return jsonb_build_object('status', 'no_recap');
  end if;
  select count(*) into v_count from public.meet_checkins where event_id = p_event and occurrence = v_day and voided_at is null;
  if v_count < 3 then
    return jsonb_build_object('status', 'no_recap');
  end if;
  v_mine := exists (select 1 from public.meet_checkins where event_id = p_event and occurrence = v_day and user_id = v_uid and voided_at is null);
  v_season := public.season_leaderboard();

  return jsonb_build_object(
    'status', 'ok',
    'event_id', e.id, 'title', e.title, 'day', v_day, 'location', e.location, 'city', e.city,
    'flyer_url', coalesce(e.flyer_url, e.photo_url),
    'checkins', v_count,
    'going', (select count(*) from public.rsvps where event_id = p_event and status = 'going'),
    -- Each listed member's main car: makes counted, and make + model listed.
    -- No year, no photo (its link has the owner's id), no one hidden from
    -- leaderboards, no one blocked either way.
    'makes', coalesce((
      select jsonb_agg(jsonb_build_object('make', make, 'count', n) order by n desc, make)
        from (select v.make, count(*) as n
                from public.meet_checkins c
                cross join lateral (select make from public.vehicles where owner_id = c.user_id order by is_primary desc nulls last, created_at limit 1) v
               where c.event_id = p_event and c.occurrence = v_day and c.voided_at is null and v.make is not null
                 and public.recap_lists_member(c.user_id, v_uid)
               group by v.make order by n desc limit 8) m), '[]'::jsonb),
    'cars', coalesce((
      select jsonb_agg(jsonb_build_object('make', v.make, 'model', v.model) order by v.make, v.model)
        from (select v2.make, v2.model from public.meet_checkins c
                cross join lateral (select make, model from public.vehicles where owner_id = c.user_id order by is_primary desc nulls last, created_at limit 1) v2
               where c.event_id = p_event and c.occurrence = v_day and c.voided_at is null
                 and public.recap_lists_member(c.user_id, v_uid)
               limit 40) v), '[]'::jsonb),
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object('url', p.photo_url, 'caption', p.caption) order by p.created_at)
        from (select * from public.meet_photos mp
               where mp.event_id = p_event
                 and mp.created_at >= (v_day::timestamp at time zone 'America/New_York') - interval '6 hours'
                 and mp.created_at < ((v_day + 2)::timestamp at time zone 'America/New_York')
                 and not public.blocked_either_way(mp.user_id, v_uid)
               order by mp.created_at limit 12) p), '[]'::jsonb),
    'you_were_there', v_mine,
    'season', case when v_season is null then null else jsonb_build_object(
      'name', v_season -> 'season' ->> 'name', 'rank', v_season -> 'me' -> 'rank', 'checkins', v_season -> 'me' -> 'checkins',
      'days_left', v_season -> 'season' -> 'days_left') end);
end;
$$;
revoke execute on function public.meet_recap(uuid, date) from public, anon;
grant execute on function public.meet_recap(uuid, date) to authenticated;

-- Whether a checked-in member's car shows in a recap for this viewer.
create or replace function public.recap_lists_member(p_member uuid, p_viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_member = p_viewer
      or (not coalesce((select p.hide_from_leaderboards from public.profiles p where p.id = p_member), false)
          and not public.blocked_either_way(p_member, p_viewer));
$$;
revoke execute on function public.recap_lists_member(uuid, uuid) from public, anon, authenticated;

-- ---------- meet photos: TUNR uploads only ----------
create or replace function public.meet_photo_url_ok(p_url text, p_user uuid)
returns boolean
language sql
immutable
as $$
  select char_length(p_url) <= 500
     and p_url ~ ('^(https://[a-z0-9]{20}\.supabase\.co|http://(127\.0\.0\.1|localhost):[0-9]+)/storage/v1/object/public/meet-photos/'
                  || p_user::text || '/[A-Za-z0-9._-]+$');
$$;

create or replace function public.check_meet_photo_url()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Members only; imports and the SQL editor (no uid) are trusted.
  if auth.uid() is not null and not public.meet_photo_url_ok(new.photo_url, new.user_id) then
    raise exception 'bad_photo_url' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists meet_photo_url_check on public.meet_photos;
create trigger meet_photo_url_check before insert or update of photo_url, user_id on public.meet_photos
  for each row execute function public.check_meet_photo_url();

-- ---------- host reputation: per host, not per name ----------
-- Which meets count toward a host's reputation, with the meet's ratings
-- that still have a valid check-in behind them.
drop function if exists public.host_reputation(text);
create or replace function public.host_reputation(p_host text, p_event uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_name text := public.normalize_host(p_host);
  v_by_event boolean := false;
  v_creator uuid;
  v_owner uuid;
  v_verified boolean;
begin
  if p_event is not null then
    select public.normalize_host(e.host), e.created_by into v_name, v_creator
      from public.events e where e.id = p_event and public.can_access_event(e.id);
    v_by_event := found;
    if not found then
      v_name := public.normalize_host(p_host);
    end if;
  end if;
  if not v_by_event then
    select vh.user_id into v_owner from public.verified_hosts vh where public.normalize_host(vh.host) = v_name;
    v_verified := found and v_owner is not null;
  end if;
  return (
    select jsonb_build_object(
      'ratings', count(*),
      'percent', case when count(*) > 0 then round(100.0 * count(*) filter (where r.score > 0) / count(*))::int end,
      'shown', count(*) >= 5,
      'meets_rated', count(distinct (r.event_id, r.occurrence)),
      'shut_down', count(*) filter (where r.reason = 'shut_down'),
      'reckless', count(*) filter (where r.reason = 'reckless'))
      from public.meet_ratings r
      join public.events e on e.id = r.event_id
     where v_name <> ''
       and public.normalize_host(e.host) = v_name
       and r.created_at > now() - interval '12 months'
       and exists (select 1 from public.meet_checkins c
                    where c.user_id = r.user_id and c.event_id = r.event_id and c.occurrence = r.occurrence and c.voided_at is null)
       and case when v_by_event then e.created_by is not distinct from v_creator
                when v_verified then e.created_by = v_owner
                else true end);
end;
$$;
revoke execute on function public.host_reputation(text, uuid) from public;
grant execute on function public.host_reputation(text, uuid) to anon, authenticated;

create or replace function public.rate_meet(p_event uuid, p_score integer, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_day date;
  e public.events;
  r record;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  if not public.email_confirmed(v_uid) then
    return jsonb_build_object('status', 'unconfirmed');
  end if;
  if p_score not in (-1, 1) or (p_reason is not null and p_reason not in ('empty', 'shut_down', 'reckless', 'wrong_info', 'other')) then
    return jsonb_build_object('status', 'bad_rating');
  end if;
  select * into e from public.events where id = p_event;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if e.created_by = v_uid or public.is_event_host(p_event) then
    return jsonb_build_object('status', 'own_meet');
  end if;
  v_day := public.rateable_day(p_event, v_uid);
  if v_day is null then
    return jsonb_build_object('status', 'not_there'); -- check in first; ratings close 3 days after
  end if;
  insert into public.meet_ratings (user_id, event_id, occurrence, score, reason)
  values (v_uid, p_event, v_day, p_score, case when p_score < 0 then p_reason end)
  on conflict (user_id, event_id, occurrence) do update set score = excluded.score, reason = excluded.reason, created_at = now();

  -- A host whose meets keep disappointing: tell admins (once a month). This
  -- meet's host only, not everyone who's used the name.
  select * into r from public.host_reputation(e.host, e.id) x(j), lateral (select (j ->> 'ratings')::int as n, (j ->> 'percent')::int as pct) y;
  if r.n >= 10 and r.pct < 60 then
    perform public.notify_admins('host_reputation', left('👎 Low-rated host: ' || e.host, 120),
      r.pct || '% 👍 from ' || r.n || ' ratings in 12 months. Check their meets in Settings → Admin.',
      'host-rep:' || public.normalize_host(e.host) || ':' || coalesce(e.created_by::text, 'listing') || ':' || to_char(now(), 'YYYYMM'));
  end if;
  return jsonb_build_object('status', 'ok', 'day', v_day);
end;
$$;
revoke execute on function public.rate_meet(uuid, integer, text) from public, anon;
grant execute on function public.rate_meet(uuid, integer, text) to authenticated;

-- ---------- lot alerts ----------
create or replace function public.send_lot_alert(p_event uuid, p_kind text, p_message text default null,
  p_place text default null, p_lat double precision default null, p_lng double precision default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  e public.events;
  w record;
  v_msg text := nullif(btrim(coalesce(p_message, '')), '');
  v_place text := nullif(btrim(coalesce(p_place, '')), '');
  v_title text;
  v_body text;
  v_link text;
  a public.lot_alerts;
  u record;
  v_n int := 0;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  select * into e from public.events where id = p_event;
  if not found or not public.is_event_host(p_event) then
    return jsonb_build_object('status', 'not_host');
  end if;
  if coalesce(e.hidden, false) or e.cancelled_at is not null then
    return jsonb_build_object('status', 'not_found'); -- taken down or cancelled
  end if;
  if not public.email_confirmed(v_uid) then
    return jsonb_build_object('status', 'unconfirmed');
  end if;
  select * into w from public.meet_window(p_event);
  if w.occurrence is null then
    return jsonb_build_object('status', 'not_happening'); -- only while the meet is on
  end if;
  if p_kind is null or p_kind not in ('police', 'move', 'ending', 'custom') then
    return jsonb_build_object('status', 'bad_kind');
  end if;
  if p_kind = 'custom' and (v_msg is null or char_length(v_msg) > 140) then
    return jsonb_build_object('status', 'bad_message');
  end if;
  if char_length(coalesce(v_msg, '')) > 140 then
    return jsonb_build_object('status', 'bad_message');
  end if;
  if p_kind = 'move' and (v_place is null or char_length(v_place) > 120) then
    return jsonb_build_object('status', 'bad_place');
  end if;
  if char_length(coalesce(v_place, '')) > 120 then
    return jsonb_build_object('status', 'bad_place');
  end if;
  if (p_lat is null) <> (p_lng is null) or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    return jsonb_build_object('status', 'bad_place');
  end if;
  -- One at a time per meet, so two hosts tapping at once don't both send.
  perform pg_advisory_xact_lock(hashtext('tunr_lot_alert:' || p_event::text));
  if exists (select 1 from public.lot_alerts where event_id = p_event and created_at > now() - interval '3 minutes') then
    return jsonb_build_object('status', 'too_soon');
  end if;
  if (select count(*) from public.lot_alerts where event_id = p_event and occurrence = w.occurrence) >= 8 then
    return jsonb_build_object('status', 'too_many');
  end if;
  v_msg := public.clean_words(v_msg);
  v_place := public.clean_words(v_place);
  v_title := case p_kind
    when 'police' then '🚨 ' || left(e.title, 60) || ': police are here'
    when 'move' then '📍 ' || left(e.title, 60) || ' is moving'
    when 'ending' then '🏁 ' || left(e.title, 60) || ' is wrapping up'
    else '📣 ' || left(e.title, 60) end;
  v_body := case p_kind
    when 'police' then 'Leave calmly and quietly. No burnouts, no revving. ' || coalesce(v_msg, '')
    when 'move' then 'New spot: ' || v_place || '. ' || coalesce(v_msg, 'Drive there at legal speeds.')
    when 'ending' then 'Thanks for coming. Leave quietly so we can keep this spot. ' || coalesce(v_msg, '')
    else v_msg end;
  v_link := 'meet:' || p_event;
  insert into public.lot_alerts (event_id, occurrence, kind, message, place, lat, lng, sent_by)
  values (p_event, w.occurrence, p_kind, v_msg, v_place, p_lat, p_lng, v_uid)
  returning * into a;
  -- Everyone checked in today, and everyone going (they may be on the way),
  -- except anyone blocked either way with the sender.
  for u in
    select user_id from public.meet_checkins where event_id = p_event and occurrence = w.occurrence and voided_at is null
    union
    select user_id from public.rsvps where event_id = p_event and status = 'going'
  loop
    continue when u.user_id = v_uid or public.blocked_either_way(u.user_id, v_uid);
    perform public.notify(u.user_id, 'lot_alert', v_title, btrim(v_body), v_link, 'lot:' || a.id);
    v_n := v_n + 1;
  end loop;
  update public.lot_alerts set recipients = v_n where id = a.id;
  return jsonb_build_object('status', 'ok', 'sent', v_n);
end;
$$;
revoke execute on function public.send_lot_alert(uuid, text, text, text, double precision, double precision) from public, anon;
grant execute on function public.send_lot_alert(uuid, text, text, text, double precision, double precision) to authenticated;

create or replace function public.meet_lot_alerts(p_event uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'message', a.message, 'place', a.place,
           'lat', a.lat, 'lng', a.lng, 'at', a.created_at,
           'recipients', case when public.is_event_host(p_event) then a.recipients end)
           order by a.created_at desc), '[]'::jsonb)
    from public.lot_alerts a
   where a.event_id = p_event and a.created_at > now() - interval '12 hours'
     and public.can_access_event(p_event) and not public.event_is_hidden(p_event);
$$;
grant execute on function public.meet_lot_alerts(uuid) to anon, authenticated;

-- ---------- the weekly digest, cheaper ----------
create or replace function public.send_weekly_digests(p_force boolean default false)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := public.atl_today();
  v_fri date := v_today + 1;
  v_key text;
  v_season text;
  m record;
  v_meets int;
  v_shops int;
  v_shop_name text;
  v_rank int;
  v_n int;
  v_body text;
  v_dlat double precision;
  v_dlng double precision;
  v_sent int := 0;
begin
  if extract(isodow from v_today) <> 4 and not coalesce(p_force, false) then
    return 0; -- Thursdays only
  end if;
  v_key := (select key from public.season_of(v_today));
  v_season := (select name from public.season_of(v_today));

  -- This weekend's public meets (Friday to Sunday), once.
  create temp table if not exists digest_meets (id uuid, lat double precision, lng double precision) on commit drop;
  truncate digest_meets;
  insert into digest_meets
  select e.id, e.lat, e.lng from public.events e
   where not coalesce(e.hidden, false) and e.cancelled_at is null and e.visibility = 'public'
     and (public.meet_on_day(e, v_fri) or public.meet_on_day(e, v_fri + 1) or public.meet_on_day(e, v_fri + 2));

  -- Shops that went live this week, once (not once per member).
  create temp table if not exists digest_shops (name text, makes text[]) on commit drop;
  truncate digest_shops;
  insert into digest_shops
  select s.name, array(select lower(k) from unnest(s.makes) k) from public.local_shops s
   where s.verified_at > now() - interval '7 days' and public.local_shop_live(s);

  create temp table if not exists digest_ranks (user_id uuid primary key, rank int, checkins int) on commit drop;
  truncate digest_ranks;
  insert into digest_ranks select r.user_id, r.rank, r.checkins from public.season_ranking(v_key) r;

  for m in
    select p.id as user_id, a.lat, a.lng, greatest(coalesce(a.radius_miles, 25), 25) as radius,
           (select v.make from public.vehicles v where v.owner_id = p.id order by v.is_primary desc nulls last, v.created_at limit 1) as make
      from public.profiles p
      join public.member_activity act on act.user_id = p.id and act.last_seen_at > now() - interval '60 days'
      left join public.alert_settings a on a.user_id = p.id
     where coalesce(a.digest, true) and public.email_confirmed(p.id)
  loop
    if m.lat is not null and m.lng is not null then
      -- A box around them first (cheap), then the real distance.
      v_dlat := m.radius / 69.0;
      v_dlng := m.radius / (69.0 * greatest(cos(radians(least(abs(m.lat) + v_dlat, 89.0))), 0.01));
      select count(*) into v_meets from digest_meets d
       where d.lat between m.lat - v_dlat and m.lat + v_dlat
         and d.lng between m.lng - v_dlng and m.lng + v_dlng
         and public.miles_between(m.lat, m.lng, d.lat, d.lng) <= m.radius;
    else
      select count(*) into v_meets from digest_meets;
    end if;
    -- Shops that went live this week, for this member's car (or every make).
    select count(*), min(s.name) into v_shops, v_shop_name from digest_shops s
     where cardinality(s.makes) = 0 or lower(m.make) = any (s.makes);
    select r.rank, r.checkins into v_rank, v_n from digest_ranks r where r.user_id = m.user_id;

    if v_meets = 0 and v_shops = 0 then
      continue; -- nothing worth an alert
    end if;
    v_body := concat_ws(' · ',
      case when v_shops = 1 then 'New shop' || case when m.make is not null then ' for your ' || m.make else '' end || ': ' || v_shop_name
           when v_shops > 1 then v_shops || ' new shops' || case when m.make is not null then ' for your ' || m.make else '' end end,
      case when v_rank is not null then 'You''re #' || v_rank || ' in ' || v_season || ' (' || v_n || ' meets)'
           else 'Check in at a meet to get on the ' || v_season || ' leaderboard' end);
    perform public.notify(m.user_id, 'digest',
      case when v_meets > 0 then '🗓️ This weekend: ' || v_meets || ' meet' || case when v_meets = 1 then '' else 's' end
                                 || case when m.lat is not null then ' near you' else ' in Georgia' end
           else '🏪 New on TUNR this week' end,
      v_body, 'tab:discover', 'digest:' || v_fri);
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end;
$$;
revoke execute on function public.send_weekly_digests(boolean) from public, anon, authenticated;
grant execute on function public.send_weekly_digests(boolean) to service_role;
