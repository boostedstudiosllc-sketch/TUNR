-- 1. Meet ratings and host reputation. Members who checked in rate a meet
--    👍 or 👎 (with what went wrong, for 👎) for up to 3 days after. A host's
--    reputation is the share of 👍 across their meets in the last 12 months,
--    shown once 5 people have rated. Hosts are matched by the meet's host
--    name (imported meets have no account). A host whose meets keep getting
--    👎 is flagged to admins.
-- 2. Lot alerts: while a meet is on, its hosts can send one tap alerts to
--    everyone checked in or going: police here (leave calmly), we're moving
--    to another lot, wrapping up, or a short message. The latest show on
--    the meet too.
--
--   rate_meet(event, score, reason)       checked-in members
--   my_meet_rating(event)                 your rating of its latest day
--   host_reputation(host)                 everyone
--   send_lot_alert(event, kind, message, place, lat, lng)   hosts, during the meet
--   meet_lot_alerts(event)                everyone who can see the meet: today's alerts

create table if not exists public.meet_ratings (
  user_id uuid not null references auth.users (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  occurrence date not null,
  score smallint not null check (score in (-1, 1)),
  reason text check (reason in ('empty', 'shut_down', 'reckless', 'wrong_info', 'other')),
  created_at timestamptz not null default now(),
  primary key (user_id, event_id, occurrence)
);
create index if not exists meet_ratings_event on public.meet_ratings (event_id, created_at desc);
alter table public.meet_ratings enable row level security;
revoke all on public.meet_ratings from public, anon, authenticated;

create table if not exists public.lot_alerts (
  id bigint generated always as identity primary key,
  event_id uuid not null references public.events (id) on delete cascade,
  occurrence date not null,
  kind text not null check (kind in ('police', 'move', 'ending', 'custom')),
  message text check (char_length(message) <= 140),
  place text check (char_length(place) <= 120),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  sent_by uuid references auth.users (id) on delete set null,
  recipients integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists lot_alerts_event on public.lot_alerts (event_id, created_at desc);
alter table public.lot_alerts enable row level security;
revoke all on public.lot_alerts from public, anon, authenticated;

-- ---------- ratings ----------
-- The latest day of this meet that you checked in at, within 3 days.
create or replace function public.rateable_day(p_event uuid, p_user uuid)
returns date
language sql
stable
security definer
set search_path = public
as $$
  select max(c.occurrence) from public.meet_checkins c
   where c.event_id = p_event and c.user_id = p_user and c.voided_at is null
     and c.occurrence >= public.atl_today() - 3;
$$;
revoke execute on function public.rateable_day(uuid, uuid) from public, anon, authenticated;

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

  -- A host whose meets keep disappointing: tell admins (once a month).
  select * into r from public.host_reputation(e.host) x(j), lateral (select (j ->> 'ratings')::int as n, (j ->> 'percent')::int as pct) y;
  if r.n >= 10 and r.pct < 60 then
    perform public.notify_admins('host_reputation', left('👎 Low-rated host: ' || e.host, 120),
      r.pct || '% 👍 from ' || r.n || ' ratings in 12 months. Check their meets in Settings → Admin.',
      'host-rep:' || lower(e.host) || ':' || to_char(now(), 'YYYYMM'));
  end if;
  return jsonb_build_object('status', 'ok', 'day', v_day);
end;
$$;
revoke execute on function public.rate_meet(uuid, integer, text) from public, anon;
grant execute on function public.rate_meet(uuid, integer, text) to authenticated;

create or replace function public.my_meet_rating(p_event uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'can_rate', d.day is not null and not public.is_event_host(p_event),
    'day', d.day,
    'score', (select score from public.meet_ratings where user_id = auth.uid() and event_id = p_event and occurrence = d.day),
    'reason', (select reason from public.meet_ratings where user_id = auth.uid() and event_id = p_event and occurrence = d.day))
    from (select public.rateable_day(p_event, auth.uid()) as day) d;
$$;
revoke execute on function public.my_meet_rating(uuid) from public, anon;
grant execute on function public.my_meet_rating(uuid) to authenticated;

-- Shown once 5 people have rated; until then, just "new".
create or replace function public.host_reputation(p_host text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'ratings', count(*),
    'percent', case when count(*) > 0 then round(100.0 * count(*) filter (where r.score > 0) / count(*))::int end,
    'shown', count(*) >= 5,
    'meets_rated', count(distinct (r.event_id, r.occurrence)),
    'shut_down', count(*) filter (where r.reason = 'shut_down'),
    'reckless', count(*) filter (where r.reason = 'reckless'))
    from public.meet_ratings r join public.events e on e.id = r.event_id
   where lower(e.host) = lower(btrim(coalesce(p_host, ''))) and r.created_at > now() - interval '12 months';
$$;
grant execute on function public.host_reputation(text) to anon, authenticated;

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
  select * into w from public.meet_window(p_event);
  if w.occurrence is null then
    return jsonb_build_object('status', 'not_happening'); -- only while the meet is on
  end if;
  if p_kind not in ('police', 'move', 'ending', 'custom') then
    return jsonb_build_object('status', 'bad_kind');
  end if;
  if p_kind = 'custom' and (v_msg is null or char_length(v_msg) > 140) then
    return jsonb_build_object('status', 'bad_message');
  end if;
  if p_kind = 'move' and (v_place is null or char_length(v_place) > 120) then
    return jsonb_build_object('status', 'bad_place');
  end if;
  if (p_lat is null) <> (p_lng is null) or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    return jsonb_build_object('status', 'bad_place');
  end if;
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
  -- Everyone checked in today, and everyone going (they may be on the way).
  for u in
    select user_id from public.meet_checkins where event_id = p_event and occurrence = w.occurrence and voided_at is null
    union
    select user_id from public.rsvps where event_id = p_event and status = 'going'
  loop
    continue when u.user_id = v_uid;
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
   where a.event_id = p_event and a.created_at > now() - interval '12 hours' and public.can_access_event(p_event);
$$;
grant execute on function public.meet_lot_alerts(uuid) to anon, authenticated;
