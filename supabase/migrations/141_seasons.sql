-- Seasons: a leaderboard of meets attended, by season (Winter Dec–Feb,
-- Spring Mar–May, Summer Jun–Aug, Fall Sep–Nov, Atlanta time). When a
-- season ends, whoever checked in at the most meets wins its reward
-- (points and/or a prize admins describe); ties for first all win.
-- A check-in counts once per meet per day; voided ones and ones at meets
-- admins pulled down (hidden) don't count. The season before this launched
-- starts closed, so nobody is paid for check-ins from before seasons existed.

-- The season a day falls in. → key ('2026-27-winter'), name ('Winter 2026–27'), starts, ends
create or replace function public.season_of(p_day date)
returns table (key text, name text, starts date, ends date)
language sql
immutable
set search_path = pg_catalog
as $$
  with m as (
    select extract(month from p_day)::int as mo, extract(year from p_day)::int as yr
  ), s as (
    select case when mo in (12, 1, 2) then 'winter' when mo in (3, 4, 5) then 'spring' when mo in (6, 7, 8) then 'summer' else 'fall' end as season,
           case when mo = 12 then yr when mo in (1, 2) then yr - 1 else yr end as y0, mo, yr
      from m
  )
  select
    case when season = 'winter' then y0 || '-' || lpad(((y0 + 1) % 100)::text, 2, '0') || '-winter' else y0 || '-' || season end,
    case when season = 'winter' then 'Winter ' || y0 || '–' || lpad(((y0 + 1) % 100)::text, 2, '0') else initcap(season) || ' ' || y0 end,
    case season when 'winter' then make_date(y0, 12, 1) when 'spring' then make_date(y0, 3, 1) when 'summer' then make_date(y0, 6, 1) else make_date(y0, 9, 1) end,
    case season when 'winter' then (make_date(y0 + 1, 3, 1) - 1) when 'spring' then make_date(y0, 5, 31) when 'summer' then make_date(y0, 8, 31) else make_date(y0, 11, 30) end
  from s;
$$;

-- Each season's reward (admins set it) and whether it's been finished.
create table if not exists public.seasons (
  key text primary key check (key ~ '^\d{4}(-\d{2})?-(winter|spring|summer|fall)$'),
  name text not null,
  starts date not null,
  ends date not null,
  reward_text text check (reward_text is null or char_length(btrim(reward_text)) between 1 and 200),
  reward_points integer not null default 100 check (reward_points between 0 and 5000),
  finished_at timestamptz
);
alter table public.seasons enable row level security;
revoke all on public.seasons from public, anon, authenticated;

-- The season before today's is closed from the start, with no winners.
insert into public.seasons (key, name, starts, ends, finished_at)
select key, name, starts, ends, now() from public.season_of((select starts from public.season_of(public.atl_today())) - 1)
on conflict (key) do nothing;
-- Seasons start with Winter 2026–27: Fall 2026 (whenever this ships) is
-- closed too, so nobody's paid for check-ins from before seasons existed.
insert into public.seasons (key, name, starts, ends, reward_points, finished_at)
select key, name, starts, ends, 0, now() from public.season_of(least(public.atl_today(), date '2026-11-30'))
on conflict (key) do update set finished_at = coalesce(public.seasons.finished_at, now()), reward_points = 0;

create table if not exists public.season_winners (
  season_key text not null references public.seasons (key) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  checkins integer not null,
  points_paid integer not null default 0,
  reward_sent_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (season_key, user_id)
);
alter table public.season_winners enable row level security;
revoke all on public.season_winners from public, anon, authenticated;

alter table public.point_ledger drop constraint if exists point_ledger_reason_check;
alter table public.point_ledger add constraint point_ledger_reason_check check (reason in (
  'checkin', 'rsvp_bonus', 'stay_bonus', 'streak_bonus', 'referral_bonus', 'welcome_bonus', 'game_bonus',
  'starter_profile', 'starter_car', 'starter_alerts',
  'redeem', 'refund', 'revoke', 'admin_adjust', 'purchase', 'member_bonus', 'spin_bonus', 'host_bonus',
  'photo_bonus', 'guess_bonus', 'taco_bonus', 'scratch_buy', 'scratch_win', 'daily_bonus', 'boost_bonus',
  'comeback_bonus', 'streak_restore', 'season_win'
));

