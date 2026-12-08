-- 161: notes, stories and direct messages. Who sees what, who can message
-- whom, and that nobody can pull up someone else's DMs.
begin;

select tests.user('poster');     -- posts a note and stories
select tests.user('fan');        -- follows poster
select tests.user('mutual');     -- follows poster, poster follows back
select tests.user('stranger');   -- no follows either way
select tests.user('blocked');    -- blocked by poster
select tests.user('fresh', false);
select tests.user('boss', true, true); -- an admin
select tests.logout();
insert into public.user_follows (follower_id, followee_id) values
  (tests.id('fan'), tests.id('poster')),
  (tests.id('mutual'), tests.id('poster')),
  (tests.id('poster'), tests.id('mutual')),
  (tests.id('blocked'), tests.id('poster'));
insert into public.blocks (blocker_id, blocked_id) values (tests.id('poster'), tests.id('blocked'));
insert into storage.objects (bucket_id, name) values
  ('stories', tests.id('poster')::text || '/photo-one-aaaa.jpg'),
  ('stories', tests.id('poster')::text || '/photo-two-bbbb.jpg'),
  ('stories', tests.id('stranger')::text || '/strangers-pic.jpg');

-- ---------- notes ----------
select tests.login(tests.id('poster'));
select tests.eq((public.set_profile_note('Pulling up to Cars & Coffee 🚗')) ->> 'status', 'ok', 'a note goes up');
select tests.eq((public.set_profile_note('x' || repeat('y', 60))) ->> 'status', 'bad_note', 'notes are 60 characters at most');
select tests.eq((public.set_profile_note('   ')) ->> 'status', 'bad_note', 'and not empty');
select tests.blocked_by_rls($$ insert into public.profile_notes (user_id, body, expires_at) values (auth.uid(), 'forever', now() + interval '1 year') $$, 'nobody writes a note that outlives 24 hours');
select tests.blocked_by_rls($$ update public.profile_notes set expires_at = now() + interval '1 year' $$, 'or stretches one');
select tests.login(tests.id('fresh'));
select tests.eq((public.set_profile_note('hi')) ->> 'status', 'unconfirmed', 'confirm your email first');

select tests.login(tests.id('stranger'));
select tests.eq((select body from public.profile_notes where user_id = tests.id('poster')), 'Pulling up to Cars & Coffee 🚗', 'public by default: anyone signed in sees it');
select tests.eq((public.person_social(tests.id('poster'))) ->> 'note', 'Pulling up to Cars & Coffee 🚗', 'on the profile too');
select tests.login(tests.id('blocked'));
select tests.eq((select count(*)::int from public.profile_notes where user_id = tests.id('poster')), 0, 'never to someone they blocked');
select tests.eq((public.person_social(tests.id('poster'))) ->> 'note', null, 'nor on the profile');
select tests.login(null);
select tests.fails($$ select public.person_social(gen_random_uuid()) $$, 'permission denied', 'signed-out visitors don''t get notes');

-- ---------- stories ----------
select tests.login(tests.id('poster'));
create temp table st (n int, r jsonb);
grant all on st to authenticated;
insert into st select 1, public.post_story(tests.id('poster')::text || '/photo-one-aaaa.jpg', 'Sunset run', null);
select tests.eq((select r ->> 'status' from st where n = 1), 'ok', 'a story goes up');
insert into st select 2, public.post_story(tests.id('stranger')::text || '/strangers-pic.jpg', null, null);
select tests.eq((select r ->> 'status' from st where n = 2), 'bad_photo', 'only from your own folder');
insert into st select 3, public.post_story(tests.id('poster')::text || '/never-uploaded.jpg', null, null);
select tests.eq((select r ->> 'status' from st where n = 3), 'bad_photo', 'only a photo that was really uploaded');
insert into st select 4, public.post_story(tests.id('poster')::text || '/photo-one-aaaa.jpg', null, null);
select tests.eq((select r ->> 'status' from st where n = 4), 'bad_photo', 'a photo is one story');
insert into st select 5, public.post_story(tests.id('poster')::text || '/photo-two-bbbb.jpg', repeat('c', 121), null);
select tests.eq((select r ->> 'status' from st where n = 5), 'bad_caption', 'captions are 120 characters at most');
select tests.blocked_by_rls($$ insert into public.stories (user_id, photo_path, expires_at) values (auth.uid(), 'x/y.jpg', now() + interval '1 year') $$, 'stories go up only through post_story');
select tests.blocked_by_rls($$ insert into storage.objects (bucket_id, name) values ('stories', gen_random_uuid()::text || '/not-mine.jpg') $$, 'nobody uploads into someone else''s folder');
select tests.eq((select count(*)::int from public.user_stories(tests.id('poster'))), 1, 'you see your own story');

