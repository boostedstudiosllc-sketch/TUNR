-- 175: a meet's picture and flyer must be stored on TUNR (no tracking pixels).
begin;

select tests.user('ana');
create temp table u as select 'https://sfsmalrfryveghhpyqye.supabase.co/storage/v1/object/public/event-photos/' as base;
grant select on u to authenticated;

-- Set up as the server (no signed-in member): left alone, even off-site.
select tests.logout();
insert into public.events (id, title, created_by, start_at, photo_url)
values ('00000000-0000-0000-0000-0000000000f1', 'Ana''s meet', tests.id('ana'), now() + interval '2 days', 'https://legacy.example/old.jpg');
select tests.eq((select photo_url from public.events where id = '00000000-0000-0000-0000-0000000000f1'), 'https://legacy.example/old.jpg', 'server-side writes are left alone');

select tests.login(tests.id('ana'));
select tests.fails($$ update public.events set photo_url = 'https://tracker.example/pixel.gif' where id = '00000000-0000-0000-0000-0000000000f1' $$,
  'event_photo_not_ours', 'a host can''t point the meet picture at another website');
select tests.fails($$ update public.events set flyer_url = 'https://tracker.example/flyer.jpg' where id = '00000000-0000-0000-0000-0000000000f1' $$,
  'event_photo_not_ours', 'or the flyer');
select tests.fails($$ update public.events set photo_url = 'https://evil.example/storage/v1/object/public/event-photos/a/1.jpg' where id = '00000000-0000-0000-0000-0000000000f1' $$,
  'event_photo_not_ours', 'a look-alike path on another site is refused');
select tests.fails($$ update public.events set photo_url = (select base from u) || '../../avatars/x.jpg' where id = '00000000-0000-0000-0000-0000000000f1' $$,
  'event_photo_not_ours', 'no climbing out of the bucket');
select tests.fails($$ update public.events set photo_url = (select base from u) || 'a/1.jpg" onerror="alert(1)' where id = '00000000-0000-0000-0000-0000000000f1' $$,
  'event_photo_not_ours', 'no quotes or markup in the link');
select tests.fails($$ insert into public.events (title, created_by, start_at, flyer_url) values ('New', auth.uid(), now() + interval '3 days', 'http://tracker.example/f.jpg') $$,
  'event_photo_not_ours', 'not on a new meet either');

-- Editing something else keeps an old picture as it is.
update public.events set title = 'Ana''s big meet' where id = '00000000-0000-0000-0000-0000000000f1';
select tests.eq((select title from public.events where id = '00000000-0000-0000-0000-0000000000f1'), 'Ana''s big meet', 'other edits still work');

-- TUNR uploads and TUNR's saved flyers are fine.
update public.events set photo_url = (select base from u) || auth.uid() || '/1700000000.jpg',
                         flyer_url = 'https://tunr-gules.vercel.app/flyers/gearbox-gears-grinds-dec19.jpg'
 where id = '00000000-0000-0000-0000-0000000000f1';
select tests.ok((select photo_url like '%/event-photos/' || auth.uid() || '/1700000000.jpg' from public.events where id = '00000000-0000-0000-0000-0000000000f1'), 'an upload to TUNR is fine');
update public.events set photo_url = (select base from u) || 'instagram/178.jpg' where id = '00000000-0000-0000-0000-0000000000f1';
select tests.ok((select photo_url like '%/instagram/178.jpg' from public.events where id = '00000000-0000-0000-0000-0000000000f1'), 'so is an Instagram flyer TUNR stored');
update public.events set photo_url = null where id = '00000000-0000-0000-0000-0000000000f1';
select tests.eq((select photo_url from public.events where id = '00000000-0000-0000-0000-0000000000f1'), null::text, 'the picture can be removed');
select tests.logout();

select tests.eq(public.event_photo_ok('https://tunr-gules.vercel.app/flyers/../secret.jpg'), false, 'flyer links can''t climb either');
select tests.eq(public.event_photo_ok('https://tunr-gules.vercel.app.evil.example/flyers/a.jpg'), false, 'look-alike TUNR domains are refused');

rollback;
