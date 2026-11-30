-- 139: drives, stats, the miles leaderboard, convoy car looks.
begin;

select tests.user('driver');
select tests.user('rival');
select tests.user('hidden');
select tests.user('blocked');
select tests.user('newbie', false);
select tests.user('grinder');
select tests.logout();
insert into public.vehicles (id, owner_id, make, model, year, game_color, game_body) values
  ('00000000-0000-0000-0000-0000000d0001', tests.id('driver'), 'Subaru', 'WRX', 2019, '#1E40AF', 'sedan'),
  ('00000000-0000-0000-0000-0000000d0002', tests.id('rival'), 'Honda', 'Civic', 2020, null, null);
update public.profiles set hide_from_leaderboards = true where id = tests.id('hidden');

-- A ~10.4 mile drive north up the Downtown Connector, 20 minutes.
create temp table r as select jsonb_agg(jsonb_build_array(33.70 + g * 0.0015, -84.39)) as route from generate_series(0, 100) g;
grant select on r to authenticated;

select tests.login(tests.id('driver'));
create temp table s1 as select public.save_drive('00000000-0000-0000-0000-0000000d0001', now() - interval '30 minutes', now() - interval '10 minutes', (select route from r), 'Morning run') as j;
grant select on s1 to authenticated;
select tests.eq((select j->>'status' from s1), 'ok', 'a drive is saved');
select tests.ok((select (j->>'distance_m')::int between 16500 and 17000 from s1), 'the distance is worked out from the route (about 10.4 mi)');
select tests.ok((select jsonb_array_length(preview) <= 42 from public.drives where id = (select (j->>'id')::uuid from s1)), 'with a short preview for the list');
select tests.eq((public.save_drive(null, now() - interval '25 minutes', now() - interval '15 minutes', (select route from r)))->>'status', 'overlaps', 'not two drives at the same time');
select tests.eq((public.save_drive(null, now() - interval '3 minutes', now() - interval '2 minutes', (select route from r)))->>'status', 'not_a_drive', '10 miles in a minute isn''t a drive');
select tests.eq((public.save_drive(null, now() - interval '9 minutes', now() - interval '8 minutes', '[[33.7,-84.39],[33.7001,-84.39]]'))->>'status', 'too_short', 'a few feet isn''t a drive');
select tests.eq((public.save_drive(null, now() - interval '9 minutes', now() - interval '8 minutes', '[[33.7,-84.39]]'))->>'status', 'bad_route', 'a route needs two points');
select tests.eq((public.save_drive(null, now() - interval '9 minutes', now() - interval '8 minutes', '[[95,-84.39],[33.7,-84.39]]'))->>'status', 'bad_route', 'real coordinates only');
select tests.eq((public.save_drive(null, now() - interval '9 minutes', now() - interval '8 minutes', '"nope"'))->>'status', 'bad_route', 'a list of points');
select tests.eq((public.save_drive('00000000-0000-0000-0000-0000000d0002', now() - interval '9 hours', now() - interval '8 hours', (select route from r)))->>'status', 'not_your_car', 'only your own car');
select tests.eq((public.save_drive(null, now() - interval '3 days', now() - interval '3 days' + interval '20 minutes', (select route from r)))->>'status', 'bad_times', 'not days later');
select tests.eq((public.save_drive(null, now() + interval '1 hour', now() + interval '2 hours', (select route from r)))->>'status', 'bad_times', 'not in the future');
select tests.eq((public.save_drive(null, now() - interval '9 minutes', now() - interval '8 minutes', '[[1e400,-84.39],[33.7,-84.39]]'))->>'status', 'bad_route', 'absurd numbers are a bad route, not a server error');
select tests.eq((public.save_drive(null, now() - interval '9 minutes', now() - interval '8 minutes', '[["33.7",-84.39],[33.71,-84.39]]'))->>'status', 'bad_route', 'numbers only, not text');
select tests.eq((public.save_drive(null, now() - interval '9 minutes', now() - interval '8 minutes', '[[[33.7],-84.39],[33.71,-84.39]]'))->>'status', 'bad_route', 'no nested lists');
select tests.eq((public.save_drive(null, now() - interval '9 minutes', now() - interval '8 minutes', '[[33.7,-84.39,1700000000],[33.71,-84.39,1700000060]]'))->>'status', 'bad_route', 'just [lat, lng]: no time (so no speed) at each point');
select tests.eq((public.save_drive(null, now() - interval '47 hours', now() - interval '35 hours', (select jsonb_agg(jsonb_build_array(20 + g * 0.29, -84.39)) from generate_series(0, 50) g)))->>'status', 'not_a_drive', 'never more than 900 miles in one drive');
select tests.eq((public.save_drive(null, now() - interval '9 minutes', now() - interval '8 minutes', (select jsonb_agg(jsonb_build_array(33.7 + g * 0.00001, -84.39)) from generate_series(0, 2500) g)))->>'status', 'bad_route', 'at most 2,500 points');
select tests.fails($$ insert into public.drives (user_id, started_at, ended_at, distance_m, route, preview) values (auth.uid(), now() - interval '2 hours', now() - interval '1 hour', 999999, '[]', '[]') $$, 'permission denied', 'drives go through save_drive (no made-up miles)');
select tests.fails($$ update public.drives set distance_m = 999999 $$, 'permission denied', 'and can''t be changed');
select public.save_drive(null, now() - interval '5 hours', now() - interval '4 hours 30 minutes', (select route from r));
create temp table st as select public.my_drive_stats() as j;
grant select on st to authenticated;
select tests.eq((select (j->>'drives')::int from st), 2, 'stats: drives');
select tests.ok((select (j->>'miles')::numeric between 20.5 and 21.2 from st), 'miles');
select tests.ok((select (j->>'hours')::numeric between 0.8 and 0.9 from st), 'hours');
select tests.eq((select jsonb_array_length(j->'by_car') from st), 2, 'miles per car (and "no car picked")');
select tests.ok((select j->'longest'->>'id' is not null from st), 'the longest drive');
select public.rename_drive((select (j->>'id')::uuid from s1), '  Sunday cruise  ');
select tests.eq((select title from public.drives where id = (select (j->>'id')::uuid from s1)), 'Sunday cruise', 'drives can be renamed');

