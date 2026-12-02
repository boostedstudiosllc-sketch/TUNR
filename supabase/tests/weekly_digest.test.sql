-- 149: the weekly digest.
begin;

select tests.user('local');
select tests.user('faraway');
select tests.user('nospot');
select tests.user('optout');
select tests.user('dormant');
select tests.user('shopowner');
select tests.user('hondashop');
select tests.user('edge');
select tests.logout();

-- Where people are, and who's been around.
insert into public.alert_settings (user_id, lat, lng, radius_miles) values
  (tests.id('local'), 33.75, -84.39, 25), (tests.id('faraway'), 32.08, -81.09, 25),
  (tests.id('edge'), 33.43, -84.39, 25); -- about 23 miles south of the meet
insert into public.alert_settings (user_id, digest) values (tests.id('optout'), false);
insert into public.member_activity (user_id, last_seen_at)
select tests.id(u), now() - interval '2 days' from unnest(array['local', 'faraway', 'nospot', 'optout', 'edge']) u
on conflict (user_id) do update set last_seen_at = excluded.last_seen_at;
insert into public.member_activity (user_id, last_seen_at) values (tests.id('dormant'), now() - interval '200 days')
on conflict (user_id) do update set last_seen_at = excluded.last_seen_at;
insert into public.vehicles (owner_id, year, make, model, is_primary) values (tests.id('local'), 2019, 'Subaru', 'WRX', true);

-- A meet in Atlanta this Saturday; a new shop for Subarus.
insert into public.events (title, start_at, end_at, location, lat, lng)
values ('Saturday Lot', ((public.atl_today() + 2) + time '19:00') at time zone 'America/New_York', ((public.atl_today() + 2) + time '22:00') at time zone 'America/New_York', 'Lot', 33.76, -84.39);
-- Only this meet counts (sample meets from older migrations can land on any weekend).
update public.events set hidden = true where title <> 'Saturday Lot';
insert into public.local_shops (owner_id, name, category, address, city, lat, lng, makes, deal_title, status, verified_at, comp_until)
values (tests.id('shopowner'), 'Boxer Works', 'tuning', '1 Main St', 'Atlanta, GA', 33.75, -84.39, '{Subaru}', '10% off', 'approved', now() - interval '1 day', now() + interval '30 days'),
       (tests.id('hondashop'), 'VTEC Barn', 'tuning', '2 Main St', 'Atlanta, GA', 33.75, -84.39, '{Honda}', '10% off', 'approved', now() - interval '1 day', now() + interval '30 days');

select tests.login(tests.id('local'));
select tests.fails($$ select public.send_weekly_digests(true) $$, 'permission denied', 'members can''t send digests');
select tests.logout();

set local role service_role;
create temp table d as select public.send_weekly_digests(false) as plain, public.send_weekly_digests(true) as forced;
reset role;
select tests.ok((select plain = 0 or extract(isodow from public.atl_today()) = 4 from d), 'only on Thursdays (unless forced)');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('local') and kind = 'digest' and title like '%meet% near you'), 'a nearby member hears about the meet near them');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('local') and kind = 'digest' and body like '%New shop for your Subaru: Boxer Works%'), 'and the new shop for their car');
select tests.ok(not exists (select 1 from public.notifications where user_id = tests.id('local') and kind = 'digest' and body like '%VTEC Barn%'), 'not a shop for another make');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('edge') and kind = 'digest' and title like '%1 meet near you%'), 'a meet just inside their radius counts');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('nospot') and kind = 'digest' and title like '%in Georgia%'), 'without a spot set, it''s Georgia-wide');
select tests.ok(not exists (select 1 from public.notifications where user_id = tests.id('faraway') and kind = 'digest'), 'nothing near Savannah, nothing sent');
select tests.ok(not exists (select 1 from public.notifications where user_id = tests.id('optout') and kind = 'digest'), 'turned off, not sent');
select tests.ok(not exists (select 1 from public.notifications where user_id = tests.id('dormant') and kind = 'digest'), 'not to people away for months (comeback nudges cover them)');
set local role service_role;
create temp table d2 as select public.send_weekly_digests(true) as again;
reset role;
select tests.eq((select count(*)::int from public.notifications where user_id = tests.id('local') and kind = 'digest'), 1, 'once a week');

rollback;
