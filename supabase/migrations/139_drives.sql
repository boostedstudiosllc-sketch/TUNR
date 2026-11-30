-- Drives: record a drive in the app (while it's open), then see it on a
-- map, replay it, and add it up: miles and hours, per car, and a monthly
-- miles leaderboard. Speed is never stored: a route is just its shape (no
-- time at each point), plus when the drive started and ended.
-- Also: convoy members show as their own car on the map (colour and body).

create table if not exists public.drives (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  vehicle_id uuid references public.vehicles (id) on delete set null,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  -- Worked out by the database from the route, never taken from the phone.
  distance_m integer not null check (distance_m >= 0),
  route jsonb not null,
  -- About 40 points, for the little route drawings in the list.
  preview jsonb not null,
  title text check (title is null or char_length(btrim(title)) between 1 and 60),
  created_at timestamptz not null default now(),
  check (ended_at > started_at)
);
create index if not exists drives_by_user on public.drives (user_id, started_at desc);
create index if not exists drives_by_time on public.drives (started_at);
alter table public.drives enable row level security;
revoke all on public.drives from public, anon, authenticated;
grant select, delete on public.drives to authenticated;

-- Only yours (a route starts and ends where you live and work).
drop policy if exists "your drives" on public.drives;
create policy "your drives" on public.drives for select to authenticated using (user_id = auth.uid());
drop policy if exists "delete your drives" on public.drives;
create policy "delete your drives" on public.drives for delete to authenticated using (user_id = auth.uid());

-- Save a drive. p_route: [[lat, lng], …] in driving order (the app thins it
-- out first). → { status, id, distance_m }
-- status: not_signed_in | bad_route | not_your_car | bad_times | too_short |
--         not_a_drive | overlaps | rate_limit | ok
create or replace function public.save_drive(p_vehicle uuid, p_started timestamptz, p_ended timestamptz, p_route jsonb, p_title text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_n int;
  v_pt jsonb;
  v_lat double precision;
  v_lng double precision;
  v_plat double precision;
  v_plng double precision;
  v_miles double precision := 0;
  v_nlat numeric;
  v_nlng numeric;
  v_lats double precision[] := '{}';
  v_lngs double precision[] := '{}';
  v_clean jsonb;
  v_preview jsonb;
  v_step int;
  v_hours double precision;
  v_id uuid;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  if jsonb_typeof(p_route) is distinct from 'array' then
    return jsonb_build_object('status', 'bad_route');
  end if;
  v_n := jsonb_array_length(p_route);
  if v_n < 2 or v_n > 2500 then
    return jsonb_build_object('status', 'bad_route');
  end if;
  if p_vehicle is not null and not exists (select 1 from public.vehicles where id = p_vehicle and owner_id = v_uid) then
    return jsonb_build_object('status', 'not_your_car');
  end if;
  if p_started is null or p_ended is null or p_ended <= p_started
     or p_ended - p_started < interval '1 minute' or p_ended - p_started > interval '12 hours'
     or p_started < now() - interval '2 days' or p_ended > now() + interval '5 minutes' then
    return jsonb_build_object('status', 'bad_times');
  end if;
  -- Clean the points and add up the distance.
  v_step := greatest(1, ceil(v_n / 40.0)::int);
  for v_pt in select value from jsonb_array_elements(p_route) loop
    -- Exactly [lat, lng]: no times or anything else per point.
    if jsonb_typeof(v_pt) is distinct from 'array' or jsonb_array_length(v_pt) <> 2
       or jsonb_typeof(v_pt->0) <> 'number' or jsonb_typeof(v_pt->1) <> 'number' then
      return jsonb_build_object('status', 'bad_route');
    end if;
    -- Range-checked as numeric first, so 1e400 is a bad route, not an error.
    v_nlat := (v_pt->>0)::numeric;
    v_nlng := (v_pt->>1)::numeric;
    if v_nlat not between -90 and 90 or v_nlng not between -180 and 180 then
      return jsonb_build_object('status', 'bad_route');
    end if;
    v_lat := round(v_nlat, 5);
    v_lng := round(v_nlng, 5);
    if v_plat is not null then
      v_miles := v_miles + public.miles_between(v_plat, v_plng, v_lat, v_lng);
    end if;
    -- Arrays, not jsonb ||, so a 2,500-point route costs the same each point.
    v_lats := array_append(v_lats, v_lat);
    v_lngs := array_append(v_lngs, v_lng);
    v_plat := v_lat;
    v_plng := v_lng;
  end loop;
  select jsonb_agg(jsonb_build_array(u.a, u.b) order by u.o),
         jsonb_agg(jsonb_build_array(u.a, u.b) order by u.o) filter (where (u.o - 1) % v_step = 0 or u.o = v_n)
    into v_clean, v_preview
    from unnest(v_lats, v_lngs) with ordinality u(a, b, o);
  if v_miles < 0.2 then
    return jsonb_build_object('status', 'too_short');
  end if;
  -- A route that would mean averaging over 110 mph isn't a real drive (a
  -- GPS jump or a made-up route). The speed is checked, never kept.
  v_hours := extract(epoch from (p_ended - p_started)) / 3600.0;
  if v_miles / v_hours > 110 or v_miles > 900 then
    return jsonb_build_object('status', 'not_a_drive');
  end if;
  perform pg_advisory_xact_lock(hashtext('drives:' || v_uid::text));
  if exists (select 1 from public.drives where user_id = v_uid and started_at < p_ended and ended_at > p_started) then
    return jsonb_build_object('status', 'overlaps');
  end if;
  if (select count(*) from public.drives where user_id = v_uid and created_at > now() - interval '1 day') >= 30 then
    return jsonb_build_object('status', 'rate_limit');
  end if;
  -- At most 1,000 miles in any 24 hours (made-up routes can't pile up miles).
  if (select coalesce(sum(distance_m), 0) from public.drives where user_id = v_uid and ended_at > p_ended - interval '24 hours' and started_at < p_ended) / 1609.344 + v_miles > 1000 then
    return jsonb_build_object('status', 'too_many_miles');
  end if;
  insert into public.drives (user_id, vehicle_id, started_at, ended_at, distance_m, route, preview, title)
  values (v_uid, p_vehicle, p_started, p_ended, round(v_miles * 1609.344)::int, v_clean, v_preview, nullif(left(btrim(coalesce(p_title, '')), 60), ''))
  returning id into v_id;
  return jsonb_build_object('status', 'ok', 'id', v_id, 'distance_m', round(v_miles * 1609.344)::int);
end;
$$;
revoke execute on function public.save_drive(uuid, timestamptz, timestamptz, jsonb, text) from public, anon;
grant execute on function public.save_drive(uuid, timestamptz, timestamptz, jsonb, text) to authenticated;

create or replace function public.rename_drive(p_drive uuid, p_title text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.drives set title = nullif(left(btrim(coalesce(p_title, '')), 60), '') where id = p_drive and user_id = auth.uid();
$$;
revoke execute on function public.rename_drive(uuid, text) from public, anon;
grant execute on function public.rename_drive(uuid, text) to authenticated;

-- Your totals. → { drives, miles, hours, longest: {id, miles, started_at}, month_miles, by_car: [{vehicle_id, car, miles, drives}], since }
create or replace function public.my_drive_stats()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'drives', count(*),
    'miles', round(coalesce(sum(d.distance_m), 0) / 1609.344, 1),
    'hours', round(coalesce(sum(extract(epoch from d.ended_at - d.started_at)), 0) / 3600.0, 1),
    'month_miles', round(coalesce(sum(d.distance_m) filter (where d.started_at >= date_trunc('month', now() at time zone 'America/New_York') at time zone 'America/New_York'), 0) / 1609.344, 1),
    'since', min(d.started_at),
    'longest', (select jsonb_build_object('id', x.id, 'miles', round(x.distance_m / 1609.344, 1), 'started_at', x.started_at)
                  from public.drives x where x.user_id = auth.uid() order by x.distance_m desc limit 1),
    'by_car', coalesce((select jsonb_agg(c order by (c->>'miles')::numeric desc) from (
                  select jsonb_build_object('vehicle_id', y.vehicle_id,
                    'car', coalesce((select trim(concat_ws(' ', v.year::text, v.make, v.model)) from public.vehicles v where v.id = y.vehicle_id), 'No car picked'),
                    'miles', round(sum(y.distance_m) / 1609.344, 1), 'drives', count(*)) as c
                    from public.drives y where y.user_id = auth.uid() group by y.vehicle_id) t), '[]'::jsonb)
  ) end
  from public.drives d where d.user_id = auth.uid();
$$;
revoke execute on function public.my_drive_stats() from public, anon;
grant execute on function public.my_drive_stats() to authenticated;

-- Miles leaderboard: this month (Atlanta time) or all time. Leaves out
-- anyone hidden from leaderboards, anyone blocked either way, and accounts
-- that never confirmed their email (throwaways with made-up miles).
-- → { rows: [{ rank, user_id, username, avatar_url, miles, drives }], me: { rank, miles } | null }
create or replace function public.miles_leaderboard(p_period text default 'month')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with totals as (
    select d.user_id, sum(d.distance_m) as m, count(*) as n
      from public.drives d
     -- Drives count 3 hours after they end, so the board can't be watched to
     -- tell when someone just got home.
     where d.ended_at < now() - interval '3 hours'
       and (p_period = 'all' or d.started_at >= date_trunc('month', now() at time zone 'America/New_York') at time zone 'America/New_York')
     group by d.user_id
  ), ranked as (
    select t.*, p.username, p.avatar_url, rank() over (order by t.m desc) as rnk
      from totals t join public.profiles p on p.id = t.user_id
     where not coalesce(p.hide_from_leaderboards, false)
       and public.email_confirmed(t.user_id)
       and (auth.uid() is null or not public.blocked_either_way(t.user_id, auth.uid()))
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object('rank', r.rnk, 'user_id', r.user_id, 'username', r.username, 'avatar_url', r.avatar_url,
                        'miles', round(r.m / 1609.344, 1), 'drives', r.n) order by r.rnk, r.username)
                      from (select * from ranked order by rnk limit 50) r), '[]'::jsonb),
    'me', (select jsonb_build_object('rank', r.rnk, 'miles', round(r.m / 1609.344, 1)) from ranked r where r.user_id = auth.uid())
  );
$$;
revoke execute on function public.miles_leaderboard(text) from public, anon;
grant execute on function public.miles_leaderboard(text) to authenticated;

-- Convoys: each member's car look, for the car icons on the map.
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
        'pos', (select jsonb_build_object('lat', x.lat, 'lng', x.lng, 'heading', x.heading, 'speed_mph', x.speed_mph, 'accuracy_m', x.accuracy_m, 'at', x.updated_at)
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
