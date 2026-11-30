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

rollback;
