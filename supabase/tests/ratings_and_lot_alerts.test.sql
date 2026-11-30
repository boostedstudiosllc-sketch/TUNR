-- 150: meet ratings, host reputation, lot alerts.
begin;

select tests.user('host');
select tests.user('rider');
select tests.user('enroute');
select tests.user('stranger');
select tests.user('boss', true, true);
select tests.logout();
update public.profiles set username = 'lothost' where id = tests.id('host');

insert into public.events (id, title, host, created_by, start_at, end_at, location, lat, lng) values
  ('00000000-0000-0000-0000-0000000d5001', 'Live Lot', 'lothost', tests.id('host'), now() - interval '1 hour', now() + interval '2 hours', 'Lot', 33.75, -84.39),
  ('00000000-0000-0000-0000-0000000d5002', 'Old Lot', 'lothost', tests.id('host'), now() - interval '10 days', now() - interval '10 days' + interval '3 hours', 'Lot', 33.75, -84.39);
insert into public.meet_checkins (user_id, event_id, occurrence, distance_m) values
  (tests.id('rider'), '00000000-0000-0000-0000-0000000d5001', public.atl_today(), 10),
  (tests.id('rider'), '00000000-0000-0000-0000-0000000d5002', public.atl_today() - 10, 10);
insert into public.rsvps (user_id, event_id, status) values (tests.id('enroute'), '00000000-0000-0000-0000-0000000d5001', 'going');

-- ---------- ratings ----------
select tests.login(tests.id('rider'));
select tests.eq((public.my_meet_rating('00000000-0000-0000-0000-0000000d5001'))->>'can_rate', 'true', 'you can rate a meet you checked in at');
select tests.eq((public.rate_meet('00000000-0000-0000-0000-0000000d5001', 1))->>'status', 'ok', '👍');
select tests.eq((public.rate_meet('00000000-0000-0000-0000-0000000d5001', -1, 'shut_down'))->>'status', 'ok', 'and change it to 👎, with why');
select tests.eq((public.my_meet_rating('00000000-0000-0000-0000-0000000d5001'))->>'reason', 'shut_down', 'one rating per meet day, the latest counts');
select tests.eq((public.rate_meet('00000000-0000-0000-0000-0000000d5001', 5))->>'status', 'bad_rating', 'only 👍 or 👎');
select tests.eq((public.rate_meet('00000000-0000-0000-0000-0000000d5002', 1))->>'status', 'not_there', 'ratings close 3 days after');
select tests.fails($$ select * from public.meet_ratings $$, 'permission denied', 'ratings aren''t readable one by one');
select tests.login(tests.id('stranger'));
select tests.eq((public.rate_meet('00000000-0000-0000-0000-0000000d5001', -1, 'reckless'))->>'status', 'not_there', 'only people who checked in can rate');
select tests.login(tests.id('host'));
select tests.eq((public.rate_meet('00000000-0000-0000-0000-0000000d5001', 1))->>'status', 'own_meet', 'hosts can''t rate their own meet');
select tests.logout();

-- Reputation: shown from 5 ratings; low ones are flagged to admins.
insert into public.meet_ratings (user_id, event_id, occurrence, score, reason)
select tests.id(u), '00000000-0000-0000-0000-0000000d5002', public.atl_today() - 10 - k, -1, 'reckless'
  from unnest(array['enroute', 'stranger', 'boss']) u, generate_series(0, 2) k;
select tests.login(null);
create temp table rep as select public.host_reputation('LotHost') as j;
grant select on rep to authenticated;
select tests.eq((select (j->>'ratings')::int from rep), 10, 'counted across the host''s meets (name in any case)');
select tests.eq((select j->>'shown' from rep), 'true', 'shown from 5 ratings');
select tests.eq((select (j->>'percent')::int from rep), 0, 'the share of 👍');
select tests.eq((select (j->>'shut_down')::int from rep), 1, 'with what went wrong');
select tests.eq((public.host_reputation('nobody'))->>'shown', 'false', 'a new host shows as new');
select tests.login(tests.id('rider'));
select public.rate_meet('00000000-0000-0000-0000-0000000d5001', -1, 'shut_down');
select tests.logout();
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('boss') and kind = 'host_reputation' and title like '%lothost%'), 'admins hear about a host that keeps getting 👎');

-- ---------- lot alerts ----------
select tests.login(tests.id('stranger'));
select tests.eq((public.send_lot_alert('00000000-0000-0000-0000-0000000d5001', 'police'))->>'status', 'not_host', 'only hosts send lot alerts');
select tests.login(tests.id('host'));
select tests.eq((public.send_lot_alert('00000000-0000-0000-0000-0000000d5002', 'police'))->>'status', 'not_happening', 'only while the meet is on');
select tests.eq((public.send_lot_alert('00000000-0000-0000-0000-0000000d5001', 'move'))->>'status', 'bad_place', 'moving needs the new spot');
select tests.eq((public.send_lot_alert('00000000-0000-0000-0000-0000000d5001', 'custom', ''))->>'status', 'bad_message', 'a message needs words');
create temp table la as select public.send_lot_alert('00000000-0000-0000-0000-0000000d5001', 'police') as j;
grant select on la to authenticated;
select tests.eq((select (j->>'sent')::int from la), 2, 'everyone checked in and everyone going');
select tests.eq((public.send_lot_alert('00000000-0000-0000-0000-0000000d5001', 'move', null, 'Kroger lot on Main', 33.8, -84.4))->>'status', 'too_soon', 'one every 3 minutes');
select tests.logout();
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('enroute') and kind = 'lot_alert' and title like '%police%' and body like '%Leave calmly%'), 'people on the way hear it');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('rider') and kind = 'lot_alert' and link = 'meet:00000000-0000-0000-0000-0000000d5001'), 'and those there, linking to the meet');
select tests.ok(not exists (select 1 from public.notifications where user_id = tests.id('host') and kind = 'lot_alert'), 'not the sender');
select tests.login(tests.id('stranger'));
select tests.eq((select jsonb_array_length(public.meet_lot_alerts('00000000-0000-0000-0000-0000000d5001'))), 1, 'the alert shows on the meet');
select tests.ok((select public.meet_lot_alerts('00000000-0000-0000-0000-0000000d5001')->0->'recipients' = 'null'::jsonb), 'how many got it is for hosts only');
select tests.fails($$ select * from public.lot_alerts $$, 'permission denied', 'the table is closed');
select tests.logout();

rollback;
