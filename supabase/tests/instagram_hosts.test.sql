-- 174: other accounts' Instagram meets wait in Found meets; known hosts watched.
begin;

select tests.user('member');
select tests.user('boss', true, true);
select tests.logout();

-- The 'queued' status exists; made-up ones still don't.
insert into public.instagram_posts (media_id, status, reason) values ('ig-q-1', 'queued', 'Sent to Found meets.');
select tests.eq((select status from public.instagram_posts where media_id = 'ig-q-1'), 'queued', 'a post can be marked queued');
select tests.fails($$ insert into public.instagram_posts (media_id, status) values ('ig-q-2', 'published') $$,
  'instagram_posts_status_check', 'other statuses are still refused');

-- Known Georgia hosts are watched, and switched on.
select tests.ok((select count(*) from public.instagram_sources where username in ('gearboxpaddockclub', 'theinvtl', 'moonlightsocietyatl') and active) = 3,
  'known hosts are on the watch list');
select tests.ok((select count(*) from public.instagram_sources) >= 50, 'about fifty hosts seeded');

-- The import runs as the service role: it can queue a meet, unverified,
-- and nothing is published.
create temp table ig_item as select jsonb_build_array(jsonb_build_object(
  'title', 'IG Host Meet', 'starts_local', to_char(now() at time zone 'America/New_York' + interval '5 days', 'YYYY-MM-DD') || 'T19:00',
  'location', 'Lot Z, 9 Peach St, Atlanta, GA', 'source_url', 'https://www.instagram.com/p/hostpost/', 'instagram', 'gearboxpaddockclub',
  'flyer_url', 'https://example.supabase.co/storage/v1/object/public/event-photos/instagram/1.jpg',
  'flag', 'From Instagram: read by AI, not checked yet.')) as items;
grant select on ig_item to service_role;
set local role service_role;
create temp table ig_r as select public.import_found_meets((select items from ig_item), 'instagram') as v;
reset role;
select tests.eq((select (v ->> 'new')::int from ig_r), 1, 'the service role can queue a found meet');
select tests.eq((select unverified from public.found_meets where title = 'IG Host Meet'), true, 'queued as unverified');
select tests.eq((select count(*)::int from public.events where title = 'IG Host Meet'), 0, 'nothing published');

-- Members still can't call the loader or touch the watch list.
select tests.login(tests.id('member'));
select tests.fails($$ select public.import_found_meets('[]'::jsonb, null) $$, 'permission denied', 'a member can''t load found meets');
select tests.eq((select count(*)::int from public.instagram_sources), 0, 'a member can''t see the watch list');
select tests.logout();

rollback;
