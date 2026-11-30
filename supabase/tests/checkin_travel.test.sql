-- 142: check-ins too far from your last one to have driven there are refused
-- and flagged for admins.
begin;

select tests.user('racer');
select tests.user('honest');
select tests.user('boss', true, true);
select tests.logout();

-- Three meets happening now: two in Atlanta (5 miles apart), one in Savannah (~220 mi).
insert into public.events (id, title, start_at, end_at, location, lat, lng, created_at) values
  ('00000000-0000-0000-0000-0000000f0001', 'Atlanta Meet', now() - interval '1 hour', now() + interval '2 hours', 'Lot A', 33.750, -84.390, now() - interval '3 days'),
  ('00000000-0000-0000-0000-0000000f0002', 'Savannah Meet', now() - interval '1 hour', now() + interval '2 hours', 'Lot S', 32.080, -81.090, now() - interval '3 days'),
  ('00000000-0000-0000-0000-0000000f0003', 'Midtown Meet', now() - interval '1 hour', now() + interval '2 hours', 'Lot M', 33.822, -84.390, now() - interval '3 days'),
  ('00000000-0000-0000-0000-0000000f0004', 'Buckhead Meet', now() - interval '1 hour', now() + interval '2 hours', 'Lot B', 33.840, -84.380, now() - interval '3 days');
update public.points_settings set base_meet_points = 5;

-- Checked in at Atlanta 20 minutes ago.
insert into public.meet_checkins (user_id, event_id, occurrence, distance_m, created_at) values
  (tests.id('racer'), '00000000-0000-0000-0000-0000000f0001', public.atl_today(), 10, now() - interval '20 minutes'),
  (tests.id('honest'), '00000000-0000-0000-0000-0000000f0001', public.atl_today(), 10, now() - interval '20 minutes');

select tests.login(tests.id('racer'));
create temp table r1 as select public.check_in_at_meet('00000000-0000-0000-0000-0000000f0002', null, 32.080, -81.090, 10) as j;
grant select on r1 to authenticated;
select tests.eq((select j->>'status' from r1), 'too_far_apart', '220 miles in 20 minutes is refused');
select tests.eq((select j->>'prev_title' from r1), 'Atlanta Meet', 'naming the last meet');
select tests.ok((select (j->>'miles')::int between 200 and 240 and (j->>'minutes')::int between 19 and 21 from r1), 'with the miles and minutes');
select tests.eq((select count(*) from public.meet_checkins where user_id = auth.uid())::int, 1, 'nothing is checked in');
select tests.eq((select count(*) from public.point_ledger where user_id = auth.uid())::int, 0, 'or paid');
select tests.fails($$ select * from public.checkin_flags $$, 'permission denied', 'members can''t see the flags');
select tests.fails($$ delete from public.checkin_flags $$, 'permission denied', 'or clear them');
select tests.fails($$ select public.admin_checkin_flags(30) $$, 'admins_only', 'or the admin list');

select tests.login(tests.id('honest'));
select tests.eq((public.check_in_at_meet('00000000-0000-0000-0000-0000000f0003', null, 33.822, -84.390, 10))->>'status', 'ok', 'about 5 miles in 20 minutes is fine');
select tests.logout();

-- A voided check-in doesn't count as "where you were".
update public.meet_checkins set voided_at = now() where user_id = tests.id('racer');
select tests.login(tests.id('racer'));
select tests.eq((public.check_in_at_meet('00000000-0000-0000-0000-0000000f0002', null, 32.080, -81.090, 10))->>'status', 'ok', 'once the earlier check-in is voided, it no longer blocks');
-- Nor does one more than 12 hours old.
select tests.logout();
update public.meet_checkins set created_at = now() - interval '13 hours' where user_id = tests.id('honest');
select tests.login(tests.id('honest'));
select tests.eq((public.check_in_at_meet('00000000-0000-0000-0000-0000000f0002', null, 32.080, -81.090, 10))->>'status', 'ok', 'a check-in from yesterday doesn''t matter');
-- And from the new check-in on: Savannah to Buckhead a minute later doesn't add up.
select tests.eq((public.check_in_at_meet('00000000-0000-0000-0000-0000000f0004', null, 33.840, -84.380, 10))->>'status', 'too_far_apart', 'Savannah to Buckhead straight away is refused too');
select tests.logout();

