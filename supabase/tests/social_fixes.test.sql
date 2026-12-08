-- 162: fixes to 161's notes, stories and messages found in the security
-- audit. Unsending can't reset the request and per-minute limits or wipe a
-- reported message; a block isn't announced to the blocked person; stories
-- can't name a private meet; notes and stories are reported only by people
-- who can see them.
begin;

select tests.user('poster');
select tests.user('pest');      -- no follows, keeps messaging
select tests.user('chatty');    -- poster follows them: their messages land in chats
select tests.user('outsider');  -- blocked by poster after they'd chatted
select tests.user('boss', true, true);
select tests.logout();
insert into public.user_follows (follower_id, followee_id) values (tests.id('poster'), tests.id('chatty'));
insert into public.events (id, title, created_by, start_at, location, visibility) values
  ('00000000-0000-0000-0000-00000000a162', 'Secret Warehouse Meet', tests.id('boss'), now() + interval '2 days', 'Lot', 'private'),
  ('00000000-0000-0000-0000-00000000b162', 'Open Sunday Meet', tests.id('boss'), now() + interval '2 days', 'Lot', 'public');
insert into storage.objects (bucket_id, name) values
  ('stories', tests.id('pest')::text || '/peek-at-meet.jpg'),
  ('stories', tests.id('pest')::text || '/sunday-shot.jpg');

create temp table dm (n int, r jsonb);
grant all on dm to authenticated;

-- ---------- unsending doesn't reset the request limit ----------
select tests.login(tests.id('pest'));
insert into dm select 1, public.send_dm(tests.id('poster'), 'one');
insert into dm select 2, public.send_dm(tests.id('poster'), 'two');
insert into dm select 3, public.send_dm(tests.id('poster'), 'three');
select tests.eq((public.send_dm(tests.id('poster'), 'four')) ->> 'status', 'wait_for_accept', 'three messages in a request, then wait');
select public.dm_unsend((r -> 'message' ->> 'id')::uuid) from dm where n = 1;
select tests.eq((public.send_dm(tests.id('poster'), 'four again')) ->> 'status', 'wait_for_accept', 'unsending one doesn''t make room for another');

-- ---------- a reported message stays in the report after it's unsent ----------
select tests.login(tests.id('poster'));
select tests.eq((public.report_dm((select (r -> 'message' ->> 'id')::uuid from dm where n = 2), 'Harassing me')) ->> 'status', 'ok', 'the recipient reports it');
select tests.login(tests.id('pest'));
select tests.eq((public.dm_unsend((select (r -> 'message' ->> 'id')::uuid from dm where n = 2))) ->> 'status', 'ok', 'the sender can still unsend it');
select tests.login(tests.id('boss'));
select tests.ok(coalesce((select preview from public.community_report_queue() where target_type = 'message'), '') like '%@pest messaged: two%', 'but admins still see what it said');
select tests.eq((select link from public.community_report_queue() where target_type = 'message'), 'person:' || tests.id('pest')::text, 'and who sent it');
select tests.login(tests.id('poster'));
select tests.eq((select count(*)::int from public.community_reports where target_type = 'message' and snapshot is not null), 1, 'the reporter keeps their own copy (they received it)');
select tests.login(tests.id('pest'));
select tests.eq((select count(*)::int from public.community_reports), 0, 'the sender can''t see the report');
select tests.blocked_by_rls($$ update public.community_reports set snapshot = '{"body": "nothing to see"}' $$, 'or change it');
select tests.blocked_by_rls($$ insert into public.community_reports (target_type, target_id, reason, snapshot) values ('profile', gen_random_uuid()::text, 'fake', '{"body": "made up"}') $$, 'nobody writes their own copy into a report');

-- ---------- unsending doesn't reset the per-minute limit ----------
select tests.login(tests.id('chatty'));
select count(public.send_dm(tests.id('poster'), 'msg ' || g)) from generate_series(1, 20) g;
select tests.eq((public.send_dm(tests.id('poster'), 'one more')) ->> 'status', 'rate_limited', '20 messages a minute');
select count(public.dm_unsend(m.id)) from public.dm_messages m where m.sender_id = auth.uid();
select tests.eq((public.send_dm(tests.id('poster'), 'and again')) ->> 'status', 'rate_limited', 'unsending them doesn''t reset it');
select tests.blocked_by_rls($$ delete from public.dm_sends $$, 'nor can anyone clear the count');
select tests.fails($$ select count(*) from public.dm_sends $$, 'permission denied', 'or read it');

