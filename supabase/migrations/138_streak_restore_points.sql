-- Streak restores, made clear and with a way to get more:
--   * TUNR+ members: one free restore every member_restore_days (30).
--   * Anyone: restore with points (points_settings.restore_points, 50;
--     0 turns it off), at most once every restore_points_days (7).
-- Both bring back a streak lost in the last 7 days. pit_stop_status() now
-- says which you have, when the next free one comes, the price and your
-- balance, so the app can explain it.

alter table public.points_settings
  add column if not exists restore_points integer not null default 50 check (restore_points between 0 and 1000),
  add column if not exists restore_points_days integer not null default 7 check (restore_points_days between 1 and 90);

-- 0: the free TUNR+ restore; more: points paid.
alter table public.pit_stop_restores add column if not exists paid_points integer not null default 0 check (paid_points >= 0);

alter table public.point_ledger drop constraint if exists point_ledger_reason_check;
alter table public.point_ledger add constraint point_ledger_reason_check check (reason in (
  'checkin', 'rsvp_bonus', 'stay_bonus', 'streak_bonus', 'referral_bonus', 'welcome_bonus', 'game_bonus',
  'starter_profile', 'starter_car', 'starter_alerts',
  'redeem', 'refund', 'revoke', 'admin_adjust', 'purchase', 'member_bonus', 'spin_bonus', 'host_bonus',
  'photo_bonus', 'guess_bonus', 'taco_bonus', 'scratch_buy', 'scratch_win', 'daily_bonus', 'boost_bonus',
  'comeback_bonus', 'streak_restore'
));

create or replace function public.pit_stop_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  s public.points_settings;
  t public.daily_pit_stops;
  y public.daily_pit_stops;
  l record;
  v_member boolean;
  v_free_at timestamptz;
  v_paid_at timestamptz;
  v_lost int := 0;
  v_balance int;
  v_cost int;
begin
  if v_uid is null then
    return null;
  end if;
  select * into s from public.points_settings limit 1;
  select * into t from public.daily_pit_stops where user_id = v_uid and day = public.atl_today();
  select * into y from public.daily_pit_stops where user_id = v_uid and day = public.atl_today() - 1;
  select * into l from public.pit_stop_lost(v_uid);
  if l.last_day is not null and l.last_day >= public.atl_today() - 7 then
    v_lost := l.streak;
  end if;
  v_member := public.member_active(v_uid);
  select max(used_at) + make_interval(days => coalesce(s.member_restore_days, 30)) into v_free_at
    from public.pit_stop_restores where user_id = v_uid and paid_points = 0;
  select max(used_at) + make_interval(days => coalesce(s.restore_points_days, 7)) into v_paid_at
    from public.pit_stop_restores where user_id = v_uid and paid_points > 0;
  v_balance := public.points_balance(v_uid);
  v_cost := coalesce(s.restore_points, 0);
  return jsonb_build_object(
    'on', coalesce(s.daily_points, 0) > 0,
    'today_done', t.day is not null,
    'streak', coalesce(t.streak, y.streak, 0),
    'daily_points', s.daily_points,
    'streak_bonus', s.daily_streak_bonus,
    'lost_streak', v_lost,
    'member', v_member,
    'restore_days', coalesce(s.member_restore_days, 30),
    -- The free TUNR+ restore: ready now, or when it's back.
    'free_ready', v_member and (v_free_at is null or v_free_at <= now()),
    'free_at', case when v_free_at > now() then v_free_at end,
    'can_restore', v_member and v_lost > 0 and (v_free_at is null or v_free_at <= now()),
    'restore_at', case when v_free_at > now() then v_free_at end,
    -- Restoring with points.
    'points_cost', v_cost,
    'points_days', coalesce(s.restore_points_days, 7),
    'points_at', case when v_paid_at > now() then v_paid_at end,
    'points_ready', v_cost > 0 and (v_paid_at is null or v_paid_at <= now()),
    'balance', v_balance
  );
end;
$$;

-- The old no-argument version would make calls ambiguous.
drop function if exists public.restore_pit_stop();

-- p_points: false = the free TUNR+ restore; true = pay with points.
-- → { status, streak, free_at, points_at, paid, balance }
-- status: not_signed_in | not_member | nothing_to_restore | too_soon | off | not_enough | ok
create or replace function public.restore_pit_stop(p_points boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  s public.points_settings;
  l record;
  v_next timestamptz;
  v_streak int;
  v_cost int := 0;
  v_balance int;
  d date;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  select * into s from public.points_settings limit 1;
  -- With the Pit Stop switched off there's no streak to carry on.
  if coalesce(s.daily_points, 0) <= 0 then
    return jsonb_build_object('status', 'off');
  end if;
  perform pg_advisory_xact_lock(hashtext('tunr_points:' || v_uid::text));
  select * into l from public.pit_stop_lost(v_uid);
  if l.last_day is null or l.last_day < public.atl_today() - 7 then
    return jsonb_build_object('status', 'nothing_to_restore');
  end if;
  if coalesce(p_points, false) then
    v_cost := coalesce(s.restore_points, 0);
    if v_cost <= 0 then
      return jsonb_build_object('status', 'off');
    end if;
    select max(used_at) + make_interval(days => coalesce(s.restore_points_days, 7)) into v_next
      from public.pit_stop_restores where user_id = v_uid and paid_points > 0;
    if v_next > now() then
      return jsonb_build_object('status', 'too_soon', 'points_at', v_next);
    end if;
    v_balance := public.points_balance(v_uid);
    if v_balance < v_cost then
      return jsonb_build_object('status', 'not_enough', 'balance', v_balance, 'cost', v_cost);
    end if;
  else
    if not public.member_active(v_uid) then
      return jsonb_build_object('status', 'not_member');
    end if;
    select max(used_at) + make_interval(days => coalesce(s.member_restore_days, 30)) into v_next
      from public.pit_stop_restores where user_id = v_uid and paid_points = 0;
    if v_next > now() then
      return jsonb_build_object('status', 'too_soon', 'free_at', v_next);
    end if;
  end if;
  v_streak := l.streak;
  d := l.last_day + 1;
  while d <= public.atl_today() - 1 loop
    v_streak := v_streak + 1;
    insert into public.daily_pit_stops (user_id, day, streak, points) values (v_uid, d, v_streak, 0);
    d := d + 1;
  end loop;
  insert into public.pit_stop_restores (user_id, restored_streak, paid_points) values (v_uid, v_streak, v_cost);
  if v_cost > 0 then
    insert into public.point_ledger (user_id, delta, reason, note) values (v_uid, -v_cost, 'streak_restore', 'Restored a ' || v_streak || '-day Pit Stop streak');
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'streak', v_streak,
    'paid', v_cost,
    'balance', public.points_balance(v_uid),
    'free_at', (select max(used_at) + make_interval(days => coalesce(s.member_restore_days, 30)) from public.pit_stop_restores where user_id = v_uid and paid_points = 0),
    'points_at', (select max(used_at) + make_interval(days => coalesce(s.restore_points_days, 7)) from public.pit_stop_restores where user_id = v_uid and paid_points > 0)
  );
end;
$$;
revoke execute on function public.restore_pit_stop(boolean) from public, anon;
grant execute on function public.restore_pit_stop(boolean) to authenticated;
