-- Meet recaps: the morning after a meet, everyone who checked in (and the
-- host) gets an alert: how many cars came, what they were, the photos, and
-- where they stand this season. The recap is a screen (MeetRecap.jsx) with
-- a share card.
--
-- Cars only, never who: the recap lists makes and models of the checked-in
-- members' main cars, like the attendees list (no usernames).
--
--   meet_recap(event, day)   signed in: the recap for one day of a meet
--                            (day null: its latest day with a recap, last 30 days)
--   queue_meet_recaps()      the daily job: yesterday's meets with 3+ check-ins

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
    -- Each checked-in member's main car: makes counted, and the cars listed (no names).
    'makes', coalesce((
      select jsonb_agg(jsonb_build_object('make', make, 'count', n) order by n desc, make)
        from (select v.make, count(*) as n
                from public.meet_checkins c
                cross join lateral (select make from public.vehicles where owner_id = c.user_id order by is_primary desc nulls last, created_at limit 1) v
               where c.event_id = p_event and c.occurrence = v_day and c.voided_at is null and v.make is not null
               group by v.make order by n desc limit 8) m), '[]'::jsonb),
    'cars', coalesce((
      select jsonb_agg(jsonb_build_object('year', v.year, 'make', v.make, 'model', v.model, 'photo_url', v.photo_url) order by v.photo_url is null, v.make)
        from (select v2.* from public.meet_checkins c
                cross join lateral (select * from public.vehicles where owner_id = c.user_id order by is_primary desc nulls last, created_at limit 1) v2
               where c.event_id = p_event and c.occurrence = v_day and c.voided_at is null
               limit 40) v), '[]'::jsonb),
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object('url', p.photo_url, 'caption', p.caption) order by p.created_at)
        from (select * from public.meet_photos
               where event_id = p_event
                 and created_at >= (v_day::timestamp at time zone 'America/New_York') - interval '6 hours'
                 and created_at < ((v_day + 2)::timestamp at time zone 'America/New_York')
               order by created_at limit 12) p), '[]'::jsonb),
    'you_were_there', v_mine,
    'season', case when v_season is null then null else jsonb_build_object(
      'name', v_season -> 'season' ->> 'name', 'rank', v_season -> 'me' -> 'rank', 'checkins', v_season -> 'me' -> 'checkins',
      'days_left', v_season -> 'season' -> 'days_left') end);
end;
$$;
revoke execute on function public.meet_recap(uuid, date) from public, anon;
grant execute on function public.meet_recap(uuid, date) to authenticated;

-- The daily job (morning): yesterday's meets with at least 3 check-ins.
-- Each checked-in member gets the recap; the host too.
create or replace function public.queue_meet_recaps()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_day date := public.atl_today() - 1;
  m record;
  u record;
  v_sent int := 0;
begin
  for m in
    select c.event_id, count(*) as n, e.title, e.created_by
      from public.meet_checkins c join public.events e on e.id = c.event_id
     where c.occurrence = v_day and c.voided_at is null and not coalesce(e.hidden, false) and e.cancelled_at is null
     group by c.event_id, e.title, e.created_by
    having count(*) >= 3
  loop
    for u in select distinct user_id from public.meet_checkins where event_id = m.event_id and occurrence = v_day and voided_at is null loop
      perform public.notify(u.user_id, 'meet_recap', left('📸 Your recap: ' || m.title, 120),
        m.n || ' cars checked in. See what came, the photos and where you stand this season.',
        'recap:' || m.event_id || ':' || v_day, 'recap:' || m.event_id || ':' || v_day);
      v_sent := v_sent + 1;
    end loop;
    if m.created_by is not null and not exists (select 1 from public.meet_checkins where event_id = m.event_id and occurrence = v_day and user_id = m.created_by) then
      perform public.notify(m.created_by, 'meet_recap', left('📊 How your meet went: ' || m.title, 120),
        m.n || ' cars checked in. Share the recap to build hype for the next one.',
        'recap:' || m.event_id || ':' || v_day, 'recap:' || m.event_id || ':' || v_day);
      v_sent := v_sent + 1;
    end if;
  end loop;
  return v_sent;
end;
$$;
revoke execute on function public.queue_meet_recaps() from public, anon, authenticated;
grant execute on function public.queue_meet_recaps() to service_role;
