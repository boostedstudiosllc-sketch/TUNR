-- 158/159: Last Light. Only the server records drives; miles, misses and
-- parking. It's just for fun: no points (159).
begin;

select tests.user('driver');
select tests.user('fresh', false);
select tests.user('other');
select tests.logout();

-- Members can't record moves or write drives themselves.
select tests.login(tests.id('driver'));
select tests.fails($$ select public.last_light_play(auth.uid(), current_date, 'brands', 'koenigsegg', 'Koenigsegg', 5, 100) $$, 'permission denied', 'members can''t score their own answers');
select tests.blocked_by_rls($$ insert into public.last_light_runs (user_id, day, question, miles) values (auth.uid(), current_date, 'brands', 500) $$, 'and can''t write a drive');
select tests.fails($$ select * from public.last_light_counts $$, 'permission denied', 'answer counts are the server''s');
select tests.login(null);
select tests.fails($$ select public.last_light_play(tests.id('driver'), current_date, 'brands', null, null, null, null) $$, 'permission denied', 'nor can anyone signed out');
select tests.logout();

-- The server (service role) plays for the driver.
create temp table d (n int, r jsonb);
insert into d select 1, public.last_light_play(tests.id('driver'), '2026-12-07', 'brands', 'toyota', 'Toyota', 1, 3);
select tests.eq((select r ->> 'status' from d where n = 1), 'ok', 'a right answer');
select tests.eq((select (r -> 'run' ->> 'miles')::int from d where n = 1), 3, 'drives its miles');
insert into d select 2, public.last_light_play(tests.id('driver'), '2026-12-07', 'brands', 'toyota', 'Toyota', 1, 3);
select tests.eq((select r ->> 'status' from d where n = 2), 'repeat', 'saying it twice is a repeat');
select tests.eq((select (r -> 'run' ->> 'misses')::int from d where n = 2), 0, 'not a miss');
insert into d select 3, public.last_light_play(tests.id('driver'), '2026-12-07', 'brands', null, null, null, null);
select tests.eq((select (r -> 'run' ->> 'misses')::int from d where n = 3), 1, 'a wrong answer is a miss');
insert into d select 4, public.last_light_play(tests.id('driver'), '2026-12-07', 'brands', 'koenigsegg', 'Koenigsegg', 3, 20);
insert into d select 5, public.last_light_play(tests.id('driver'), '2026-12-07', 'brands', 'tucker', 'Tucker', 5, 100);
select tests.eq((select (r -> 'run' ->> 'miles')::int from d where n = 5), 123, 'miles add up');
select tests.eq((select (r -> 'run' ->> 'done')::boolean from d where n = 5), false, 'still driving');
insert into d select 6, public.last_light_play(tests.id('driver'), '2026-12-07', 'brands', 'zzz', 'Bad', 9, 100);
select tests.eq((select r ->> 'status' from d where n = 6), 'bad_request', 'tiers are 1-5');
insert into d select 7, public.last_light_play(tests.id('driver'), '2026-12-07', 'brands', 'big', 'Big', 5, 500);
select tests.eq((select r ->> 'status' from d where n = 7), 'bad_request', 'no answer is worth more than 100 miles');
insert into d select 70, public.last_light_play(tests.id('driver'), '2026-12-07', 'brands', 'nul', 'Nul', null, null);
select tests.eq((select r ->> 'status' from d where n = 70), 'bad_request', 'a right answer needs a tier and miles');

-- Parking ends the drive. No points: Last Light is just for fun (159).
insert into d select 8, public.last_light_play(tests.id('driver'), '2026-12-07', 'brands', null, null, null, null, true);
select tests.eq((select (r -> 'run' ->> 'done')::boolean from d where n = 8), true, 'parked');
select tests.eq((select count(*)::int from public.point_ledger where user_id = tests.id('driver')), 0, 'a drive pays no points');
insert into d select 9, public.last_light_play(tests.id('driver'), '2026-12-07', 'brands', 'ferrari', 'Ferrari', 1, 3);
select tests.eq((select r ->> 'status' from d where n = 9), 'done', 'no more answers once parked');
select tests.eq((select (r -> 'run' ->> 'miles')::int from d where n = 9), 123, 'miles stay put');
select tests.eq((select n from public.last_light_counts where day = '2026-12-07' and key = 'toyota'), 1, 'a repeat isn''t counted twice');

-- Three misses park you.
insert into d select 10, public.last_light_play(tests.id('other'), '2026-12-07', 'brands', 'toyota', 'Toyota', 1, 3);
insert into d select 11, public.last_light_play(tests.id('other'), '2026-12-07', 'brands', null, null, null, null);
insert into d select 12, public.last_light_play(tests.id('other'), '2026-12-07', 'brands', null, null, null, null);
insert into d select 13, public.last_light_play(tests.id('other'), '2026-12-07', 'brands', null, null, null, null);
select tests.eq((select (r -> 'run' ->> 'done')::boolean from d where n = 13), true, 'three misses and you''re parked');
select tests.eq((select (r ->> 'players')::int from d where n = 13), 2, 'two drivers today');
select tests.eq((select n from public.last_light_counts where day = '2026-12-07' and key = 'toyota'), 2, 'Toyota said by both');

-- Five answers park you. A new day is a new drive.
insert into d select 20 + g, public.last_light_play(tests.id('other'), '2026-12-08', 'gone', 'k' || g, 'K' || g, 5, 100) from generate_series(1, 5) g;
select tests.eq((select (r -> 'run' ->> 'done')::boolean from d where n = 25), true, 'five answers and you''re parked');
select tests.eq((select count(*)::int from public.point_ledger where user_id = tests.id('other')), 0, 'even 500 miles pays no points');

-- Unconfirmed accounts can't drive.
select tests.eq((public.last_light_play(tests.id('fresh'), '2026-12-07', 'brands', 'toyota', 'Toyota', 1, 3)) ->> 'status', 'unconfirmed', 'confirm your email first');

-- The day's numbers, for the end of a drive (server only).
select tests.eq((public.last_light_day_stats('2026-12-07', 'brands')) ->> 'players', '2', 'two drivers on that question');
select tests.eq((public.last_light_day_stats('2026-12-07', 'brands')) -> 'counts' ->> 'toyota', '2', 'and who said what, as counts');
select tests.login(tests.id('driver'));
select tests.fails($$ select public.last_light_day_stats('2026-12-07', 'brands') $$, 'permission denied', 'members can''t pull the day''s counts');
select tests.logout();

-- Drivers see only their own drives.
select tests.login(tests.id('driver'));
select tests.eq((select count(*)::int from public.last_light_runs), 1, 'my drive only');
select tests.blocked_by_rls($$ update public.last_light_runs set miles = 999, finished_at = null where user_id = auth.uid() $$, 'and can''t add miles or reopen it');
select tests.blocked_by_rls($$ delete from public.last_light_runs where user_id = auth.uid() $$, 'or delete it to drive again');
select tests.fails($$ select public.last_light_shape(r) from public.last_light_runs r $$, 'permission denied', 'the shape helper is the server''s');
select tests.logout();
select tests.login(null);
select tests.eq((select count(*)::int from public.last_light_runs), 0, 'signed out sees no drives');
select tests.logout();

rollback;
