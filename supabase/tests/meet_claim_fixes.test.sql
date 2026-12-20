-- 154: claiming a meet, the holes found in 153.
begin;

select tests.user('squatter');
select tests.user('realig');
select tests.user('other');
select tests.user('twin1');
select tests.user('twin2');
select tests.user('noig');
select tests.user('caps');
select tests.user('tixhost');
select tests.user('boss', true, true);
select tests.logout();

insert into public.events (id, title, host, start_at, location) values
  ('00000000-0000-0000-0000-0000000c1b01', 'Locals Crew Thursdays', 'locals_crew', now() + interval '2 days', 'Roswell'),
  ('00000000-0000-0000-0000-0000000c1b02', 'No Host Listed', '@', now() + interval '2 days', 'Lot'),
  ('00000000-0000-0000-0000-0000000c1b03', 'Twin Meet', '@Twin.Crew', now() + interval '2 days', 'Lot'),
  ('00000000-0000-0000-0000-0000000c1b04', 'Caps Meet', ' caps.crew ', now() + interval '2 days', 'Lot'),
  ('00000000-0000-0000-0000-0000000c1b05', 'Ticketed Meet', 'tix_crew', now() + interval '2 days', 'Lot'),
  ('00000000-0000-0000-0000-0000000c1b07', 'Cancelled Meet', 'gone_crew', now() + interval '2 days', 'Lot'),
  ('00000000-0000-0000-0000-0000000c1b08', 'Last Month''s Show', 'old_crew', now() - interval '30 days', 'Lot'),
  ('00000000-0000-0000-0000-0000000c1b09', 'Every Thursday', 'weekly_crew', now() - interval '30 days', 'Lot');
insert into public.events (id, title, host, start_at, location, visibility) values
  ('00000000-0000-0000-0000-0000000c1b06', 'Private Meet', 'priv_crew', now() + interval '2 days', 'Lot', 'private');
update public.events set cancelled_at = now() where id = '00000000-0000-0000-0000-0000000c1b07';
update public.events set recurrence = 'weekly:THU' where id = '00000000-0000-0000-0000-0000000c1b09';
-- The ticketed meet lost its owner (an admin deleted the account): paid orders are still on it.
insert into public.ticket_types (id, event_id, name, price_cents) values
  ('00000000-0000-0000-0000-0000000c1bf1', '00000000-0000-0000-0000-0000000c1b05', 'General', 2000);
insert into public.ticket_orders (event_id, ticket_type_id, buyer_id, qty, unit_cents, fee_cents, total_cents, status, paid_at)
values ('00000000-0000-0000-0000-0000000c1b05', '00000000-0000-0000-0000-0000000c1bf1', tests.id('other'), 1, 2000, 200, 2200, 'paid', now());

-- ---------- a verified host's NAME is just the username they picked ----------
-- squatter has a real Instagram (@squat_meets) and an invite for it, but
-- renames themselves to the meet's host text before opening it.
select tests.login(tests.id('boss'));
create temp table inv as select public.create_host_invite('squat_meets') as squat, public.create_host_invite('locals_crew') as real;
grant select on inv to authenticated;
select tests.login(tests.id('squatter'));
update public.profiles set username = 'locals_crew' where id = auth.uid();
select tests.eq(public.redeem_host_invite((select squat from inv)), 'verified', 'setup: the squatter is a verified host named locals_crew');
select tests.eq((public.my_meet_claim('00000000-0000-0000-0000-0000000c1b01'))->>'instant', 'false', 'a verified host NAME (a username) isn''t proof: no instant claim');
select tests.ok(coalesce((public.start_meet_claim('00000000-0000-0000-0000-0000000c1b01'))->>'status', '') <> 'claimed', 'a name squatter can''t take a meet without the Instagram check');
select tests.logout();
select tests.ok((select created_by is null from public.events where id = '00000000-0000-0000-0000-0000000c1b01'), 'the meet stays unowned');

-- The account that really runs @locals_crew is verified through its DM.
select tests.login(tests.id('realig'));
select tests.eq(public.redeem_host_invite((select real from inv)), 'verified', 'setup: the real @locals_crew is verified');
select tests.login(tests.id('squatter'));
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1b01', 'squat_meets'))->>'status', 'host_reserved', 'once the Instagram''s owner is verified, a name squatter can''t even file a claim');
select tests.login(tests.id('realig'));
select tests.eq((public.my_meet_claim('00000000-0000-0000-0000-0000000c1b01'))->>'instant', 'true', 'the verified Instagram claims instantly');
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1b01'))->>'status', 'claimed', 'and gets it');
select tests.logout();
select tests.ok((select created_by = tests.id('realig') from public.events where id = '00000000-0000-0000-0000-0000000c1b01'), 'the meet is the real host''s');

-- ---------- blank host text ----------
insert into public.verified_hosts (host, user_id, instagram_handle) values ('noig', tests.id('noig'), null);
select tests.login(tests.id('noig'));
select tests.eq((public.my_meet_claim('00000000-0000-0000-0000-0000000c1b02'))->>'instant', 'false', 'a meet with no host name isn''t any verified host''s');
select tests.login(tests.id('other'));
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1b02', 'some_crew'))->>'status', 'pending', 'and isn''t reserved for one either');