-- Others: can't see your drives, have their own.
select tests.login(tests.id('rival'));
select tests.eq((select count(*) from public.drives)::int, 0, 'nobody else sees your routes');
select public.rename_drive((select (j->>'id')::uuid from s1), 'mine now');
delete from public.drives;
select public.save_drive('00000000-0000-0000-0000-0000000d0002', now() - interval '40 minutes', now() - interval '20 minutes', (select route from r));
select tests.login(tests.id('hidden'));
select public.save_drive(null, now() - interval '40 minutes', now() - interval '20 minutes', (select route from r));
select tests.login(tests.id('blocked'));
select public.save_drive(null, now() - interval '40 minutes', now() - interval '20 minutes', (select route from r));
-- An account that never confirmed its email (a throwaway) can keep drives, but isn't on the board.
select tests.login(tests.id('newbie'));
select tests.eq((public.save_drive(null, now() - interval '40 minutes', now() - interval '20 minutes', (select route from r)))->>'status', 'ok', 'unconfirmed accounts can still keep drives');
-- 30 drives a day at most.
select tests.login(tests.id('grinder'));
create temp table g30 as select public.save_drive(null, now() - interval '40 hours' + g * interval '10 minutes', now() - interval '40 hours' + g * interval '10 minutes' + interval '5 minutes', (select jsonb_agg(jsonb_build_array(33.70 + k * 0.0015, -84.39)) from generate_series(0, 5) k))->>'status' as st from generate_series(1, 31) g;
grant select on g30 to authenticated;
select tests.eq((select count(*) from g30 where st = 'ok')::int, 30, '30 drives a day');
select tests.eq((select count(*) from g30 where st = 'rate_limit')::int, 1, 'then rate_limit');
select tests.logout();
select tests.eq((select title from public.drives where id = (select (j->>'id')::uuid from s1)), 'Sunday cruise', 'nobody else can rename it');
select tests.eq((select count(*) from public.drives where user_id = tests.id('driver'))::int, 2, 'or delete it');
insert into public.blocks (blocker_id, blocked_id) values (tests.id('driver'), tests.id('blocked'));

