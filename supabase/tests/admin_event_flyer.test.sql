-- 179: admins can put a flyer on any meet, including ones nobody owns.
begin;

select tests.user('member');
select tests.user('boss', true, true);
select tests.logout();
insert into public.events (id, title, created_by, start_at)
values ('00000000-0000-0000-0000-0000000000a9', 'Imported Series', null, now() + interval '5 days');

select tests.login(tests.id('member'));
select tests.fails($$ select public.admin_set_event_flyer('00000000-0000-0000-0000-0000000000a9', 'https://tunr-gules.vercel.app/flyers/x.jpg') $$,
  'admins_only', 'members can''t set a flyer on a meet they don''t host');
select tests.logout();
select tests.fails($$ select public.admin_set_event_flyer('00000000-0000-0000-0000-0000000000a9', 'https://tunr-gules.vercel.app/flyers/x.jpg') $$,
  'admins_only', 'nor can signed-out visitors');

select tests.login(tests.id('boss'));
select public.admin_set_event_flyer('00000000-0000-0000-0000-0000000000a9', 'https://tunr-gules.vercel.app/flyers/x.jpg');
select tests.eq((select flyer_url from public.events where id = '00000000-0000-0000-0000-0000000000a9'),
  'https://tunr-gules.vercel.app/flyers/x.jpg', 'an admin puts a flyer on a meet nobody owns');
select public.admin_set_event_flyer('00000000-0000-0000-0000-0000000000a9',
  'https://sfsmalrfryveghhpyqye.supabase.co/storage/v1/object/public/event-photos/' || auth.uid() || '/1.jpg');
select tests.ok((select flyer_url like '%/event-photos/%/1.jpg' from public.events where id = '00000000-0000-0000-0000-0000000000a9'), 'or an upload');
select tests.fails($$ select public.admin_set_event_flyer('00000000-0000-0000-0000-0000000000a9', 'https://tracker.example/pixel.gif') $$,
  'event_photo_not_ours', 'even admins can''t link a picture from another site');
select tests.fails($$ select public.admin_set_event_flyer('00000000-0000-0000-0000-0000000000a8', 'https://tunr-gules.vercel.app/flyers/x.jpg') $$,
  'event_not_found', 'a meet that doesn''t exist says so');
select public.admin_set_event_flyer('00000000-0000-0000-0000-0000000000a9', null);
select tests.eq((select flyer_url from public.events where id = '00000000-0000-0000-0000-0000000000a9'), null::text, 'and can clear it');
select tests.logout();

rollback;
