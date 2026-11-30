-- 147: meet recaps the morning after.
begin;

select tests.user('host');
select tests.user('alpha');
select tests.user('bravo');
select tests.user('charlie');
select tests.user('stranger');
select tests.logout();

insert into public.events (id, title, created_by, start_at, end_at, location, lat, lng) values
  ('00000000-0000-0000-0000-0000000c0001', 'Friday Night Lot', tests.id('host'), now() - interval '1 day', now() - interval '20 hours', 'Lot', 33.75, -84.39),
  ('00000000-0000-0000-0000-0000000c0002', 'Tiny Meet', tests.id('host'), now() - interval '1 day', now() - interval '20 hours', 'Lot', 33.75, -84.39);
insert into public.vehicles (owner_id, year, make, model, is_primary) values
  (tests.id('alpha'), 2019, 'Subaru', 'WRX', true), (tests.id('bravo'), 2020, 'Subaru', 'BRZ', true), (tests.id('charlie'), 2018, 'Honda', 'Civic', true);
insert into public.meet_checkins (user_id, event_id, occurrence, distance_m)
select tests.id(u), '00000000-0000-0000-0000-0000000c0001', public.atl_today() - 1, 10 from unnest(array['alpha', 'bravo', 'charlie']) u;
insert into public.meet_checkins (user_id, event_id, occurrence, distance_m) values (tests.id('alpha'), '00000000-0000-0000-0000-0000000c0002', public.atl_today() - 1, 10);
insert into public.meet_photos (event_id, user_id, photo_url) values ('00000000-0000-0000-0000-0000000c0001', tests.id('bravo'), 'https://x.supabase.co/storage/v1/object/public/meet-photos/b/1.jpg');

-- The morning job.
set local role service_role;
create temp table q as select public.queue_meet_recaps() as n;
reset role;
select tests.eq((select n from q), 4, 'the three who checked in and the host get it');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('alpha') and kind = 'meet_recap' and link like 'recap:00000000-0000-0000-0000-0000000c0001:%'), 'with a link to the recap');
select tests.ok(not exists (select 1 from public.notifications where kind = 'meet_recap' and title like '%Tiny Meet%'), 'not for a meet with fewer than 3 check-ins');
set local role service_role;
create temp table q2 as select public.queue_meet_recaps() as n;
reset role;
select tests.eq((select count(*)::int from public.notifications where user_id = tests.id('alpha') and kind = 'meet_recap'), 1, 'once');

select tests.login(tests.id('alpha'));
create temp table r as select public.meet_recap('00000000-0000-0000-0000-0000000c0001', public.atl_today() - 1) as j;
grant select on r to authenticated;
select tests.eq((select (j->>'checkins')::int from r), 3, 'how many checked in');
select tests.eq((select j->'makes'->0->>'make' from r), 'Subaru', 'the most common make first');
select tests.eq((select (j->'makes'->0->>'count')::int from r), 2, 'counted');
select tests.eq((select jsonb_array_length(j->'cars') from r), 3, 'the cars that came');
select tests.ok(not exists (select 1 from r, jsonb_array_elements(j->'cars') x where x ? 'owner_id' or x ? 'username' or x ? 'id'), 'cars only, never who');
select tests.eq((select jsonb_array_length(j->'photos') from r), 1, 'the photos');
select tests.eq((select j->>'you_were_there' from r), 'true', 'you were there');
select tests.ok((select j->'season' ? 'rank' from r), 'and your season standing');
select tests.eq((public.meet_recap('00000000-0000-0000-0000-0000000c0001'))->>'day', (public.atl_today() - 1)::text, 'no day: the latest recap');
select tests.eq((public.meet_recap('00000000-0000-0000-0000-0000000c0002', public.atl_today() - 1))->>'status', 'no_recap', 'none under 3 check-ins');
select tests.eq((public.meet_recap('00000000-0000-0000-0000-0000000c0001', public.atl_today()))->>'status', 'no_recap', 'not for today (not over yet)');
select tests.login(tests.id('stranger'));
select tests.eq((public.meet_recap('00000000-0000-0000-0000-0000000c0001', public.atl_today() - 1))->>'you_were_there', 'false', 'anyone signed in can see a recap');
select tests.fails($$ select public.queue_meet_recaps() $$, 'permission denied', 'members can''t send recaps');
select tests.login(null);
select tests.fails($$ select public.meet_recap('00000000-0000-0000-0000-0000000c0001', null) $$, 'permission denied', 'signed out, no recap');
select tests.logout();
update public.events set hidden = true where id = '00000000-0000-0000-0000-0000000c0001';
select tests.login(tests.id('alpha'));
select tests.eq((public.meet_recap('00000000-0000-0000-0000-0000000c0001', public.atl_today() - 1))->>'status', 'not_found', 'a taken-down meet has no recap');
select tests.logout();

