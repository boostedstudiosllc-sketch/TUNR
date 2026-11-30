-- 👍/👎 on TUNR Help answers, to show admins which topics get weak answers.
-- Nothing a member typed is stored: the app works out a topic from a fixed
-- list on the phone, and only daily counts per topic are kept.

create table if not exists public.help_ratings (
  day date not null,
  topic text not null check (topic in ('meets', 'hosting', 'linkups', 'parts', 'garage', 'drives', 'points', 'streak', 'membership', 'shop', 'alerts', 'account', 'games', 'community', 'other')),
  up integer not null default 0 check (up >= 0),
  down integer not null default 0 check (down >= 0),
  primary key (day, topic)
);
alter table public.help_ratings enable row level security;
revoke all on public.help_ratings from public, anon, authenticated;

-- Who rated how many today (for the limit), without saying what.
create table if not exists public.help_raters (
  day date not null,
  who text not null check (char_length(who) <= 80),
  n integer not null default 0,
  primary key (day, who)
);
alter table public.help_raters enable row level security;
revoke all on public.help_raters from public, anon, authenticated;

-- → { status: ok | bad_topic | rate_limit }
-- 40 a day per member; signed-out visitors 400 a day in all.
create or replace function public.rate_help_answer(p_topic text, p_up boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_day date := public.atl_today();
  v_who text := case when auth.uid() is null then 'visitors' else 'user:' || auth.uid() end;
  v_limit int := case when auth.uid() is null then 400 else 40 end;
  v_n int;
begin
  if p_topic is null or p_topic not in ('meets', 'hosting', 'linkups', 'parts', 'garage', 'drives', 'points', 'streak', 'membership', 'shop', 'alerts', 'account', 'games', 'community', 'other') or p_up is null then
    return jsonb_build_object('status', 'bad_topic');
  end if;
  perform pg_advisory_xact_lock(hashtext('helprate:' || v_who));
  select n into v_n from public.help_raters where day = v_day and who = v_who;
  if coalesce(v_n, 0) >= v_limit then
    return jsonb_build_object('status', 'rate_limit');
  end if;
  insert into public.help_raters (day, who, n) values (v_day, v_who, 1)
  on conflict (day, who) do update set n = public.help_raters.n + 1;
  insert into public.help_ratings (day, topic, up, down) values (v_day, p_topic, case when p_up then 1 else 0 end, case when p_up then 0 else 1 end)
  on conflict (day, topic) do update set up = public.help_ratings.up + excluded.up, down = public.help_ratings.down + excluded.down;
  delete from public.help_raters where day < v_day - 2;
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function public.rate_help_answer(text, boolean) from public;
grant execute on function public.rate_help_answer(text, boolean) to anon, authenticated;

-- Admins: per topic over the last p_days, weakest first, plus questions asked.
-- → { topics: [{ topic, up, down }], questions: n }
create or replace function public.admin_help_ratings(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_from date := public.atl_today() - greatest(1, least(coalesce(p_days, 30), 365));
begin
  if not public.is_admin() then
    raise exception 'admins_only';
  end if;
  return jsonb_build_object(
    'topics', coalesce((select jsonb_agg(jsonb_build_object('topic', topic, 'up', u, 'down', d) order by d desc, u)
                          from (select topic, sum(up) as u, sum(down) as d from public.help_ratings where day > v_from group by topic) t), '[]'::jsonb),
    'questions', (select coalesce(sum(questions), 0) from public.help_usage where day > v_from)
  );
end;
$$;
revoke execute on function public.admin_help_ratings(integer) from public, anon;
grant execute on function public.admin_help_ratings(integer) to authenticated;
