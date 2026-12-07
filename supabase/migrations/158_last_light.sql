-- Last Light (arcade): one car question a day, the same for everyone. Each
-- right answer drives you further, rarer ones much further; 5 answers or 3
-- misses and you're parked. A good drive pays 1-3 points, once a day.
--
-- The questions and answers live on the server (api/_lib/lastLight*.js),
-- which reads each typed answer and records it here as the service role.
-- Members can't write a drive themselves, so miles can't be made up.
--
--   last_light_play(...)   the server records an answer, a miss, or parking
--   last_light_counts      how many drivers gave each answer that day

alter table public.point_ledger drop constraint if exists point_ledger_reason_check;
alter table public.point_ledger add constraint point_ledger_reason_check check (reason in (
  'checkin', 'rsvp_bonus', 'stay_bonus', 'streak_bonus', 'referral_bonus', 'welcome_bonus', 'game_bonus',
  'starter_profile', 'starter_car', 'starter_alerts',
  'redeem', 'refund', 'revoke', 'admin_adjust', 'purchase', 'member_bonus', 'spin_bonus', 'host_bonus',
  'photo_bonus', 'guess_bonus', 'taco_bonus', 'scratch_buy', 'scratch_win', 'daily_bonus', 'boost_bonus',
  'comeback_bonus', 'streak_restore', 'season_win', 'light_bonus'
));
create unique index if not exists point_ledger_light_once_a_day
  on public.point_ledger (user_id, occurrence) where reason = 'light_bonus';

create table if not exists public.last_light_runs (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  question text not null check (char_length(question) between 1 and 40),
  answers jsonb not null default '[]'::jsonb, -- [{ key, name, tier, miles }]
  misses int not null default 0 check (misses between 0 and 3),
  miles int not null default 0 check (miles >= 0),
  points int not null default 0,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.last_light_runs enable row level security;
drop policy if exists "drivers see their drives" on public.last_light_runs;
create policy "drivers see their drives" on public.last_light_runs for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.last_light_runs from anon, authenticated;

create table if not exists public.last_light_counts (
  day date not null,
  question text not null,
  key text not null,
  n int not null default 0,
  primary key (day, question, key)
);
alter table public.last_light_counts enable row level security; -- no policies: the server reads it
revoke all on public.last_light_counts from anon, authenticated;

-- The drive as the phone sees it.
create or replace function public.last_light_shape(r public.last_light_runs)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select jsonb_build_object('day', r.day, 'question', r.question, 'answers', r.answers, 'misses', r.misses,
                            'miles', r.miles, 'points', r.points, 'done', r.finished_at is not null);
$$;
revoke execute on function public.last_light_shape(public.last_light_runs) from public, anon, authenticated;

-- Record one move in today's drive, for p_user (the server has checked who
-- they are and what the answer is):
--   p_key given        a right answer (p_name, p_tier 1-5, p_miles)
--   p_key null         a miss
--   p_park             stop now and collect
-- → { status: ok | repeat | done | unconfirmed | bad_request, run, players }
create or replace function public.last_light_play(
  p_user uuid, p_day date, p_question text, p_key text, p_name text, p_tier int, p_miles int, p_park boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.last_light_runs;
  v_status text := 'ok';
  v_finish boolean := false;
begin
  if p_user is null or p_day is null or coalesce(p_question, '') = '' then
    return jsonb_build_object('status', 'bad_request');
  end if;
  if p_key is not null and (p_tier not between 1 and 5 or p_miles not between 0 and 100
      or char_length(p_key) not between 1 and 40 or char_length(coalesce(p_name, '')) not between 1 and 60) then
    return jsonb_build_object('status', 'bad_request');
  end if;
  if not public.email_confirmed(p_user) then
    return jsonb_build_object('status', 'unconfirmed');
  end if;

  insert into public.last_light_runs (user_id, day, question) values (p_user, p_day, p_question)
  on conflict (user_id, day) do nothing;
  select * into r from public.last_light_runs where user_id = p_user and day = p_day for update;

  if r.finished_at is not null or r.question <> p_question then
    return jsonb_build_object('status', 'done', 'run', public.last_light_shape(r));
  end if;

  if p_park then
    v_finish := true;
  elsif p_key is null then
    r.misses := r.misses + 1;
    v_finish := r.misses >= 3;
  elsif exists (select 1 from jsonb_array_elements(r.answers) a where a ->> 'key' = p_key) then
    v_status := 'repeat';
  else
    r.answers := r.answers || jsonb_build_array(jsonb_build_object('key', p_key, 'name', p_name, 'tier', p_tier, 'miles', p_miles));
    r.miles := r.miles + p_miles;
    v_finish := jsonb_array_length(r.answers) >= 5;
    insert into public.last_light_counts (day, question, key, n) values (p_day, p_question, p_key, 1)
    on conflict (day, question, key) do update set n = last_light_counts.n + 1;
  end if;

  if v_finish then
    r.finished_at := now();
    r.points := case when r.miles >= 160 then 3 when r.miles >= 70 then 2 when r.miles >= 20 then 1 else 0 end;
    if r.points > 0 then
      insert into public.point_ledger (user_id, delta, reason, occurrence, note)
      values (p_user, r.points, 'light_bonus', p_day, 'Last Light: ' || r.miles || ' miles')
      on conflict do nothing;
    end if;
  end if;

  update public.last_light_runs
     set answers = r.answers, misses = r.misses, miles = r.miles, points = r.points, finished_at = r.finished_at
   where user_id = p_user and day = p_day;

  return jsonb_build_object(
    'status', v_status,
    'run', public.last_light_shape(r),
    'players', (select count(*) from public.last_light_runs where day = p_day)
  );
end;
$$;
revoke execute on function public.last_light_play(uuid, date, text, text, text, int, int, boolean) from public, anon, authenticated;
grant execute on function public.last_light_play(uuid, date, text, text, text, int, int, boolean) to service_role;

-- For the end of a drive: how many drove that question that day, and how
-- many gave each answer. { players, counts: { key: n } }. Server only.
create or replace function public.last_light_day_stats(p_day date, p_question text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'players', (select count(*) from public.last_light_runs where day = p_day and question = p_question),
    'counts', coalesce((select jsonb_object_agg(key, n) from public.last_light_counts where day = p_day and question = p_question), '{}'::jsonb)
  );
$$;
revoke execute on function public.last_light_day_stats(date, text) from public, anon, authenticated;
grant execute on function public.last_light_day_stats(date, text) to service_role;