-- ---------- two verified accounts on the same Instagram ----------
select tests.logout();
insert into public.verified_hosts (host, user_id, instagram_handle) values ('twin1', tests.id('twin1'), 'twin.crew'), ('twin2', tests.id('twin2'), 'Twin.Crew');
select tests.login(tests.id('twin1'));
select tests.eq((public.my_meet_claim('00000000-0000-0000-0000-0000000c1b03'))->>'instant', 'false', 'two accounts on one Instagram: neither claims instantly (an admin decides)');
select tests.ok(coalesce((public.start_meet_claim('00000000-0000-0000-0000-0000000c1b03'))->>'status', '') <> 'claimed', 'not even by calling it directly');
select tests.login(tests.id('twin2'));
select tests.eq((public.my_meet_claim('00000000-0000-0000-0000-0000000c1b03'))->>'instant', 'false', 'for either of them');
select tests.login(tests.id('other'));
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1b03', 'twin.crew'))->>'status', 'host_reserved', 'and it stays reserved for them');

-- ---------- a handle stored with @ and capitals still matches, and doesn't break the claim ----------
select tests.logout();
insert into public.verified_hosts (host, user_id, instagram_handle) values ('caps', tests.id('caps'), '@Caps.Crew');
select tests.login(tests.id('caps'));
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1b04'))->>'status', 'claimed', 'a verified @Caps.Crew claims " caps.crew "');

-- ---------- meets that can't be claimed ----------
select tests.logout();
insert into public.verified_hosts (host, user_id, instagram_handle) values ('tixhost', tests.id('tixhost'), 'tix_crew');
select tests.login(tests.id('tixhost'));
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1b05'))->>'status', 'has_tickets', 'a meet with ticket sales isn''t handed to anyone (the money and buyers were someone else''s)');
select tests.eq((public.my_meet_claim('00000000-0000-0000-0000-0000000c1b05'))->>'claimable', 'false', 'and isn''t offered');
select tests.login(tests.id('other'));
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1b06', 'priv_crew'))->>'status', 'not_found', 'a private meet can''t be claimed');
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1b07', 'gone_crew'))->>'status', 'cancelled', 'nor a cancelled one');
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1b08', 'old_crew'))->>'status', 'past', 'nor a one-off that''s over (its ratings would move to the claimant)');
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1b09', 'weekly_crew'))->>'status', 'pending', 'a series that still runs can be');
select tests.logout();
select tests.ok((select bool_and(created_by is null) from public.events where id in ('00000000-0000-0000-0000-0000000c1b05', '00000000-0000-0000-0000-0000000c1b06')), 'nothing changed hands');

-- An admin can't approve a claim on a meet moderation has since pulled.
update public.events set hidden = true where id = '00000000-0000-0000-0000-0000000c1b09';
create temp table wk as select id from public.meet_claims where event_id = '00000000-0000-0000-0000-0000000c1b09';
grant select on wk to authenticated;
select tests.login(tests.id('boss'));
select tests.eq((public.admin_decide_meet_claim((select id from wk), true))->>'status', 'not_found', 'a pulled meet isn''t handed over');
select tests.logout();
select tests.ok((select created_by is null from public.events where id = '00000000-0000-0000-0000-0000000c1b09'), 'still unowned');

-- ---------- the admin list never hands an admin a script link ----------
select tests.user('jsowner');
insert into public.events (id, title, host, start_at, location) values
  ('00000000-0000-0000-0000-0000000c1b10', 'JS Meet', 'js_crew', now() + interval '2 days', 'Lot');
insert into public.verified_hosts (host, user_id, instagram_handle) values ('jsowner', tests.id('jsowner'), 'js_crew');
select tests.login(tests.id('jsowner'));
select tests.eq((public.start_meet_claim('00000000-0000-0000-0000-0000000c1b10'))->>'status', 'claimed', 'setup: claimed by its verified Instagram');
-- 176: the owner can't write a script link at all any more.
select tests.fails($$ update public.events set source_url = 'javascript:alert(document.cookie)' where id = '00000000-0000-0000-0000-0000000c1b10' $$,
  'events_source_url_web_link', 'a claimed meet''s owner can''t write a javascript: link');
-- A row from before 176 (the check dropped inside this rolled-back test) is
-- still kept out of the admin list (154).
select tests.logout();
alter table public.events drop constraint events_source_url_web_link;
update public.events set source_url = 'javascript:alert(document.cookie)' where id = '00000000-0000-0000-0000-0000000c1b10';
alter table public.events add constraint events_source_url_web_link check (source_url is null or public.web_link_ok(source_url)) not valid;
select tests.login(tests.id('boss'));
create temp table appr as select public.admin_meet_claims('approved') as j;
grant select on appr to authenticated;
select tests.ok((select x->>'source_url' is null from appr, jsonb_array_elements(j) x where x->>'event_id' = '00000000-0000-0000-0000-0000000c1b10'),
  'a claimed meet''s owner can''t plant a javascript: link in the admin claims list');
select tests.fails($$ select public.meet_claim_route(e, auth.uid()) from public.events e limit 1 $$, 'permission denied', 'the matching rules aren''t callable by members');
select tests.fails($$ select public.meet_claim_block(e) from public.events e limit 1 $$, 'permission denied', 'nor the claimable check');
select tests.logout();

rollback;