select tests.login(tests.id('boss'));
create temp table fl as select public.admin_checkin_flags(30) as j;
grant select on fl to authenticated;
select tests.eq((select jsonb_array_length(j) from fl), 2, 'admins see each refusal');
select tests.eq((select j->0->>'from' from fl), 'Savannah Meet', 'newest first, from and to');
select tests.eq((select j->1->>'to' from fl), 'Savannah Meet', 'the racer''s attempt');
select tests.ok((select j->0->>'username' is not null and (j->0->>'times')::int = 1 from fl), 'with who and how many times');
select tests.login(null);
select tests.fails($$ select public.admin_checkin_flags(30) $$, 'permission denied', 'signed out, nothing');
select tests.logout();

rollback;

-- Hosts can move their meet's pin at any time, so "where you were" is the
-- pin when you checked in, not wherever the host has dragged it since.
begin;

select tests.user('host2');
select tests.user('rider');
select tests.user('faker');
select tests.logout();
insert into public.events (id, title, start_at, end_at, location, lat, lng, created_at, created_by) values
  ('00000000-0000-0000-0000-0000000f0011', 'Host2 Atlanta Meet', now() - interval '1 hour', now() + interval '2 hours', 'Lot A', 33.750, -84.390, now() - interval '3 days', tests.id('host2')),
  ('00000000-0000-0000-0000-0000000f0012', 'Savannah Meet 2', now() - interval '1 hour', now() + interval '2 hours', 'Lot S', 32.080, -81.090, now() - interval '3 days', null),
  ('00000000-0000-0000-0000-0000000f0013', 'Midtown Meet 2', now() - interval '1 hour', now() + interval '2 hours', 'Lot M', 33.822, -84.390, now() - interval '3 days', null);
update public.points_settings set base_meet_points = 5;
-- Both check in at Atlanta for real, then it's 20 minutes later.
select tests.login(tests.id('rider'));
select tests.eq((public.check_in_at_meet('00000000-0000-0000-0000-0000000f0011', null, 33.750, -84.390, 10))->>'status', 'ok', 'rider checks in at Atlanta');
select tests.login(tests.id('faker'));
select tests.eq((public.check_in_at_meet('00000000-0000-0000-0000-0000000f0011', null, 33.750, -84.390, 10))->>'status', 'ok', 'faker checks in at Atlanta');
select tests.logout();
update public.meet_checkins set created_at = now() - interval '20 minutes' where event_id = '00000000-0000-0000-0000-0000000f0011';

-- The host drags the Atlanta pin to Savannah after both checked in.
select tests.login(tests.id('host2'));
update public.events set lat = 32.080, lng = -81.090 where id = '00000000-0000-0000-0000-0000000f0011';
select tests.logout();

select tests.login(tests.id('rider'));
select tests.eq((public.check_in_at_meet('00000000-0000-0000-0000-0000000f0013', null, 33.822, -84.390, 10))->>'status', 'ok',
  'a host moving their pin afterwards can''t get a member''s honest next check-in refused and flagged');
select tests.login(tests.id('faker'));
select tests.eq((public.check_in_at_meet('00000000-0000-0000-0000-0000000f0012', null, 32.080, -81.090, 10))->>'status', 'too_far_apart',
  'nor can a friendly host move the pin to wave a faked check-in through');
select tests.logout();

-- One account retrying a refused check-in (15 tries an hour, every hour)
-- mustn't push other members out of the admins' list.
select tests.user('boss2', true, true);
insert into public.checkin_flags (user_id, event_id, prev_event_id, miles, minutes, created_at)
values (tests.id('rider'), '00000000-0000-0000-0000-0000000f0012', '00000000-0000-0000-0000-0000000f0011', 220, 20, now() - interval '2 days');
insert into public.checkin_flags (user_id, event_id, prev_event_id, miles, minutes, created_at)
select tests.id('faker'), '00000000-0000-0000-0000-0000000f0012', '00000000-0000-0000-0000-0000000f0011', 220, 20, now() - make_interval(mins => g * 4)
  from generate_series(1, 250) g;
select tests.login(tests.id('boss2'));
select tests.ok(exists (select 1 from jsonb_array_elements(public.admin_checkin_flags(30)) x where x->>'user_id' = tests.id('rider')::text),
  'one member flooding refusals doesn''t bury another member''s flag');
select tests.eq((select (x->>'times')::int from jsonb_array_elements(public.admin_checkin_flags(30)) x where x->>'user_id' = tests.id('faker')::text limit 1), 251,
  'the flooder shows once, with every try counted');
select tests.logout();

rollback;