-- ---------- a block isn't announced to the blocked person ----------
select tests.login(tests.id('outsider'));
insert into dm select 10, public.send_dm(tests.id('poster'), 'Nice car');
select tests.logout();
insert into public.blocks (blocker_id, blocked_id) values (tests.id('poster'), tests.id('outsider'));
select tests.login(tests.id('outsider'));
select tests.eq((public.dm_thread((select (r ->> 'thread')::uuid from dm where n = 10))) ->> 'blocked', 'false', 'the blocked person isn''t told they''re blocked');
select tests.eq((public.send_dm(tests.id('poster'), 'hello?')) ->> 'status', 'not_accepting', 'they just can''t message');
select tests.login(tests.id('poster'));
select tests.eq((public.dm_thread((select (r ->> 'thread')::uuid from dm where n = 10))) ->> 'blocked', 'true', 'the blocker sees the chat is blocked');

-- ---------- stories can't name a private meet ----------
select tests.login(tests.id('pest'));
select tests.eq((public.post_story(tests.id('pest')::text || '/peek-at-meet.jpg', null, '00000000-0000-0000-0000-00000000a162')) ->> 'status', 'bad_meet', 'no tagging a private meet you aren''t in');
select tests.eq((select count(*)::int from public.user_stories(tests.id('pest')) where event_title = 'Secret Warehouse Meet'), 0, 'so its name never shows');
select tests.eq((public.post_story(tests.id('pest')::text || '/sunday-shot.jpg', null, '00000000-0000-0000-0000-00000000b162')) ->> 'status', 'ok', 'a public meet is fine');
select tests.eq((select event_title from public.user_stories(tests.id('pest')) limit 1), 'Open Sunday Meet', 'and shows its name');
-- The host tags their private meet; someone outside it sees the story, not the meet.
select tests.logout();
insert into storage.objects (bucket_id, name) values ('stories', tests.id('boss')::text || '/host-shot-1.jpg');
select tests.login(tests.id('boss'));
select tests.eq((public.post_story(tests.id('boss')::text || '/host-shot-1.jpg', null, '00000000-0000-0000-0000-00000000a162')) ->> 'status', 'ok', 'the host can tag their own private meet');
select tests.login(tests.id('pest'));
select tests.eq((select count(*)::int from public.user_stories(tests.id('boss'))), 1, 'outsiders still see the story');
select tests.eq((select coalesce(event_title, '-') from public.user_stories(tests.id('boss')) limit 1), '-', 'but not the private meet''s name');

-- ---------- notes and stories are reported only by people who see them ----------
select tests.login(tests.id('poster'));
select tests.eq((public.set_profile_note('Only for friends')) ->> 'status', 'ok', 'a note goes up');
insert into public.social_settings (user_id, audience) values (auth.uid(), 'followers');
select tests.login(tests.id('outsider'));
select tests.blocked_by_rls($$ insert into public.community_reports (target_type, target_id, reason) values ('note', (select id::text from tests.people where name = 'poster'), 'show me') $$, 'someone blocked can''t report a note to get it read out');
select tests.login(tests.id('boss'));
select tests.blocked_by_rls($$ insert into public.community_reports (target_type, target_id, reason) values ('note', (select id::text from tests.people where name = 'poster'), 'show me') $$, 'nor can an admin outside the audience, to read it in the queue');
select tests.eq((select count(*)::int from public.community_report_queue() where target_type = 'note'), 0, 'so it never shows in the queue');
select tests.login(tests.id('chatty'));
select tests.eq((select count(*)::int from public.profile_notes where user_id = tests.id('poster')), 0, 'chatty doesn''t follow poster, so doesn''t see it');
select tests.logout();
insert into public.user_follows (follower_id, followee_id) values (tests.id('chatty'), tests.id('poster'));
select tests.login(tests.id('chatty'));
insert into public.community_reports (target_type, target_id, reason) values ('note', tests.id('poster')::text, 'rude');
select tests.login(tests.id('boss'));
select tests.ok((select preview from public.community_report_queue() where target_type = 'note') like '%Only for friends%', 'a follower who sees it can report it, and admins see it');
-- Other reports work as before.
insert into public.community_reports (target_type, target_id, reason) values ('profile', tests.id('pest')::text, 'spam account');
select tests.eq((select count(*)::int from public.community_report_queue() where target_type = 'profile'), 1, 'profiles are still reported directly');

rollback;
