-- 169: fix "Couldn't load the member ranking" on every profile.
-- profile_standing (113) emptied its scratch table with a bare
-- `delete from _standing;`. Supabase runs app requests with safeupdate on,
-- which refuses any DELETE or UPDATE without a WHERE ("DELETE requires a
-- WHERE clause"), so the ranking failed on the live site while the local
-- tests (no safeupdate) passed. Same function, with `where true`.
-- test/sqlSafeUpdate.test.js now checks every function for this.

create or replace function public.profile_standing(p_user uuid)
returns jsonb
language plpgsql
volatile -- (it fills a scratch table)
security definer
set search_path = public
as $$
declare
  p public.profiles;
  v_since timestamptz;
  v_area text;
  v_score int;
  v_rank int;
  v_of int;
  v_top int;
begin
  select * into p from public.profiles where id = p_user;
  if not found then
    return null;
  end if;
  select coalesce(u.created_at, p.created_at) into v_since from auth.users u where u.id = p_user;
  if coalesce(p.hide_from_leaderboards, false) then
    return jsonb_build_object('member_since', coalesce(v_since, p.created_at));
  end if;

  create temp table if not exists _standing (user_id uuid, score int, area text) on commit drop;
  delete from _standing where true; -- the live server refuses a DELETE with no WHERE (safeupdate)
  insert into _standing
  select s.user_id, s.score, lower(btrim(split_part(coalesce(pr.city, ''), ',', 1)))
    from public.activity_scores(now() - interval '1 year') s
    join public.profiles pr on pr.id = s.user_id
   where s.score > 0 and not coalesce(pr.hide_from_leaderboards, false);

  v_score := coalesce((select score from _standing where user_id = p_user), 0);
  v_area := lower(btrim(split_part(coalesce(p.city, ''), ',', 1)));
  if v_area = '' or (select count(*) from _standing where area = v_area) < 20 then
    v_area := null; -- the whole of TUNR
  end if;
  select count(*) into v_of from _standing where v_area is null or area = v_area;
  select 1 + count(*) into v_rank from _standing where (v_area is null or area = v_area) and score > v_score;

  if v_score >= 30 and v_of > 0 then
    v_top := case
      when v_rank::numeric / v_of <= 0.01 then 1
      when v_rank::numeric / v_of <= 0.05 then 5
      when v_rank::numeric / v_of <= 0.10 then 10
      when v_rank::numeric / v_of <= 0.25 then 25
    end;
  end if;

  return jsonb_build_object(
    'member_since', coalesce(v_since, p.created_at),
    'score', v_score,
    'rank', case when v_score > 0 then v_rank end,
    'of', v_of,
    'top', v_top,
    'area', case when v_area is null then 'TUNR' else initcap(split_part(p.city, ',', 1)) end
  );
end;
$$;
grant execute on function public.profile_standing(uuid) to anon, authenticated;