-- Make sure a season's row exists (with the default reward).
create or replace function public.season_row(p_day date)
returns public.seasons
language plpgsql
security definer
set search_path = public
as $$
declare
  s record;
  r public.seasons;
begin
  select * into s from public.season_of(p_day);
  insert into public.seasons (key, name, starts, ends) values (s.key, s.name, s.starts, s.ends) on conflict (key) do nothing;
  select * into r from public.seasons where key = s.key;
  return r;
end;
$$;
revoke execute on function public.season_row(date) from public, anon, authenticated;

-- Meets attended in a season, ranked. Who counts: a username, on the
-- leaderboards (not hidden), a confirmed email. Ties share a rank. Meets
-- admins hid don't count.
create or replace function public.season_ranking(p_key text)
returns table (rank int, user_id uuid, checkins int)
language sql
stable
security definer
set search_path = public
as $$
  with s as (select starts, ends from public.seasons where key = p_key),
  counts as (
    select c.user_id, count(distinct (c.event_id, c.occurrence))::int as n
      from public.meet_checkins c join public.events e on e.id = c.event_id, s
     where c.voided_at is null and not coalesce(e.hidden, false) and c.occurrence between s.starts and s.ends
     group by c.user_id
  )
  select (rank() over (order by n desc))::int, c.user_id, c.n
    from counts c join public.profiles p on p.id = c.user_id
   where not coalesce(p.hide_from_leaderboards, false) and coalesce(p.username, '') <> '' and public.email_confirmed(c.user_id);
$$;
revoke execute on function public.season_ranking(text) from public, anon, authenticated;

-- The season board: this season (or p_key), its reward, the ranking (top
-- 50, leaving out anyone blocked either way), your place, and past champions.
create or replace function public.season_leaderboard(p_key text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := public.atl_today();
  s public.seasons;
begin
  if auth.uid() is null then
    return null;
  end if;
  s := public.season_row(v_today);
  if p_key is not null then
    select * into s from public.seasons where key = p_key;
    if not found then
      return null;
    end if;
  end if;
  return jsonb_build_object(
    'season', jsonb_build_object('key', s.key, 'name', s.name, 'starts', s.starts, 'ends', s.ends,
      'days_left', greatest(0, s.ends - v_today + 1), 'finished', s.finished_at is not null,
      'reward_text', s.reward_text, 'reward_points', s.reward_points),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('rank', r.rank, 'user_id', r.user_id, 'username', p.username, 'avatar_url', p.avatar_url,
                          'profile_color', p.profile_color, 'checkins', r.checkins, 'is_me', r.user_id = auth.uid()) order by r.rank, p.username)
                        from (select * from public.season_ranking(s.key) x
                               where not public.blocked_either_way(x.user_id, auth.uid()) order by x.rank limit 50) r
                        join public.profiles p on p.id = r.user_id), '[]'::jsonb),
    'me', (select jsonb_build_object('rank', x.rank, 'checkins', x.checkins) from public.season_ranking(s.key) x where x.user_id = auth.uid()),
    'champions', coalesce((select jsonb_agg(jsonb_build_object('season', se.name, 'username', p.username, 'checkins', w.checkins) order by se.starts desc, p.username)
                             from public.season_winners w join public.seasons se on se.key = w.season_key join public.profiles p on p.id = w.user_id
                            where not coalesce(p.hide_from_leaderboards, false) and not public.blocked_either_way(w.user_id, auth.uid())), '[]'::jsonb)
  );
end;
$$;
revoke execute on function public.season_leaderboard(text) from public, anon;
grant execute on function public.season_leaderboard(text) to authenticated;

-- Daily job: finish every season that has ended. First place (ties too)
-- gets the reward points and an alert; admins are told to send any prize.
create or replace function public.finish_seasons()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := public.atl_today();
  s public.seasons;
  w record;
  v_n int := 0;
