-- The weekly digest: every Thursday morning (the daily job), one alert to
-- each member who's been around lately: how many meets are on this weekend
-- near them (within their alert radius when they've set a spot, else in
-- Georgia), new Local shops for their car, and their season standing.
-- Skipped when there's nothing to say. Members turn it off in Alerts
-- ("Weekly digest").
--
--   send_weekly_digests(p_force)   the daily job; does nothing on other days

alter table public.alert_settings add column if not exists digest boolean not null default true;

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
      select count(*) into v_meets from digest_meets d
       where d.lat is not null and public.miles_between(m.lat, m.lng, d.lat, d.lng) <= m.radius;
    else
      select count(*) into v_meets from digest_meets;
    end if;
    -- Shops that went live this week, for this member's car (or every make).
    select count(*), min(s.name) into v_shops, v_shop_name from public.local_shops s
     where public.local_shop_live(s) and s.verified_at > now() - interval '7 days'
       and (cardinality(s.makes) = 0 or exists (select 1 from unnest(s.makes) k where lower(k) = lower(m.make)));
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
