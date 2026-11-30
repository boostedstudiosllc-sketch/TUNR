-- 1. Check-ins: a fake-GPS guard. A check-in is refused when it's too far
--    from the member's last check-in to have driven there in the time (over
--    3 miles at more than 85 mph in a straight line, which real roads only
--    make longer). Each refusal is kept for admins (Seasons → flagged).
-- 2. Convoys no longer keep or show anyone's speed.

create table if not exists public.checkin_flags (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  event_id uuid references public.events (id) on delete set null,
  prev_event_id uuid references public.events (id) on delete set null,
  miles numeric(7, 1) not null,
  minutes integer not null,
  created_at timestamptz not null default now()
);
create index if not exists checkin_flags_recent on public.checkin_flags (created_at desc);
alter table public.checkin_flags enable row level security;
revoke all on public.checkin_flags from public, anon, authenticated;

-- Where the meet's pin was at check-in. Hosts can move a pin later, and the
-- travel check mustn't follow it (that would let a host get a member's next
-- check-in refused, or wave a faked one through).
alter table public.meet_checkins
  add column if not exists pin_lat double precision,
  add column if not exists pin_lng double precision;
update public.meet_checkins c set pin_lat = e.lat, pin_lng = e.lng
  from public.events e
 where e.id = c.event_id and c.pin_lat is null and e.lat is not null and e.lng is not null;

-- Same as 071, with the travel check before anything is paid.
create or replace function public.check_in_at_meet(
  p_event uuid,
  p_code text,
  p_lat double precision,
  p_lng double precision,
  p_accuracy double precision
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  e public.events;
  w record;
  v_boost int;
  v_base int;
  v_dist double precision;
  v_today int;
  v_points int;
  v_bonus int := 0;
  prev record;
  v_miles double precision;
  v_mins double precision;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  if not public.email_confirmed(v_uid) then
    return jsonb_build_object('status', 'unconfirmed');
  end if;

  if (select count(*) from public.checkin_attempts
       where user_id = v_uid and created_at > now() - interval '1 hour') >= 15 then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  insert into public.checkin_attempts (user_id) values (v_uid);

  select * into e from public.events where id = p_event;
  if not found or e.hidden or not public.can_access_event(p_event) then
    return jsonb_build_object('status', 'not_found');
  end if;

  select points into v_boost from public.points_meets where event_id = p_event;
  select base_meet_points into v_base from public.points_settings;
  if v_boost is null and coalesce(v_base, 0) <= 0 then
    return jsonb_build_object('status', 'not_points_meet');
  end if;
  if e.created_by = v_uid or public.is_event_host(p_event) then
    return jsonb_build_object('status', 'own_meet');
  end if;

  select * into w from public.meet_window(p_event);
  if w.occurrence is null then
    return jsonb_build_object('status', 'not_happening');
  end if;

  if v_boost is null and e.recurrence is null and e.created_at > e.start_at - interval '24 hours' then
    return jsonb_build_object('status', 'posted_too_late');
  end if;

  if e.lat is null or e.lng is null then
    return jsonb_build_object('status', 'no_pin');
  end if;
  if p_lat is null or p_lng is null then
    return jsonb_build_object('status', 'location_needed');
  end if;
  if p_accuracy is null or p_accuracy > 150 then
    return jsonb_build_object('status', 'weak_location');
  end if;
  v_dist := public.miles_between(p_lat, p_lng, e.lat, e.lng) * 1609.34;
  if v_dist > 400 then
    return jsonb_build_object('status', 'too_far', 'distance_m', round(v_dist));
  end if;

  perform pg_advisory_xact_lock(hashtext('tunr_points:' || v_uid::text));

  if exists (select 1 from public.meet_checkins
              where user_id = v_uid and event_id = p_event and occurrence = w.occurrence) then
    return jsonb_build_object('status', 'already');
  end if;

  -- The fake-GPS guard: could they have driven here from their last check-in?
  select c.created_at, c.event_id, pe.title, coalesce(c.pin_lat, pe.lat) as lat, coalesce(c.pin_lng, pe.lng) as lng into prev
    from public.meet_checkins c join public.events pe on pe.id = c.event_id
   where c.user_id = v_uid and c.voided_at is null and c.created_at > now() - interval '12 hours'
     and coalesce(c.pin_lat, pe.lat) is not null and coalesce(c.pin_lng, pe.lng) is not null
   order by c.created_at desc limit 1;
  if found then
    v_miles := public.miles_between(prev.lat, prev.lng, e.lat, e.lng);
    v_mins := greatest(1, extract(epoch from now() - prev.created_at) / 60.0);
    if v_miles > 3 and v_miles / (v_mins / 60.0) > 85 then
      insert into public.checkin_flags (user_id, event_id, prev_event_id, miles, minutes)
      values (v_uid, p_event, prev.event_id, round(v_miles::numeric, 1), round(v_mins)::int);
      return jsonb_build_object('status', 'too_far_apart', 'prev_title', prev.title, 'miles', round(v_miles::numeric, 0), 'minutes', round(v_mins)::int);
    end if;
  end if;

  select count(*) into v_today from public.meet_checkins
   where user_id = v_uid and created_at > now() - interval '24 hours';
  if v_today >= 3 then
    return jsonb_build_object('status', 'daily_limit');
  end if;

  v_points := coalesce(v_boost, v_base);
  insert into public.meet_checkins (user_id, event_id, occurrence, distance_m, pin_lat, pin_lng)
  values (v_uid, p_event, w.occurrence, round(v_dist), e.lat, e.lng);
  insert into public.point_ledger (user_id, delta, reason, event_id, occurrence)
  values (v_uid, v_points, 'checkin', p_event, w.occurrence);

  if v_boost is not null and exists (
    select 1 from public.rsvps r
     where r.user_id = v_uid and r.event_id = p_event
       and r.status = 'going' and r.created_at < w.starts) then
    v_bonus := 1;
    insert into public.point_ledger (user_id, delta, reason, event_id, occurrence)
    values (v_uid, v_bonus, 'rsvp_bonus', p_event, w.occurrence);
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'points', v_points + v_bonus,
    'rsvp_bonus', v_bonus > 0,
    'boosted', v_boost is not null,
    'balance', (select coalesce(sum(delta), 0) from public.point_ledger where user_id = v_uid)
  );
