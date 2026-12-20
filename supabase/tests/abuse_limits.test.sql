-- Brute force and spam limits (178_abuse_limits.sql): things a signed-out
-- visitor or a member could otherwise repeat without end — guessing convoy
-- codes, filling the analytics or report tables, uploading files of any type
-- or size — and secret codes drawn from a guessable random number generator.
begin;

select tests.user('lead');
select tests.user('rider');
select tests.user('guesser');
select tests.user('snitch');
select tests.user('boss', true, true);

-- ---------- convoy codes can't be guessed by brute force ----------
select tests.login(tests.id('lead'));
create temp table cv as select (public.start_convoy('Night run')) as r;
grant select on cv to authenticated, anon;

select tests.login(tests.id('guesser'));
do $$
declare i int;
begin
  for i in 1..10 loop
    perform public.join_convoy('ZZZZZ' || i % 10);
  end loop;
end $$;
select tests.eq((public.join_convoy('ZZZZZZ'))->>'status', 'too_many_tries', '10 wrong convoy codes in an hour, then no more guesses');
select tests.eq((public.join_convoy((select r->>'code' from cv)))->>'status', 'too_many_tries', 'not even the right code gets through while locked');
select tests.eq((select count(*) from public.convoy_members where convoy_id = (select (r->>'id')::uuid from cv) and user_id = tests.id('guesser'))::int, 0, 'the guesser never joined');

select tests.login(tests.id('rider'));
select tests.eq((public.join_convoy('ZZZZZZ'))->>'status', 'not_found', 'someone else''s misses don''t lock you out');
select tests.eq((public.join_convoy((select r->>'code' from cv)))->>'status', 'ok', 'and the right code still works for them');

