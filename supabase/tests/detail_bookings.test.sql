-- 181: Boosted Detailing appointments. Only open weekdays (Thu–Sat to start),
-- within hours, no overlaps, limits, and who can see and cancel what.
begin;

select tests.user('dee');
select tests.user('ray');
select tests.user('boss', true, true);

-- Start times (Atlanta) in the coming weeks, worked out once.
create temp table slot as
with base as (select (now() at time zone 'America/New_York')::date + 3 as d),
     thu as (select d + ((4 - extract(dow from d)::int + 7) % 7) as thu from base)
select
  ((thu + time '10:00') at time zone 'America/New_York') as thu10,
  ((thu + time '11:00') at time zone 'America/New_York') as thu11,
  ((thu + time '13:00') at time zone 'America/New_York') as thu13,
  ((thu + time '08:00') at time zone 'America/New_York') as thu8,
  ((thu + time '10:30') at time zone 'America/New_York') as thu1030,
  ((thu + 1 + time '09:00') at time zone 'America/New_York') as fri9,
  ((thu + 2 + time '12:00') at time zone 'America/New_York') as sat12,
  ((thu + 2 + time '13:00') at time zone 'America/New_York') as sat13,
  ((thu + 3 + time '10:00') at time zone 'America/New_York') as sun10,
  ((thu + 4 + time '10:00') at time zone 'America/New_York') as mon10,
  ((thu + 6 + time '10:00') at time zone 'America/New_York') as wed10,
  ((thu + 7 + time '10:00') at time zone 'America/New_York') as thu10_next,
  ((thu + 70 + time '10:00') at time zone 'America/New_York') as thu10_far
from thu;
grant select on slot to anon, authenticated;
create temp table got (id uuid);
grant all on got to anon, authenticated;

-- Anyone can see which days are open.
select tests.login(null);
select tests.eq((select open_days from public.detail_booking_settings), '{4,5,6}'::smallint[],
  'open days start as Thursday, Friday and Saturday, readable signed out');
select tests.fails($$ select public.book_detail('Deep Clean', '{}', 'Civic', (select thu10 from slot), null, null, null, null, null) $$,
  'permission denied', 'signed-out visitors can''t book');
select tests.ok((select count(*) = 0 from public.detail_busy(now(), now() + interval '30 days')),
  'signed-out visitors can see busy times (none yet)');

select tests.login(tests.id('dee'));
insert into got select public.book_detail('Deep Clean', '{}', '2019 Civic Si', (select thu10 from slot), 'Marietta', '404-555-0100', null, 'Dog hair', 'test');
select tests.ok((select count(*) = 1 from got where id is not null), 'a member books Thursday 10 AM');
select tests.eq((select ends_at - starts_at from public.detail_bookings where id = (select id from got)), interval '3 hours',
  'a Deep Clean holds 3 hours');
select tests.ok(exists (select 1 from public.feedback where user_id = tests.id('dee') and topic = 'detailing' and message like 'Booked: Thursday,%'),
  'the booking lands in the admins'' inbox with its day and time');
select tests.fails($$ insert into public.detail_bookings (user_id, service, car, starts_at, ends_at) values (auth.uid(), 'Deep Clean', 'x', now() + interval '3 days', now() + interval '3 days 3 hours') $$,
  'permission denied', 'members can''t write bookings directly');
select tests.fails($$ update public.detail_bookings set starts_at = starts_at + interval '1 hour' $$,
  'permission denied', 'or move one');

-- Closed days, hours, alignment, how far ahead.
select tests.fails($$ select public.book_detail('Express Detail', '{}', 'Civic', (select wed10 from slot), null, null, null, null, null) $$,
  'detail_day_closed', 'Wednesday is unavailable');
select tests.fails($$ select public.book_detail('Express Detail', '{}', 'Civic', (select sun10 from slot), null, null, null, null, null) $$,
  'detail_day_closed', 'Sunday is unavailable');
select tests.fails($$ select public.book_detail('Express Detail', '{}', 'Civic', (select mon10 from slot), null, null, null, null, null) $$,
  'detail_day_closed', 'Monday is unavailable');
select tests.fails($$ select public.book_detail('Express Detail', '{}', 'Civic', (select thu8 from slot), null, null, null, null, null) $$,
  'detail_outside_hours', 'not before 9 AM');
select tests.fails($$ select public.book_detail('Showroom Detail', '{}', 'Civic', (select sat13 from slot), null, null, null, null, null) $$,
  'detail_outside_hours', 'a 6-hour Showroom at 1 PM would run past 6 PM');
select tests.fails($$ select public.book_detail('Express Detail', '{}', 'Civic', (select thu1030 from slot), null, null, null, null, null) $$,
  'detail_bad_time', 'start times are on the hour');
select tests.fails($$ select public.book_detail('Express Detail', '{}', 'Civic', (select thu10_far from slot), null, null, null, null, null) $$,
  'detail_too_far', 'not more than 60 days out');
select tests.fails($$ select public.book_detail('Express Detail', '{}', 'Civic', null, null, null, null, null, null) $$,
  'detail_day_closed', 'a missing time is refused');

-- What's booked.
select tests.fails($$ select public.book_detail('Wash', '{}', 'Civic', (select fri9 from slot), null, null, null, null, null) $$,
  'detail_bad_service', 'only the listed details');
select tests.fails($$ select public.book_detail('Express Detail', '{"Free wax"}', 'Civic', (select fri9 from slot), null, null, null, null, null) $$,
  'detail_bad_service', 'only the listed add-ons');
select tests.fails($$ select public.book_detail('Express Detail', '{"Engine bay","Engine bay"}', 'Civic', (select fri9 from slot), null, null, null, null, null) $$,
  'detail_bad_service', 'an add-on counts once');