select tests.login(tests.id('stranger'));
select tests.eq((select caption from public.user_stories(tests.id('poster')) limit 1), 'Sunset run', 'public by default: a stranger sees it');
select tests.eq((select count(*)::int from storage.objects where bucket_id = 'stories' and name like tests.id('poster')::text || '/%'), 1, 'and can open its photo, not the unposted one');
select public.mark_story_seen((select (r ->> 'id')::uuid from st where n = 1));
select tests.ok((select seen from public.user_stories(tests.id('poster')) limit 1), 'seen once looked at');
select tests.eq((select count(*)::int from public.story_viewers((select (r ->> 'id')::uuid from st where n = 1))), 0, 'only the poster sees who looked');
select tests.eq((select count(*)::int from public.story_views), 1, 'a viewer sees only their own views');

select tests.login(tests.id('blocked'));
select tests.eq((select count(*)::int from public.user_stories(tests.id('poster'))), 0, 'blocked people never see stories');
select tests.eq((select count(*)::int from public.stories where user_id = tests.id('poster')), 0, 'not even by reading the table');
select tests.eq((select count(*)::int from storage.objects where bucket_id = 'stories' and name like tests.id('poster')::text || '/%'), 0, 'or the photo');

select tests.login(tests.id('poster'));
select tests.eq((select username from public.story_viewers((select (r ->> 'id')::uuid from st where n = 1)) limit 1), 'stranger', 'the poster sees who looked');
select tests.eq((select views from public.user_stories(tests.id('poster')) limit 1), 1, 'and how many');
select tests.ok((select is_me from public.social_tray() limit 1), 'you come first in the row of circles');

-- Followers only.
insert into public.social_settings (user_id, audience) values (auth.uid(), 'followers');
select tests.login(tests.id('stranger'));
select tests.eq((select count(*)::int from public.user_stories(tests.id('poster'))), 0, 'followers only: strangers don''t see stories');
select tests.eq((select count(*)::int from public.profile_notes where user_id = tests.id('poster')), 0, 'or the note');
select tests.eq((select count(*)::int from public.social_tray() where user_id = tests.id('poster')), 0, 'or a circle in their row');
select tests.login(tests.id('fan'));
select tests.eq((select count(*)::int from public.user_stories(tests.id('poster'))), 1, 'followers do');
select tests.eq((select stories from public.social_tray() where user_id = tests.id('poster')), 1, 'in their row too, unseen');

-- People I follow back.
select tests.login(tests.id('poster'));
update public.social_settings set audience = 'mutuals' where user_id = auth.uid();
select tests.login(tests.id('fan'));
select tests.eq((select count(*)::int from public.user_stories(tests.id('poster'))), 0, 'mutuals only: a one-way follower doesn''t see them');
select tests.login(tests.id('mutual'));
select tests.eq((select count(*)::int from public.user_stories(tests.id('poster'))), 1, 'someone they follow back does');
select tests.login(tests.id('poster'));
select tests.blocked_by_rls($$ update public.social_settings set audience = 'everyone' where user_id = (select id from tests.people where name = 'fan') $$, 'nobody changes someone else''s settings');
select tests.fails($$ update public.social_settings set audience = 'nobody' where user_id = auth.uid() $$, 'check', 'only the three audiences');
update public.social_settings set audience = 'everyone' where user_id = auth.uid();

-- ---------- direct messages ----------
create temp table dm (n int, r jsonb);
grant all on dm to authenticated;

-- Someone poster follows (mutual) lands in poster's chats straight away.
select tests.login(tests.id('mutual'));
select tests.eq(public.dm_can_message(tests.id('poster')), 'chat', 'people they follow reach their chats');
insert into dm select 1, public.send_dm(tests.id('poster'), 'You going Saturday?');
select tests.eq((select r ->> 'status' from dm where n = 1), 'ok', 'a message sends');
select tests.ok((select (r ->> 'accepted')::boolean from dm where n = 1), 'straight into chats');