-- ---------- codes come from a secure random source ----------
select tests.ok(public.random_code(12) ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{12}$', 'random_code uses the no-lookalikes alphabet');
select tests.ok(public.random_code(6, 'ab') ~ '^[ab]{6}$', 'random_code takes another alphabet');
select setseed(0.42);
create temp table seeded as select public.gen_event_passcode() as a, public.gen_invite_code() as inv;
select setseed(0.42);
insert into seeded select public.gen_event_passcode(), public.gen_invite_code();
select tests.eq((select count(distinct a) from seeded)::int, 2, 'a private meet''s passcode doesn''t repeat when the database''s random() is re-seeded');
select tests.eq((select count(distinct inv) from seeded)::int, 2, 'nor does an invite code');
select tests.ok(
  not exists (
    select 1 from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('gen_event_passcode', 'gen_invite_code', 'gen_verification_code', 'new_ticket_code',
                         'start_convoy', 'create_host_invite', 'create_point_cards')
       and p.prosrc ~ 'random\(\)'),
  'passcodes, invite links, points cards, tickets and convoy codes never use random()');
select tests.ok(public.gen_verification_code() ~ '^TUNR-[A-Z0-9]{6}$', 'verification codes keep their TUNR-XXXXXX shape');
select tests.logout();
select tests.ok(public.new_ticket_code() ~ '^[A-Z0-9]{10}$', 'ticket codes keep 10 characters');
select tests.login(tests.id('boss'));
select tests.ok((select bool_and(card_code ~ '^[A-Z0-9]{12}$') from public.create_point_cards('Test cards', 10, 0, 3)), 'points cards keep 12 characters');
select tests.ok(public.create_host_invite('some_host', null, null) ~ '^[a-z0-9]{16}$', 'host invite links keep 16 characters');

-- ---------- analytics: no spoofing, no junk, no flood ----------
select tests.login(null);
select set_config('request.headers', '{"x-real-ip": "203.0.113.7"}', true);
insert into public.analytics_events (name, props, user_id) values ('meet_viewed', '{}', tests.id('lead'));
select tests.logout();
select tests.ok((select user_id from public.analytics_events order by id desc limit 1) is null, 'a signed-out visitor can''t record events as a member');

select tests.login(tests.id('rider'));
insert into public.analytics_events (name, props, user_id) values ('meet_viewed', '{}', tests.id('lead'));
select tests.logout();
select tests.eq((select user_id from public.analytics_events order by id desc limit 1), tests.id('rider'), 'a member''s events are always their own');

select tests.login(null);
select tests.fails($$ insert into public.analytics_events (name) values ('<script>') $$, 'bad_analytics_event', 'event names are short snake_case words');
select tests.fails($$ insert into public.analytics_events (name, props) values ('search', jsonb_build_object('q', repeat('x', 5000))) $$, 'bad_analytics_event', 'event details are kept small');
select tests.fails($$ insert into public.analytics_events (name, props) values ('search', '[1,2]') $$, 'bad_analytics_event', 'event details are an object');
do $$
begin
  insert into public.analytics_events (name) select 'meet_viewed' from generate_series(1, 299);
end $$;
select tests.fails($$ insert into public.analytics_events (name) values ('meet_viewed') $$, 'rate_limit_analytics', '300 events an hour from one signed-out address, then no more');
select set_config('request.headers', '{"x-real-ip": "198.51.100.9"}', true);
insert into public.analytics_events (name) values ('meet_viewed');
select tests.ok(true, 'another address still records');

select tests.login(tests.id('snitch'));
do $$
begin
  insert into public.analytics_events (name) select 'meet_viewed' from generate_series(1, 600);
end $$;
select tests.fails($$ insert into public.analytics_events (name) values ('meet_viewed') $$, 'rate_limit_analytics', '600 events an hour from one member, then no more');

-- ---------- reports can't be used to flood the admins ----------
select tests.logout();
create temp table many_meets as
  select gen_random_uuid() as id, n from generate_series(1, 40) n;
grant select on many_meets to authenticated;
-- (the meet-posting limits aren't what's tested here)
set local session_replication_role = replica;
insert into public.events (id, title, created_by, start_at)
  select id, 'Meet ' || n, tests.id('lead'), now() + interval '2 days' from many_meets;
set local session_replication_role = origin;

select tests.login(tests.id('snitch'));
do $$
declare m record;
begin
  for m in select id from many_meets order by n limit 10 loop
    insert into public.reports (event_id, reporter_id, reason) values (m.id, tests.id('snitch'), 'spam');
  end loop;
end $$;
select tests.fails(format($$ insert into public.reports (event_id, reporter_id, reason) values ('%s', '%s', 'spam') $$,
  (select id from many_meets where n = 11), tests.id('snitch')), 'rate_limit_reports', '10 meet reports an hour, then no more');

do $$
declare i int;
begin
  for i in 1..20 loop
    insert into public.community_reports (target_type, target_id, reason) values ('post', 'fake-' || i, 'spam');
  end loop;
end $$;
select tests.fails($$ insert into public.community_reports (target_type, target_id, reason) values ('post', 'fake-21', 'spam') $$,
  'rate_limit_reports', '20 community reports an hour, then no more');

select tests.login(tests.id('boss'));
do $$
declare i int;
begin
  for i in 1..25 loop
    insert into public.community_reports (target_type, target_id, reason) values ('post', 'admin-' || i, 'checking');
  end loop;
end $$;
select tests.ok(true, 'admins aren''t limited');

-- ---------- uploads: images only, sized, and a daily cap ----------
select tests.logout();
select tests.ok(not exists (select 1 from storage.buckets where file_size_limit is null or allowed_mime_types is null),
  'every storage bucket has a size limit and a list of allowed file types');
select tests.ok(not exists (select 1 from storage.buckets b, unnest(b.allowed_mime_types) t
                            where t !~ '^(image/(jpeg|png|webp|gif|heic|heif|avif)|application/pdf)$'),
  'only photos (and PDF receipts) can be uploaded: no SVG, HTML or scripts');
select tests.ok(not exists (select 1 from storage.buckets b, unnest(b.allowed_mime_types) t
                            where t = 'application/pdf' and b.id <> 'receipts'), 'PDFs only for receipts');
select tests.ok((select max(file_size_limit) from storage.buckets) <= 10485760, 'nothing over 10 MB');

select tests.login(tests.id('rider'));
do $$
begin
  insert into storage.objects (bucket_id, name)
    select 'meet-photos', tests.id('rider') || '/' || n || '.jpg' from generate_series(1, 200) n;
end $$;
select tests.blocked_by_rls(format($$ insert into storage.objects (bucket_id, name) values ('avatars', '%s/one-more.jpg') $$, tests.id('rider')),
  '200 uploads a day per member, then storage says no');
select tests.login(tests.id('lead'));
insert into storage.objects (bucket_id, name) values ('avatars', tests.id('lead') || '/me.jpg');
select tests.ok(true, 'other members still upload');

rollback;