select tests.fails($$ select public.book_detail('Express Detail', '{}', '  ', (select fri9 from slot), null, null, null, null, null) $$,
  'detail_need_car', 'the car is needed');
select tests.fails($$ select public.book_detail('Express Detail', '{}', 'Civic', (select fri9 from slot), null, 'call me', null, null, null) $$,
  'detail_bad_phone', 'a phone number has to look like one');
select tests.fails($$ select public.book_detail('Express Detail', '{}', 'Civic', (select fri9 from slot), null, null, 'nope', null, null) $$,
  'detail_bad_email', 'an email has to look like one');

-- Overlaps.
select tests.login(tests.id('ray'));
select tests.fails($$ select public.book_detail('Express Detail', '{}', 'WRX', (select thu11 from slot), null, null, null, null, null) $$,
  'detail_slot_taken', 'another member can''t book inside Dee''s 10 AM–1 PM');
select tests.ok(public.book_detail('Express Detail', '{}', 'WRX', (select thu13 from slot), null, null, null, null, null) is not null,
  'but 1 PM, when hers ends, is free');
select tests.eq((select count(*)::int from public.detail_busy(now(), now() + interval '30 days')), 2,
  'members see both busy times');
select tests.eq((select count(*)::int from public.detail_bookings where user_id = tests.id('dee')), 0,
  'but not whose they are');
select tests.fails($$ select public.cancel_detail_booking((select id from got)) $$,
  'detail_booking_not_found', 'and can''t cancel someone else''s');

-- Add-ons take time too: Showroom + 1 add-on at noon Saturday = 6:30 PM.
select tests.fails($$ select public.book_detail('Showroom Detail', '{"Engine bay"}', 'WRX', (select sat12 from slot), null, null, null, null, null) $$,
  'detail_outside_hours', 'add-ons add 30 minutes each');
select tests.ok(public.book_detail('Showroom Detail', '{}', 'WRX', (select sat12 from slot), null, null, null, null, null) is not null,
  'Showroom alone at noon finishes at 6 PM');
select tests.fails($$ select public.book_detail('Express Detail', '{}', 'WRX', (select fri9 from slot), null, null, null, null, null) $$,
  'detail_too_many', 'two upcoming bookings per member');

-- The owner cancels; admins hear, and the time is free again.
select tests.login(tests.id('dee'));
select public.cancel_detail_booking((select id from got));
select tests.eq((select status from public.detail_bookings where id = (select id from got)), 'cancelled', 'the member cancels their booking');
select tests.logout();
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('boss') and title = '🧽 Detail cancelled'),
  'admins are told it was cancelled');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('boss') and title = '🧽 New detail booked'),
  'and were told when it was booked');
select tests.login(tests.id('dee'));
select public.cancel_detail_booking((select id from got));
select tests.ok(true, 'cancelling twice is harmless');
select tests.login(tests.id('ray'));
select public.cancel_detail_booking((select id from public.detail_bookings where user_id = tests.id('ray') and starts_at = (select thu13 from slot)));
select tests.ok(public.book_detail('Express Detail', '{}', 'WRX', (select thu10_next from slot), null, null, null, null, null) is not null,
  'after cancelling one, a member can book another');

-- Admins see every booking, cancel any, and open or close days.
select tests.login(tests.id('boss'));
select tests.ok((select count(*) >= 3 from public.detail_bookings), 'admins see every booking');
select public.cancel_detail_booking((select id from public.detail_bookings where user_id = tests.id('ray') and starts_at = (select sat12 from slot)));
select tests.logout();
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('ray') and title = '🧽 Your detail was cancelled'),
  'a member is told when an admin cancels theirs');
select tests.login(tests.id('boss'));
select tests.fails($$ select public.set_detail_open_days('{7}') $$, 'detail_bad_days', 'days are 0 to 6');
select public.set_detail_open_days('{1,4,5,6,1}');
select tests.eq((select open_days from public.detail_booking_settings), '{1,4,5,6}'::smallint[], 'an admin opens Monday');
select tests.login(tests.id('dee'));
select tests.ok(public.book_detail('Express Detail', '{}', 'Civic', (select mon10 from slot), null, null, null, null, null) is not null,
  'and Monday can then be booked');
select tests.fails($$ select public.set_detail_open_days('{0,1,2,3,4,5,6}') $$, 'admins_only', 'members can''t change the open days');
select tests.fails($$ update public.detail_booking_settings set open_days = '{0,1,2,3,4,5,6}' $$, 'permission denied', 'not even directly');

-- Too soon: with a 30-day lead, next week is too soon.
select tests.logout();
update public.detail_booking_settings set lead_hours = 24 * 30;
select tests.login(tests.id('dee'));
select tests.fails($$ select public.book_detail('Express Detail', '{}', 'Civic', (select fri9 from slot), null, null, null, null, null) $$,
  'detail_too_soon', 'bookings need the lead time');
select tests.logout();
update public.detail_booking_settings set lead_hours = 12;

-- Booking and cancelling over and over stops at 6 a day (Dee has made 2).
select tests.login(tests.id('dee'));
do $$
declare v uuid;
begin
  for i in 0..3 loop
    v := public.book_detail('Express Detail', '{}', 'Civic', (select fri9 from slot) + make_interval(hours => i), null, null, null, null, null);
    perform public.cancel_detail_booking(v);
  end loop;
end $$;
select tests.fails($$ select public.book_detail('Express Detail', '{}', 'Civic', (select fri9 from slot) + interval '5 hours', null, null, null, null, null) $$,
  'rate_limit_detail', 'six bookings a day, cancelled or not');

select tests.logout();
rollback;