-- A stranger lands in requests.
select tests.login(tests.id('stranger'));
select tests.eq(public.dm_can_message(tests.id('poster')), 'request', 'everyone else lands in requests');
insert into dm select 2, public.send_dm(tests.id('poster'), 'Clean car, what wheels?');
select tests.ok(not (select (r ->> 'accepted')::boolean from dm where n = 2), 'as a request');
insert into dm select 3, public.send_dm(tests.id('poster'), 'second');
insert into dm select 4, public.send_dm(tests.id('poster'), 'third');
insert into dm select 5, public.send_dm(tests.id('poster'), 'fourth');
select tests.eq((select r ->> 'status' from dm where n = 5), 'wait_for_accept', 'three messages, then wait for an answer');
select tests.eq((select pending from public.dm_inbox() limit 1), true, 'the sender sees it as waiting');

-- A follower lands in requests unless the setting says chats.
select tests.login(tests.id('fan'));
select tests.eq(public.dm_can_message(tests.id('poster')), 'request', 'followers land in requests by default');
select tests.login(tests.id('poster'));
insert into public.social_settings (user_id) values (auth.uid()) on conflict (user_id) do nothing;
update public.social_settings set dm_followers = 'chats' where user_id = auth.uid();
select tests.login(tests.id('fan'));
select tests.eq(public.dm_can_message(tests.id('poster')), 'chat', 'or their chats, if the setting says so');

-- Not taking messages from strangers.
select tests.login(tests.id('poster'));
update public.social_settings set dm_others = 'none' where user_id = auth.uid();
select tests.login(tests.id('fresh'));
select tests.eq((public.send_dm(tests.id('poster'), 'hi')) ->> 'status', 'unconfirmed', 'confirm your email to message');
select tests.logout();
update public.account_status set confirmed_at = now() where user_id = tests.id('fresh');
update auth.users set email_confirmed_at = now() where id = tests.id('fresh');
select tests.login(tests.id('fresh'));
select tests.eq(public.dm_can_message(tests.id('poster')), 'not_accepting', 'when they don''t take requests, strangers can''t message');
select tests.eq((public.send_dm(tests.id('poster'), 'hi')) ->> 'status', 'not_accepting', 'and sending is refused');
select tests.login(tests.id('stranger'));
select tests.eq(public.dm_can_message(tests.id('poster')), 'request', 'a request already sent stays open');

-- Blocks.
select tests.login(tests.id('blocked'));
select tests.eq((public.send_dm(tests.id('poster'), 'hey')) ->> 'status', 'not_accepting', 'blocked people can''t message (without being told they''re blocked)');
select tests.login(tests.id('poster'));
select tests.eq((public.send_dm(tests.id('blocked'), 'hey')) ->> 'status', 'not_accepting', 'nor can the blocker message them');

-- The recipient's side.
select tests.login(tests.id('poster'));
select tests.eq((select count(*)::int from public.dm_inbox() where not is_request), 1, 'one chat');
select tests.eq((select count(*)::int from public.dm_inbox() where is_request), 1, 'one request');
select tests.eq((public.dm_unread()) ->> 'requests', '1', 'the badge counts the request');
select tests.eq((public.dm_unread()) ->> 'chats', '1', 'and the unread chat');
select public.dm_update((select thread_id from public.dm_inbox() where not is_request), 'read');
select tests.eq((public.dm_unread()) ->> 'chats', '0', 'reading clears it');
select tests.eq(jsonb_array_length((public.dm_thread((select thread_id from public.dm_inbox() where is_request))) -> 'messages'), 3, 'requests can be read before answering');
insert into dm select 6, public.send_dm(tests.id('stranger'), 'Thanks! BBS');
select tests.eq((select count(*)::int from public.dm_inbox() where is_request), 0, 'answering a request accepts it');

