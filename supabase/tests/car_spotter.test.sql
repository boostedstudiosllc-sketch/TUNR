-- 157: car spotter limits.
begin;

select tests.user('spotter');
select tests.user('newbie', false);
select tests.user('boss', true, true);
select tests.logout();

select tests.login(tests.id('newbie'));
select tests.eq((public.start_car_id(1))->>'status', 'unconfirmed', 'confirmed accounts only');
select tests.login(tests.id('spotter'));
select tests.eq((public.start_car_id(0))->>'status', 'bad_request', 'at least one photo');
select tests.eq((public.start_car_id(4))->>'status', 'bad_request', 'at most three');
create temp table runs as select (public.start_car_id(2))->>'status' as st from generate_series(1, 13);
grant select on runs to authenticated;
select tests.eq((select count(*) from runs where st = 'ok')::int, 12, '12 checks an hour');
select tests.eq((select count(*) from runs where st = 'rate_limited')::int, 1, 'then a pause');
select tests.fails($$ select * from public.car_id_reads $$, 'permission denied', 'the log is private');
select tests.fails($$ insert into public.car_id_reads (user_id, images) values (auth.uid(), 1) $$, 'permission denied', 'and can''t be written directly');
select tests.login(tests.id('boss'));
create temp table boss_runs as select (public.start_car_id(1))->>'status' as st from generate_series(1, 15);
grant select on boss_runs to authenticated;
select tests.eq((select count(*) from boss_runs where st = 'ok')::int, 15, 'admins aren''t limited');
select tests.login(null);
select tests.fails($$ select public.start_car_id(1) $$, 'permission denied', 'signed out, no checks');
select tests.logout();

rollback;