-- 151: a recap names nobody. Car photos (their link carries the owner's id)
-- and years are left out, and so are the cars of members hidden from
-- leaderboards and of anyone blocked either way, and photos by people you
-- blocked.
select tests.user('dave');
select tests.user('shy');
select tests.user('blocker');
select tests.user('stalker');
select tests.logout();
update public.profiles set hide_from_leaderboards = true where id = tests.id('shy');
insert into public.blocks (blocker_id, blocked_id) values (tests.id('blocker'), tests.id('stalker'));
insert into public.events (id, title, created_by, start_at, end_at, location, lat, lng) values
  ('00000000-0000-0000-0000-0000000c0003', 'Sunday Lot', tests.id('host'), now() - interval '1 day', now() - interval '20 hours', 'Lot', 33.75, -84.39);
insert into public.vehicles (owner_id, year, make, model, is_primary, photo_url) values
  (tests.id('dave'), 2017, 'Nissan', 'GT-R', true, 'http://127.0.0.1:54321/storage/v1/object/public/vehicle-photos/' || tests.id('dave') || '/gtr.jpg'),
  (tests.id('shy'), 1997, 'Porsche', '993 Turbo S', true, null),
  (tests.id('blocker'), 2012, 'Tesla', 'Roadster', true, null);
insert into public.meet_checkins (user_id, event_id, occurrence, distance_m)
select tests.id(u), '00000000-0000-0000-0000-0000000c0003', public.atl_today() - 1, 10 from unnest(array['dave', 'shy', 'blocker']) u;
insert into public.meet_photos (event_id, user_id, photo_url) values
  ('00000000-0000-0000-0000-0000000c0003', tests.id('stalker'), 'https://x.supabase.co/storage/v1/object/public/meet-photos/s/1.jpg');
select tests.login(tests.id('stalker'));
create temp table r3 as select public.meet_recap('00000000-0000-0000-0000-0000000c0003', public.atl_today() - 1) as j;
grant select on r3 to authenticated;
select tests.eq((select (j->>'checkins')::int from r3), 3, 'everyone who checked in is counted');
select tests.ok((select position(tests.id('dave')::text in j::text) = 0 from r3), 'a car photo doesn''t give away whose car it is');
select tests.ok(not exists (select 1 from r3, jsonb_array_elements(j->'cars') x where x ? 'photo_url' or x ? 'year'), 'cars are make and model only, like the attendee list');
select tests.ok(not exists (select 1 from r3, jsonb_array_elements(j->'cars') x where x->>'make' = 'Tesla'), 'a member who blocked you isn''t in the cars you see');
select tests.ok(not exists (select 1 from r3, jsonb_array_elements(j->'makes') x where x->>'make' = 'Tesla'), 'or in the makes');
select tests.ok(not exists (select 1 from r3, jsonb_array_elements(j->'cars') x where x->>'make' = 'Porsche'), 'a member hidden from leaderboards isn''t listed');
select tests.ok(not exists (select 1 from r3, jsonb_array_elements(j->'makes') x where x->>'make' = 'Porsche'), 'or counted by make');
select tests.login(tests.id('blocker'));
select tests.eq((select jsonb_array_length(j->'photos') from public.meet_recap('00000000-0000-0000-0000-0000000c0003', public.atl_today() - 1) x(j)), 0, 'no photos from someone you blocked');
-- Meet photos (shown in the recap, its share card and the gallery) must be
-- TUNR uploads from your own folder, not any link (a tracking pixel, say).
select tests.login(tests.id('dave'));
select tests.fails($$ insert into public.meet_photos (event_id, user_id, photo_url) values ('00000000-0000-0000-0000-0000000c0003', auth.uid(), 'https://tracker.example/pixel.gif') $$, 'bad_photo_url', 'a meet photo can''t be a link to another site');
select tests.fails($$ insert into public.meet_photos (event_id, user_id, photo_url) values ('00000000-0000-0000-0000-0000000c0003', auth.uid(), 'http://127.0.0.1:54321/storage/v1/object/public/meet-photos/' || tests.id('shy') || '/x.jpg') $$, 'bad_photo_url', 'or someone else''s upload');
insert into public.meet_photos (event_id, user_id, photo_url) values ('00000000-0000-0000-0000-0000000c0003', auth.uid(), 'http://127.0.0.1:54321/storage/v1/object/public/meet-photos/' || auth.uid() || '/1733000000.jpg');
select tests.ok(true, 'your own upload is fine');
select tests.logout();

rollback;
