-- 173: found meets carry a flyer picture and a review flag.
begin;

select tests.user('member');
select tests.user('boss', true, true);
select tests.logout();

-- The loader takes the flyer and the flag; a flag always means unverified.
create temp table r as select public.import_found_meets(jsonb_build_array(
  jsonb_build_object('title', 'Flyer Meet', 'starts_local', to_char(now() at time zone 'America/New_York' + interval '3 days', 'YYYY-MM-DD') || 'T19:00',
    'location', 'Lot A, 1 Main St, Atlanta, GA', 'source_url', 'https://www.instagram.com/p/abc/',
    'flyer_url', 'https://tunr-gules.vercel.app/flyers/flyer-meet.jpg'),
  jsonb_build_object('title', 'Shaky Meet', 'starts_local', to_char(now() at time zone 'America/New_York' + interval '4 days', 'YYYY-MM-DD') || 'T09:00',
    'location', 'Somewhere, Macon, GA', 'source_url', 'https://example.com/s', 'flag', 'One listing only; no host post.'),
  jsonb_build_object('title', 'Said Unverified', 'starts_local', to_char(now() at time zone 'America/New_York' + interval '4 days', 'YYYY-MM-DD') || 'T10:00',
    'location', 'Lot B, Athens, GA', 'source_url', 'https://example.com/u', 'unverified', true),
  jsonb_build_object('title', 'Bad Flyer', 'starts_local', to_char(now() at time zone 'America/New_York' + interval '4 days', 'YYYY-MM-DD') || 'T11:00',
    'location', 'Lot C, Rome, GA', 'source_url', 'https://example.com/b', 'flyer_url', 'javascript:alert(1)')
), 'test') as v;
select tests.eq((select (v->>'new')::int from r), 3, 'three loaded');
select tests.eq((select (v->>'skipped')::int from r), 1, 'a flyer that isn''t an https link is refused');
select tests.eq((select flyer_url from public.found_meets where title = 'Flyer Meet'), 'https://tunr-gules.vercel.app/flyers/flyer-meet.jpg', 'the flyer is kept');
select tests.eq((select unverified from public.found_meets where title = 'Flyer Meet'), false, 'a plain find isn''t flagged');
select tests.eq((select unverified::text || '|' || flag from public.found_meets where title = 'Shaky Meet'), 'true|One listing only; no host post.', 'a flag marks it unverified, with the reason');
select tests.eq((select unverified from public.found_meets where title = 'Said Unverified'), true, 'unverified without a reason works too');
select tests.eq((select status from public.found_meets where title = 'Shaky Meet'), 'new', 'flagged meets still wait for an admin; nothing is listed');
select tests.eq((select count(*)::int from public.events where title in ('Flyer Meet', 'Shaky Meet')), 0, 'nothing published by loading');

-- Corrections can attach a flyer, flag, confirm, and move the start.
select tests.eq(public.correct_found_meet('Flyer Meet', (select starts_local from public.found_meets where title = 'Flyer Meet'),
  '{"flag": "Time conflict: 7 PM vs 8 PM."}'), 1, 'a correction can flag a meet');
select tests.eq((select unverified::text || '|' || flag from public.found_meets where title = 'Flyer Meet'), 'true|Time conflict: 7 PM vs 8 PM.', 'flagged with the reason');
select tests.eq(public.correct_found_meet('Shaky Meet', (select starts_local from public.found_meets where title = 'Shaky Meet'),
  '{"confirmed": true, "flyer_url": "https://tunr-gules.vercel.app/flyers/shaky.jpg"}'), 1, 'and confirm one, adding its flyer');
select tests.eq((select unverified::text || '|' || coalesce(flag, '-') || '|' || flyer_url from public.found_meets where title = 'Shaky Meet'),
  'false|-|https://tunr-gules.vercel.app/flyers/shaky.jpg', 'flag cleared, flyer set');
select tests.eq(public.correct_found_meet('Said Unverified', (select starts_local from public.found_meets where title = 'Said Unverified'),
  jsonb_build_object('starts_local', left((select starts_local from public.found_meets where title = 'Said Unverified'), 10) || 'T18:00')), 1, 'the start time can be fixed');
select tests.ok((select starts_local like '%T18:00' from public.found_meets where title = 'Said Unverified'), 'moved to 6 PM');
select tests.fails($$ select public.correct_found_meet('Flyer Meet', (select starts_local from public.found_meets where title = 'Flyer Meet'), '{"starts_local": "tomorrow"}') $$,
  'bad_start', 'a start that isn''t a date and time is refused');
select tests.fails($$ select public.correct_found_meet('Flyer Meet', (select starts_local from public.found_meets where title = 'Flyer Meet'), '{"flyer_url": "http://insecure.example/x.jpg"}') $$,
  'found_meets_flyer_url_check', 'a correction can''t set a non-https flyer');

-- Members can't see the queue or its flyers; only admins.
select tests.login(tests.id('member'));
select tests.eq((select count(*)::int from public.found_meets), 0, 'members see nothing in the queue');
select tests.fails($$ select public.correct_found_meet('Flyer Meet', '2031-01-01T00:00', '{"flag": "x"}') $$, 'permission denied', 'members can''t flag');
select tests.fails($$ select public.import_found_meets('[]'::jsonb) $$, 'permission denied', 'or load');

-- An admin adding a meet carries its flyer onto the meet.
select tests.login(tests.id('boss'));
create temp table added as select public.admin_add_found_meet((select id from public.found_meets where title = 'Shaky Meet'), 32.84, -83.63, 'Euro') as v;
select tests.eq((select v->>'status' from added), 'ok', 'added');
select tests.eq((select photo_url || '|' || flyer_url from public.events where id = (select (v->>'event_id')::uuid from added)),
  'https://tunr-gules.vercel.app/flyers/shaky.jpg|https://tunr-gules.vercel.app/flyers/shaky.jpg', 'the meet gets the flyer as its picture');
select tests.logout();

rollback;