-- Nobody else sees or writes the chat.
select tests.login(tests.id('fan'));
select tests.eq((select count(*)::int from public.dm_threads), 0, 'other people don''t see the chats');
select tests.eq((select count(*)::int from public.dm_messages), 0, 'or the messages');
select tests.eq((public.dm_thread((select (r ->> 'thread')::uuid from dm where n = 1))) ->> 'status', 'not_found', 'even with the chat''s id');
select tests.blocked_by_rls($$ insert into public.dm_messages (thread_id, sender_id, body) select (r ->> 'thread')::uuid, auth.uid(), 'sneaky' from dm where n = 1 $$, 'messages go only through send_dm');
select tests.eq((public.dm_update((select (r ->> 'thread')::uuid from dm where n = 1), 'read')) ->> 'status', 'not_found', 'or mark someone else''s chat read');
select tests.login(tests.id('mutual'));
select tests.blocked_by_rls($$ update public.dm_messages set body = 'edited' $$, 'nobody edits a message');
select tests.eq((public.dm_unsend((select (r -> 'message' ->> 'id')::uuid from dm where n = 6))) ->> 'status', 'not_found', 'you can only unsend your own');
select tests.eq((public.dm_unsend((select (r -> 'message' ->> 'id')::uuid from dm where n = 1))) ->> 'status', 'ok', 'and you can unsend your own');

-- Story replies.
select tests.login(tests.id('fan'));
select tests.eq((public.send_dm(tests.id('poster'), '🔥', (select (r ->> 'id')::uuid from st where n = 1))) ->> 'status', 'ok', 'replying to a story sends a message');
select tests.eq((public.send_dm(tests.id('mutual'), '🔥', (select (r ->> 'id')::uuid from st where n = 1))) ->> 'status', 'bad_story', 'only to the person who posted it');

-- Reports: only the person a message was sent to can report it.
select tests.login(tests.id('poster'));
select tests.eq((public.report_dm((select (r -> 'message' ->> 'id')::uuid from dm where n = 2), 'Spam')) ->> 'status', 'ok', 'the recipient reports a message');
select tests.login(tests.id('boss'));
select tests.eq((public.report_dm((select (r -> 'message' ->> 'id')::uuid from dm where n = 3), 'just curious')) ->> 'status', 'not_found', 'an admin can''t report a chat they''re not in');
select tests.blocked_by_rls($$ insert into public.community_reports (target_type, target_id, reason) select 'message', r -> 'message' ->> 'id', 'peek' from dm where n = 3 $$, 'or file one directly to read it');
select tests.eq((select count(*)::int from public.community_report_queue() where target_type = 'message'), 1, 'admins see only the reported message');
select tests.ok((select preview from public.community_report_queue() where target_type = 'message') like '%Clean car%', 'with what it said');
select public.resolve_community_report('message', (select r -> 'message' ->> 'id' from dm where n = 2), 'remove');
select tests.eq((select count(*)::int from public.dm_threads), 0, 'admins still can''t read chats');
select tests.login(tests.id('poster'));
select tests.ok((public.dm_thread((select (r ->> 'thread')::uuid from dm where n = 2)))::text like '%Message removed%', 'a removed message shows as removed');

-- Story reports hide it.
insert into public.community_reports (target_type, target_id, reason) select 'story', r ->> 'id', 'not a car' from st where n = 1;
select tests.login(tests.id('boss'));
select public.resolve_community_report('story', (select r ->> 'id' from st where n = 1), 'remove');
select tests.login(tests.id('stranger'));
select tests.eq((select count(*)::int from public.user_stories(tests.id('poster'))), 0, 'a removed story is gone');

-- Clearing a chat hides it for you only.
select tests.login(tests.id('poster'));
select public.dm_update((select (r ->> 'thread')::uuid from dm where n = 1), 'clear');
select tests.eq((select count(*)::int from public.dm_inbox() where other_username = 'mutual'), 0, 'a cleared chat leaves your list');
select tests.login(tests.id('mutual'));
select tests.eq((select count(*)::int from public.dm_inbox() where other_username = 'poster'), 0, 'their own unsent message left it empty for them too');

-- Expired stories: only the server lists them for cleanup.
select tests.fails($$ select * from public.expired_stories() $$, 'permission denied', 'members can''t list stories for cleanup');
select tests.logout();
update public.stories set expires_at = now() - interval '2 hours';
select tests.eq((select count(*)::int from public.expired_stories()), 1, 'the daily job finds stories past 24 hours');
select tests.login(tests.id('fan'));
select tests.eq((select count(*)::int from public.user_stories(tests.id('poster'))), 0, 'and nobody sees them after 24 hours');

rollback;
