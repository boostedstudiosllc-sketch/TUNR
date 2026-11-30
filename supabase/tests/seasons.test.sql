-- 141: seasons: meets attended per season, and the season's reward.
begin;

select tests.user('champ');
select tests.user('second');
select tests.user('tied');
select tests.user('hidden');
select tests.user('unconf', false);
select tests.user('boss', true, true);
select tests.logout();

-- Which season a day is in.
select tests.eq((select name from public.season_of('2026-12-01')), 'Winter 2026–27', 'Dec 1 starts winter 2026–27');
select tests.eq((select name from public.season_of('2027-02-28')), 'Winter 2026–27', 'Feb 28 is still that winter');
select tests.eq((select ends from public.season_of('2028-01-15')), '2028-02-29'::date, 'a leap-year winter ends Feb 29');
select tests.eq((select key from public.season_of('2027-03-01')), '2027-spring', 'Mar 1 starts spring');
select tests.eq((select name from public.season_of('2026-11-30')), 'Fall 2026', 'Nov 30 is fall');
select tests.eq((select ends from public.season_of('2027-07-04')), '2027-08-31'::date, 'summer ends Aug 31');

-- A past season (two or more back, so not the one closed at launch): meets and check-ins.
create temp table last_season as select * from public.season_of((public.atl_today() - interval '190 days')::date);
grant select on last_season to authenticated;
insert into public.events (id, title, start_at, end_at, location, lat, lng) values
  ('00000000-0000-0000-0000-00000000e001', 'Meet A', now() - interval '100 days', now() - interval '100 days' + interval '3 hours', 'Lot A', 33.75, -84.39),
  ('00000000-0000-0000-0000-00000000e002', 'Meet B', now() - interval '99 days', now() - interval '99 days' + interval '3 hours', 'Lot B', 33.76, -84.39),
  ('00000000-0000-0000-0000-00000000e003', 'Meet C', now() - interval '98 days', now() - interval '98 days' + interval '3 hours', 'Lot C', 33.77, -84.39);
insert into public.meet_checkins (user_id, event_id, occurrence, distance_m)
select tests.id(u), e, (select starts from last_season) + d, 10
  from (values ('champ', '00000000-0000-0000-0000-00000000e001'::uuid, 0), ('champ', '00000000-0000-0000-0000-00000000e002', 1), ('champ', '00000000-0000-0000-0000-00000000e003', 2),
               ('tied', '00000000-0000-0000-0000-00000000e001', 0), ('tied', '00000000-0000-0000-0000-00000000e002', 1), ('tied', '00000000-0000-0000-0000-00000000e003', 2),
               ('second', '00000000-0000-0000-0000-00000000e001', 0), ('second', '00000000-0000-0000-0000-00000000e002', 1),
               ('hidden', '00000000-0000-0000-0000-00000000e001', 0), ('hidden', '00000000-0000-0000-0000-00000000e002', 1), ('hidden', '00000000-0000-0000-0000-00000000e003', 2), ('hidden', '00000000-0000-0000-0000-00000000e003', 3),
               ('unconf', '00000000-0000-0000-0000-00000000e001', 0), ('unconf', '00000000-0000-0000-0000-00000000e002', 1), ('unconf', '00000000-0000-0000-0000-00000000e003', 2), ('unconf', '00000000-0000-0000-0000-00000000e003', 3)) v(u, e, d);
-- A voided check-in doesn't count.
insert into public.meet_checkins (user_id, event_id, occurrence, distance_m, voided_at) values (tests.id('second'), '00000000-0000-0000-0000-00000000e003', (select starts from last_season) + 2, 10, now());
-- Nor one at a meet admins pulled down (hidden), or second would tie for first.
insert into public.events (id, title, start_at, end_at, location, lat, lng, hidden) values
  ('00000000-0000-0000-0000-00000000e004', 'Fake meet', now() - interval '97 days', now() - interval '97 days' + interval '3 hours', 'Lot D', 33.78, -84.39, true);
insert into public.meet_checkins (user_id, event_id, occurrence, distance_m) values (tests.id('second'), '00000000-0000-0000-0000-00000000e004', (select starts from last_season) + 4, 10);
update public.profiles set hide_from_leaderboards = true where id = tests.id('hidden');
select public.season_row((select starts from last_season));
update public.seasons set reward_text = 'A TUNR hat', reward_points = 150 where key = (select key from last_season);

