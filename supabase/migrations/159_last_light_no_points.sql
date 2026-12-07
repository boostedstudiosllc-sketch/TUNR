-- Last Light is just for fun: a finished drive no longer pays points.
-- The answer lists are in the public repo, so points would be easy to farm.
-- Also: a right answer with no tier or miles is a bad request (it used to
-- slip past the check and fail on the update).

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
  if p_key is not null and (coalesce(p_tier, 0) not between 1 and 5 or coalesce(p_miles, -1) not between 0 and 100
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
  end if;

  update public.last_light_runs
     set answers = r.answers, misses = r.misses, miles = r.miles, finished_at = r.finished_at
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
