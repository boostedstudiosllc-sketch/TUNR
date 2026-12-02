-- 153: claiming a meet, verified.
begin;

select tests.user('realhost');
select tests.user('faker');
select tests.user('vhost');
select tests.user('newbie', false);
select tests.user('boss', true, true);
select tests.logout();

-- A meet nobody owns (imported from Instagram), one a verified host's name is on, one with an owner.
insert into public.events (id, title, host, start_at, location, source, source_url) values
  ('00000000-0000-0000-0000-0000000c1a01', 'Locals & Legends', 'locals_and_legends', now() + interval '2 days', 'Roswell', 'instagram', 'https://www.instagram.com/p/x/'),
  ('00000000-0000-0000-0000-0000000c1a02', 'Big Sunday Show', 'BigShowATL', now() + interval '4 days', 'Kennesaw', 'found', 'https://example.com/show');
insert into public.events (id, title, host, created_by, start_at, location) values
  ('00000000-0000-0000-0000-0000000c1a03', 'Owned Meet', 'someone', tests.id('faker'), now() + interval '3 days', 'Lot');
insert into public.verified_hosts (host, user_id, instagram_handle) values ('BigShowATL', tests.id('vhost'), 'bigshowatl');

-- ---------- the Instagram code route ----------
select tests.login(tests.id('newbie'));
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1a01', 'locals_and_legends'))->>'status', 'unconfirmed', 'confirm your email first');
select tests.login(tests.id('realhost'));
select tests.eq((public.my_meet_claim('00000000-0000-0000-0000-0000000c1a01'))->>'claimable', 'true', 'an unowned meet can be claimed');
select tests.eq((public.my_meet_claim('00000000-0000-0000-0000-0000000c1a01'))->>'suggested_instagram', 'locals_and_legends', 'with its Instagram suggested');
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1a01', 'not a handle!'))->>'status', 'bad_instagram', 'a real handle');
create temp table c1 as select public.start_meet_claim('00000000-0000-0000-0000-0000000c1a01', '@Locals_And_Legends', 'We run it every Thursday') as j;
grant select on c1 to authenticated;
select tests.eq((select j->>'status' from c1), 'pending', 'a claim waits for an admin');
select tests.ok((select length(j->>'code') >= 6 from c1), 'with a code to put in the Instagram bio');
select tests.eq((select j->>'instagram' from c1), 'locals_and_legends', 'the handle, tidied');
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1a01', 'locals_and_legends'))->>'code', (select j->>'code' from c1), 'asking again gives the same code');
select tests.fails($$ select * from public.meet_claims $$, 'permission denied', 'claims aren''t readable directly');
-- Trying to take it over directly changes nothing (row security; checked below).
update public.events set created_by = auth.uid() where id = '00000000-0000-0000-0000-0000000c1a01';
select tests.fails($$ select public.admin_decide_meet_claim(gen_random_uuid(), true) $$, 'admins_only', 'claimants can''t approve themselves');
select tests.login(tests.id('faker'));
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1a01', 'locals_and_legends'))->>'status', 'pending', 'someone else can claim it too (admins see both)');
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1a03', 'someone'))->>'status', 'owned', 'a meet with a host on TUNR can''t be claimed');
select tests.logout();
select tests.ok((select created_by is null from public.events where id = '00000000-0000-0000-0000-0000000c1a01'), 'nothing changes hands before it''s verified, even by writing to the meet directly');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('boss') and kind = 'meet_claim'), 'admins are told');

-- An admin checks the code in the bio and approves.
select tests.login(tests.id('boss'));
create temp table q as select public.admin_meet_claims('pending') as j;
grant select on q to authenticated;
select tests.eq((select jsonb_array_length(j) from q), 2, 'admins see the claims');
select tests.eq((select (x->>'other_claims')::int from q, jsonb_array_elements(j) x where x->>'claimant' = (select username from public.profiles where id = tests.id('realhost'))), 1, 'and that the meet has another claim');
select tests.eq((public.admin_decide_meet_claim((select (x->>'id')::uuid from q, jsonb_array_elements(j) x where x->>'claimant' = (select username from public.profiles where id = tests.id('faker'))), false))->>'status', 'note_needed', 'saying no needs a reason');
select tests.eq((public.admin_decide_meet_claim((select (x->>'id')::uuid from q, jsonb_array_elements(j) x where x->>'claimant' = (select username from public.profiles where id = tests.id('realhost'))), true))->>'status', 'ok', 'approved');
select tests.logout();
select tests.ok((select created_by = tests.id('realhost') and claimed_at is not null from public.events where id = '00000000-0000-0000-0000-0000000c1a01'), 'the meet is theirs');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('realhost') and title like '%You now manage%'), 'they''re told');
select tests.ok(exists (select 1 from public.meet_claims where user_id = tests.id('faker') and status = 'rejected'), 'the other claim is closed');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('faker') and kind = 'meet_claim' and title like '%wasn''t approved%'), 'and that claimant is told');
select tests.login(tests.id('realhost'));
select tests.eq((public.my_meet_claim('00000000-0000-0000-0000-0000000c1a01'))->>'reason', 'owned', 'now it''s owned');
select tests.ok(public.is_event_host('00000000-0000-0000-0000-0000000c1a01'), 'and they manage it');
select tests.logout();

-- ---------- verified hosts ----------
select tests.login(tests.id('faker'));
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1a02', 'bigshowatl'))->>'status', 'host_reserved', 'a meet under a verified host''s name is theirs to claim');
select tests.login(tests.id('vhost'));
select tests.eq((public.my_meet_claim('00000000-0000-0000-0000-0000000c1a02'))->>'instant', 'true', 'the verified host claims without a code');
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1a02'))->>'status', 'claimed', 'instantly');
select tests.logout();
select tests.ok((select created_by = tests.id('vhost') and verified from public.events where id = '00000000-0000-0000-0000-0000000c1a02'), 'with the verified badge');

-- Withdrawing, and the limit.
insert into public.events (title, host, start_at, location)
select 'Meet ' || g, 'host' || g, now() + interval '5 days', 'Lot' from generate_series(1, 6) g;
select tests.login(tests.id('faker'));
create temp table lots as select public.start_meet_claim(e.id, 'faker_ig')->>'status' as st from public.events e where e.title like 'Meet %' order by e.title;
grant select on lots to authenticated;
select tests.eq((select count(*) from lots where st = 'rate_limited')::int, 1, 'at most 5 open claims at once');
select tests.eq((public.withdraw_meet_claim((select id from public.events where title = 'Meet 1')))->>'status', 'ok', 'a claim can be withdrawn');
select tests.logout();

rollback;