begin
  -- The season that just ended exists even if nobody opened the board.
  perform public.season_row(v_today - 1);
  -- Three days after a season ends, so admins can void fake check-ins
  -- first (they're alerted the day it ends).
  for s in select * from public.seasons where finished_at is null and ends < v_today and ends >= v_today - 3 order by ends loop
    perform public.notify_admins('season_review', left('🏆 ' || s.name || ' ended: review the top check-ins', 120),
      'Winners are decided on ' || to_char(s.ends + 4, 'Mon FMDD') || '. Void any check-ins that look fake before then.', 'season-review:' || s.key);
  end loop;
  for s in select * from public.seasons where finished_at is null and ends < v_today - 3 order by ends for update skip locked loop
    for w in select * from public.season_ranking(s.key) where rank = 1 loop
      insert into public.season_winners (season_key, user_id, checkins, points_paid) values (s.key, w.user_id, w.checkins, s.reward_points)
      on conflict do nothing;
      if found then
        if s.reward_points > 0 then
          insert into public.point_ledger (user_id, delta, reason, note) values (w.user_id, s.reward_points, 'season_win', left('🏆 ' || s.name || ' champion', 120));
        end if;
        perform public.notify(w.user_id, 'season_win', left('🏆 You won ' || s.name || '!', 120),
          left('You checked in at the most meets this season (' || w.checkins || ').' ||
               case when s.reward_points > 0 then ' +' || s.reward_points || ' points.' else '' end ||
               coalesce(' Your prize: ' || rtrim(s.reward_text, '.') || '. We''ll be in touch.', ''), 300),
          'open:seasons', 'season-win:' || s.key);
        if s.reward_text is not null then
          perform public.notify_admins('season_win', left('🏆 Send the ' || s.name || ' prize', 120),
            left('Winner: @' || coalesce((select username from public.profiles where id = w.user_id), 'member') || ' (' || w.checkins || ' meets). Prize: ' || rtrim(s.reward_text, '.') || '. Mark it sent in Settings → Admin → Seasons.', 300),
            'season-prize:' || s.key || ':' || w.user_id);
        end if;
        v_n := v_n + 1;
      end if;
    end loop;
    update public.seasons set finished_at = now() where key = s.key;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.finish_seasons() from public, anon, authenticated;

-- Admins: seasons with their rewards and winners.
create or replace function public.admin_seasons()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admins_only';
  end if;
  perform public.season_row(public.atl_today());
  perform public.season_row((public.atl_today() + interval '3 months')::date);
  return coalesce((
    select jsonb_agg(jsonb_build_object('key', s.key, 'name', s.name, 'starts', s.starts, 'ends', s.ends, 'reward_text', s.reward_text,
      'reward_points', s.reward_points, 'finished', s.finished_at is not null,
      'winners', coalesce((select jsonb_agg(jsonb_build_object('user_id', w.user_id, 'username', p.username, 'checkins', w.checkins,
                             'points_paid', w.points_paid, 'reward_sent_at', w.reward_sent_at))
                             from public.season_winners w join public.profiles p on p.id = w.user_id where w.season_key = s.key), '[]'::jsonb))
      order by s.starts desc)
      from public.seasons s
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.admin_seasons() from public, anon;
grant execute on function public.admin_seasons() to authenticated;

-- Admins: set a season's reward before it ends. → { status: ok | not_found | finished }
create or replace function public.admin_set_season_reward(p_key text, p_text text, p_points integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.seasons;
begin
  if not public.is_admin() then
    raise exception 'admins_only';
  end if;
  select * into s from public.seasons where key = p_key for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if s.finished_at is not null then
    return jsonb_build_object('status', 'finished');
  end if;
  update public.seasons set reward_text = nullif(left(btrim(coalesce(p_text, '')), 200), ''), reward_points = greatest(0, least(coalesce(p_points, 0), 5000)) where key = p_key;
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function public.admin_set_season_reward(text, text, integer) from public, anon;
grant execute on function public.admin_set_season_reward(text, text, integer) to authenticated;

create or replace function public.admin_mark_season_prize_sent(p_key text, p_user uuid, p_sent boolean default true)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admins_only';
  end if;
  update public.season_winners set reward_sent_at = case when p_sent then now() end where season_key = p_key and user_id = p_user;
end;
$$;
revoke execute on function public.admin_mark_season_prize_sent(text, uuid, boolean) from public, anon;
grant execute on function public.admin_mark_season_prize_sent(text, uuid, boolean) to authenticated;