-- A drive that just ended doesn't count on the board yet.
select tests.login(tests.id('driver'));
create temp table fresh as select public.miles_leaderboard('month') as j;
grant select on fresh to authenticated;
select tests.ok((select coalesce((j->'me'->>'miles')::numeric, 0) < 11 from fresh), 'drives count a few hours after they end (the board can''t tell when you got home)');
select tests.logout();
-- Move everyone's drives back past that.
update public.drives set started_at = started_at - interval '4 hours', ended_at = ended_at - interval '4 hours' where user_id <> tests.id('grinder');

-- 1,000 miles in 24 hours at most.
select tests.login(tests.id('rival'));
create temp table far as select jsonb_agg(jsonb_build_array(30.0 + k * 0.01, -84.39)) as route from generate_series(0, 1200) k;
grant select on far to authenticated;
select tests.eq((public.save_drive(null, now() - interval '31 hours', now() - interval '23 hours', (select route from far)))->>'status', 'ok', 'a long day''s drive (about 830 mi)');
select tests.eq((public.save_drive(null, now() - interval '90 minutes', now() - interval '10 minutes', (select route from r)))->>'status', 'ok', 'and another short one');
select tests.eq((public.save_drive(null, now() - interval '250 minutes', now() - interval '105 minutes', (select jsonb_agg(jsonb_build_array(33.0 + k * 0.01, -84.39)) from generate_series(0, 260) k)))->>'status', 'too_many_miles', 'but not past 1,000 miles in 24 hours (about 180 more)');
select tests.logout();
delete from public.drives where user_id = tests.id('rival') and distance_m > 100000;

-- The leaderboard.
select tests.login(tests.id('driver'));
create temp table lb as select public.miles_leaderboard('month') as j;
grant select on lb to authenticated;
select tests.eq((select j->'rows'->0->>'username' from lb), (select username from public.profiles where id = tests.id('driver')), 'most miles first');
select tests.eq((select (j->'me'->>'rank')::int from lb), 1, 'you see your own rank');
select tests.ok(not exists (select 1 from lb, jsonb_array_elements(j->'rows') x where x->>'user_id' = tests.id('hidden')::text), 'people hidden from leaderboards aren''t on it');
select tests.ok(not exists (select 1 from lb, jsonb_array_elements(j->'rows') x where x->>'user_id' = tests.id('blocked')::text), 'nor anyone you blocked');
select tests.ok(not exists (select 1 from lb, jsonb_array_elements(j->'rows') x where x->>'user_id' = tests.id('newbie')::text), 'nor accounts that never confirmed their email (no throwaway accounts topping it)');
select tests.ok(not exists (select 1 from lb, jsonb_array_elements(j->'rows') x where exists (select 1 from jsonb_object_keys(x) k where k not in ('rank', 'user_id', 'username', 'avatar_url', 'miles', 'drives'))), 'only name, picture, miles and drives on the board (no times, routes or speeds)');
select tests.ok((select jsonb_array_length(j->'rows') >= 2 from public.miles_leaderboard('all') j(j)), 'all time works too');
select tests.ok(not exists (select 1 from lb, jsonb_array_elements(j->'rows') x where x ? 'route' or x ? 'speed'), 'no routes or speeds on the board');
select tests.login(null);
select tests.fails($$ select public.miles_leaderboard('month') $$, 'permission denied', 'signed-out visitors can''t see it');
select tests.fails($$ select * from public.drives $$, 'permission denied', 'or any drives');
select tests.logout();

-- Deleting your own drive.
select tests.login(tests.id('driver'));
delete from public.drives where id = (select (j->>'id')::uuid from s1);
select tests.eq((select count(*) from public.drives)::int, 1, 'you can delete your drive');
select tests.logout();

rollback;