-- Members can't touch the tables or run the job.
select tests.login(tests.id('second'));
select tests.fails($$ select * from public.seasons $$, 'permission denied', 'members can''t read the tables');
select tests.fails($$ insert into public.season_winners (season_key, user_id, checkins) values ('2026-fall', auth.uid(), 99) $$, 'permission denied', 'or make themselves a winner');
select tests.fails($$ select public.finish_seasons() $$, 'permission denied', 'or finish a season');
select tests.fails($$ select public.admin_set_season_reward('2026-fall', 'x', 5000) $$, 'admins_only', 'or set the reward');
create temp table board as select public.season_leaderboard((select key from last_season)) as j;
grant select on board to authenticated;
select tests.eq((select j->'rows'->0->>'checkins' from board), '3', 'most meets first');
select tests.eq((select count(*) from board, jsonb_array_elements(j->'rows') r where (r->>'rank')::int = 1)::int, 2, 'ties share first place');
select tests.eq((select (j->'me'->>'checkins')::int from board), 2, 'a voided check-in doesn''t count');
select tests.eq((select (j->'me'->>'rank')::int from board), 3, 'nor one at a hidden (pulled-down) meet');
select tests.ok(not exists (select 1 from board, jsonb_array_elements(j->'rows') r where r->>'user_id' in (tests.id('hidden')::text, tests.id('unconf')::text)), 'hidden and unconfirmed accounts aren''t on it');
select tests.eq((select j->'season'->>'reward_text' from board), 'A TUNR hat', 'the reward shows');
select tests.ok((select (j->'season'->>'days_left') is not null from public.season_leaderboard() j(j)), 'this season works without a key');
select tests.login(null);
select tests.fails($$ select public.season_leaderboard() $$, 'permission denied', 'signed-out visitors can''t see it');
select tests.logout();

-- The season ends: first place (both tied) wins.
select tests.ok(public.finish_seasons() >= 2, 'the job finishes the season');
select tests.eq((select count(*) from public.season_winners where season_key = (select key from last_season))::int, 2, 'both tied first-place members win');
select tests.ok(exists (select 1 from public.point_ledger where user_id = tests.id('champ') and reason = 'season_win' and delta = 150), 'and get the reward points');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('tied') and kind = 'season_win' and body like '%A TUNR hat%'), 'and an alert with the prize');
select tests.ok(not exists (select 1 from public.season_winners where user_id in (tests.id('hidden'), tests.id('unconf'), tests.id('second'))), 'nobody else wins');
-- The season before launch was closed by the migration, so the first run
-- doesn't pay for check-ins made before seasons existed.
create temp table pre_launch as select * from public.season_of((select starts from public.season_of(public.atl_today())) - 1);
insert into public.meet_checkins (user_id, event_id, occurrence, distance_m) values (tests.id('second'), '00000000-0000-0000-0000-00000000e001', (select starts from pre_launch) + 1, 10);
select public.season_row((select starts from pre_launch));
select public.finish_seasons();
select tests.ok(exists (select 1 from public.seasons where key = (select key from pre_launch) and finished_at is not null), 'the season before launch starts out closed');
select tests.ok(not exists (select 1 from public.season_winners where season_key = (select key from pre_launch)), 'so nobody is paid for check-ins from before seasons existed');
select tests.eq(public.finish_seasons(), 0, 'once');
select tests.ok(exists (select 1 from public.seasons where key = (select key from last_season) and finished_at is not null), 'the season is closed');

-- Admins.
select tests.login(tests.id('boss'));
select tests.eq((public.admin_set_season_reward((select key from last_season), 'more', 10))->>'status', 'finished', 'a finished season''s reward can''t change');
select public.admin_seasons();
select tests.eq((public.admin_set_season_reward((select key from public.season_of((public.atl_today() + interval '3 months')::date)), 'A signed TUNR shirt', 200))->>'status', 'ok', 'admins set an upcoming season''s reward');
select public.admin_mark_season_prize_sent((select key from last_season), tests.id('champ'));
create temp table adm as select public.admin_seasons() as j;
select tests.logout();
select tests.ok(exists (select 1 from public.season_winners where user_id = tests.id('champ') and reward_sent_at is not null), 'and mark the prize sent');
select tests.ok((select jsonb_array_length(j) >= 2 from adm), 'admins see the seasons');
select tests.login(tests.id('second'));
select tests.ok((select jsonb_array_length(j->'champions') >= 2 from public.season_leaderboard() j(j)), 'everyone sees past champions');
select tests.logout();
-- A champion who later hides from leaderboards drops off the champions list.
update public.profiles set hide_from_leaderboards = true where id = tests.id('champ');
select tests.login(tests.id('second'));
select tests.ok((select not exists (select 1 from jsonb_array_elements(j->'champions') c where c->>'username' = (select username from public.profiles where id = tests.id('champ'))) from public.season_leaderboard() j(j)), 'a champion hidden from leaderboards isn''t listed');
select tests.logout();

-- Launch: Fall 2026 never pays; Winter 2026–27 is the first real season.
select tests.ok(exists (select 1 from public.seasons where key = '2026-fall' and finished_at is not null and reward_points = 0), 'Fall 2026 starts closed, with no prize');
-- Winners wait three days after a season ends.
insert into public.seasons (key, name, starts, ends) values ('2031-spring', 'Spring 2031', public.atl_today() - 60, public.atl_today() - 2) on conflict do nothing;
select public.finish_seasons();
select tests.ok(exists (select 1 from public.seasons where key = '2031-spring' and finished_at is null), 'a season that ended 2 days ago isn''t judged yet');
select tests.ok(exists (select 1 from public.notifications where kind = 'season_review' and dedupe like 'season-review:2031-spring:%'), 'admins are told to review it first');
update public.seasons set ends = public.atl_today() - 4 where key = '2031-spring';
select public.finish_seasons();
select tests.ok(exists (select 1 from public.seasons where key = '2031-spring' and finished_at is not null), 'after 3 days it''s judged');

rollback;