end;
$$;

-- Admins: check-ins refused as too far apart, one row per member (their
-- latest, with how many times), most recent first. One per member so a
-- single account retrying can't push everyone else off the list.
create or replace function public.admin_checkin_flags(p_days integer default 30)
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
    select jsonb_agg(jsonb_build_object('user_id', f.user_id, 'username', p.username, 'at', f.created_at,
      'from', pe.title, 'to', e.title, 'miles', f.miles, 'minutes', f.minutes,
      'times', (select count(*) from public.checkin_flags x where x.user_id = f.user_id and x.created_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))))
      order by f.created_at desc, f.id desc)
      from (select * from (select distinct on (user_id) * from public.checkin_flags
                             where created_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))
                             order by user_id, created_at desc, id desc) latest
             order by created_at desc, id desc limit 200) f
      left join public.profiles p on p.id = f.user_id
      left join public.events e on e.id = f.event_id
      left join public.events pe on pe.id = f.prev_event_id
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.admin_checkin_flags(integer) from public, anon;
grant execute on function public.admin_checkin_flags(integer) to authenticated;

-- ---------- convoys: no speed ----------
update public.convoy_positions set speed_mph = null where speed_mph is not null;

create or replace function public.share_position(p_convoy uuid, p_lat double precision, p_lng double precision,
  p_heading real default null, p_speed_mph real default null, p_accuracy_m real default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  if not public.in_live_convoy(p_convoy) then
    return jsonb_build_object('status', 'not_in_convoy');
  end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    return jsonb_build_object('status', 'bad_position');
  end if;
  if exists (select 1 from public.convoy_positions where convoy_id = p_convoy and user_id = v_uid and updated_at > now() - interval '2 seconds') then
    return jsonb_build_object('status', 'too_soon');
  end if;
  -- Speed isn't kept (p_speed_mph is ignored; older apps still send it).
  insert into public.convoy_positions (convoy_id, user_id, lat, lng, heading, speed_mph, accuracy_m, updated_at)
  values (p_convoy, v_uid, p_lat, p_lng,
          case when p_heading >= 0 and p_heading < 360 then p_heading end,
          null,
          case when p_accuracy_m >= 0 then least(p_accuracy_m, 10000) end,
          now())
  on conflict (convoy_id, user_id) do update
    set lat = excluded.lat, lng = excluded.lng, heading = excluded.heading, speed_mph = null,
        accuracy_m = excluded.accuracy_m, updated_at = excluded.updated_at;
  return jsonb_build_object('status', 'ok');
end;
$$;

create or replace function public.convoy_state(p_convoy uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', c.id, 'code', c.code, 'name', c.name, 'leader_id', c.leader_id, 'linkup_id', c.linkup_id,
    'ends_at', c.ends_at, 'now', now(),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id, 'username', p.username, 'avatar_url', p.avatar_url, 'joined_at', m.joined_at,
        'car', (select concat_ws(' ', v.year, v.make, v.model) from public.vehicles v where v.owner_id = m.user_id order by v.is_primary desc nulls last, v.created_at limit 1),
        'car_color', (select v.game_color from public.vehicles v where v.owner_id = m.user_id order by v.is_primary desc nulls last, v.created_at limit 1),
        'car_body', (select v.game_body from public.vehicles v where v.owner_id = m.user_id order by v.is_primary desc nulls last, v.created_at limit 1),
        'pos', (select jsonb_build_object('lat', x.lat, 'lng', x.lng, 'heading', x.heading, 'accuracy_m', x.accuracy_m, 'at', x.updated_at)
                  from public.convoy_positions x where x.convoy_id = c.id and x.user_id = m.user_id)
      ) order by m.joined_at)
        from public.convoy_members m left join public.profiles p on p.id = m.user_id
       where m.convoy_id = c.id), '[]'::jsonb)
  )
    from public.convoys c
   where c.id = p_convoy and public.in_live_convoy(c.id);
$$;
revoke execute on function public.convoy_state(uuid) from public, anon;
grant execute on function public.convoy_state(uuid) to authenticated;
