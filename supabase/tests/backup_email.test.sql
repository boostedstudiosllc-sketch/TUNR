-- 163: backup email. Only the server can start, verify or look one up;
-- members only see their own status. Codes expire, run out after 5 tries,
-- and one backup email belongs to one account.
begin;

select tests.user('sam');
select tests.user('kim');
select tests.user('newbie', false);  -- hasn't confirmed their sign-in email
select tests.logout();

-- ---------- members can't touch the tables or the server's functions ----------
select tests.login(tests.id('sam'));
select tests.fails($$ select * from public.backup_emails $$, 'permission denied', 'members can''t read backup emails (codes live there)');
select tests.fails($$ select * from public.recovery_sends $$, 'permission denied', 'members can''t read the send counts');
select tests.fails($$ select public.backup_email_start(tests.id('sam'), 'me@else.com', 'h') $$, 'permission denied', 'members can''t start one without the server');
select tests.fails($$ select public.backup_email_verify(tests.id('sam'), 'h') $$, 'permission denied', 'members can''t verify without the server');
select tests.fails($$ select * from public.backup_email_owner('me@else.com') $$, 'permission denied', 'members can''t look up whose backup an email is');
select tests.fails($$ select public.backup_email_remove(tests.id('kim')) $$, 'permission denied', 'members can''t remove someone''s backup');
select tests.fails($$ select public.recovery_take('x', 1, 1) $$, 'permission denied', 'members can''t spend the limits');
select tests.eq(public.my_backup_email() ->> 'email', null, 'no backup yet');
select tests.login(null);
select tests.fails($$ select public.my_backup_email() $$, 'permission denied', 'signed out: not callable');
select tests.logout();

-- ---------- starting ----------
select tests.eq(public.backup_email_start(tests.id('newbie'), 'n@else.com', 'h') ->> 'status', 'not_confirmed', 'confirm your sign-in email first');
select tests.eq(public.backup_email_start(tests.id('sam'), 'not an email', 'h') ->> 'status', 'bad_email', 'has to look like an email');
select tests.eq(public.backup_email_start(tests.id('sam'), 'SAM@test.tunr', 'h') ->> 'status', 'same_as_login', 'not the sign-in email itself');
select tests.eq(public.backup_email_start(tests.id('sam'), 'kim@test.tunr', 'h') ->> 'status', 'in_use', 'not someone else''s sign-in email');
select tests.eq(public.backup_email_start(tests.id('sam'), ' Sam.Backup@Else.com ', 'hash1') ->> 'status', 'ok', 'a fresh address is fine');
select tests.eq((select pending_email from public.backup_emails where user_id = tests.id('sam')), 'sam.backup@else.com', 'stored trimmed and lower-case, pending');
select tests.eq((select email from public.backup_emails where user_id = tests.id('sam')), null, 'not live until verified');

select tests.login(tests.id('sam'));
select tests.eq(public.my_backup_email() ->> 'pending_email', 'sam.backup@else.com', 'Settings shows the code is out');
select tests.logout();

-- ---------- verifying ----------
select tests.eq(public.backup_email_verify(tests.id('kim'), 'hash1') ->> 'status', 'no_code', 'no code sent to kim');
select tests.eq(public.backup_email_verify(tests.id('sam'), 'wrong') ->> 'status', 'bad_code', 'a wrong code');
select tests.eq((public.backup_email_verify(tests.id('sam'), 'wrong') ->> 'left')::int, 3, 'counts down the tries');
select tests.eq(public.backup_email_verify(tests.id('sam'), 'hash1') ->> 'status', 'ok', 'the right code');
select tests.eq((select email from public.backup_emails where user_id = tests.id('sam')), 'sam.backup@else.com', 'now live');
select tests.ok((select code_hash is null and pending_email is null from public.backup_emails where user_id = tests.id('sam')), 'the code is used up');
select tests.eq(public.backup_email_verify(tests.id('sam'), 'hash1') ->> 'status', 'no_code', 'a code works once');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('sam') and kind = 'security'), 'an alert says a backup email was added');
select tests.eq((select user_id from public.backup_email_owner('SAM.BACKUP@else.com ')), tests.id('sam'), 'recovery finds the account, any case');
select tests.eq((select login_email from public.backup_email_owner('sam.backup@else.com')), 'sam@test.tunr', 'and its sign-in email');

-- ---------- one account per backup email ----------
select tests.eq(public.backup_email_start(tests.id('kim'), 'sam.backup@else.com', 'k') ->> 'status', 'in_use', 'someone else''s backup can''t be reused');
select tests.fails($$ insert into public.backup_emails (user_id, email, verified_at) values (tests.id('kim'), 'Sam.Backup@else.com', now()) $$, 'duplicate key', 'the index holds even past the functions');

-- ---------- changing keeps the old one until the new one is verified ----------
select tests.eq(public.backup_email_start(tests.id('sam'), 'sam.two@else.com', 'hash2') ->> 'status', 'ok', 'start a change');
select tests.eq((select email from public.backup_emails where user_id = tests.id('sam')), 'sam.backup@else.com', 'old backup still works meanwhile');

-- ---------- 5 wrong tries, then send a new code ----------
select public.backup_email_verify(tests.id('sam'), 'x') from generate_series(1, 4);
select tests.eq(public.backup_email_verify(tests.id('sam'), 'x') ->> 'status', 'too_many_tries', 'fifth wrong try locks the code');
select tests.eq(public.backup_email_verify(tests.id('sam'), 'hash2') ->> 'status', 'too_many_tries', 'even the right code after that');
select tests.login(tests.id('sam'));
select tests.eq(public.my_backup_email() ->> 'pending_email', null, 'Settings stops asking for that code');
select tests.eq(public.my_backup_email() ->> 'email', 'sam.backup@else.com', 'and still shows the live one');
select tests.logout();

-- ---------- expired codes ----------
select tests.eq(public.backup_email_start(tests.id('kim'), 'kim.b@else.com', 'kh') ->> 'status', 'ok', 'kim starts');
update public.backup_emails set code_expires = now() - interval '1 minute' where user_id = tests.id('kim');
select tests.eq(public.backup_email_verify(tests.id('kim'), 'kh') ->> 'status', 'expired', 'a code older than 15 minutes');

-- ---------- taken while the code was out ----------
select tests.eq(public.backup_email_start(tests.id('kim'), 'late@else.com', 'lh') ->> 'status', 'ok', 'kim starts again');
insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), 'late@else.com', now());
select tests.eq(public.backup_email_verify(tests.id('kim'), 'lh') ->> 'status', 'in_use', 'someone signed up with it meanwhile');

-- ---------- limits ----------
-- kim has asked 3 times so far: sam's backup (in_use, which counts since 164),
-- kim.b@ and late@.
select tests.eq(public.backup_email_start(tests.id('kim'), 'k3@else.com', 'h') ->> 'status', 'ok', 'fourth ask this hour');
select tests.eq(public.backup_email_start(tests.id('kim'), 'k4@else.com', 'h') ->> 'status', 'ok', 'fifth');
select tests.eq(public.backup_email_start(tests.id('kim'), 'k5@else.com', 'h') ->> 'status', 'wait', 'sixth ask in an hour waits');
select tests.eq(public.backup_email_start(tests.id('kim'), 'k6@else.com', 'h') ->> 'status', 'wait', 'and keeps waiting');
select tests.ok(public.recovery_take('ip:1', 2, 60), 'first recovery send');
select tests.ok(public.recovery_take('ip:1', 2, 60), 'second');
select tests.ok(not public.recovery_take('ip:1', 2, 60), 'third in the window is refused');
select tests.ok(public.recovery_take('ip:2', 2, 60), 'other keys aren''t affected');

-- ---------- removing ----------
select public.backup_email_remove(tests.id('sam'));
select tests.eq((select count(*)::int from public.backup_email_owner('sam.backup@else.com')), 0, 'removed: recovery no longer finds it');
select tests.login(tests.id('sam'));
select tests.eq(public.my_backup_email() ->> 'email', null, 'Settings shows none');
select tests.logout();

-- ========== 164: holes found in the security check ==========
select tests.user('ana');
select tests.user('ben');
select tests.user('cat');
select tests.user('dan');
select tests.user('eve');
select tests.user('fay');
select tests.user('gus');

select tests.login(tests.id('ana'));
select tests.fails($$ select public.recovery_room('x', 1, 1) $$, 'permission denied', 'members can''t check the limits');
select tests.fails($$ select public.mail_budget_take() $$, 'permission denied', 'members can''t spend TUNR''s email budget');
select tests.fails($$ select public.mail_budget_left() $$, 'permission denied', 'members can''t read TUNR''s email budget');
select tests.logout();

-- "in_use" tells whether an address is on TUNR (someone's sign-in or backup),
-- so each ask counts toward the hourly limit, or it's a free lookup tool.
select public.backup_email_start(tests.id('ana'), 'sam@test.tunr', 'h') from generate_series(1, 5);
select tests.eq(public.backup_email_start(tests.id('ana'), 'kim@test.tunr', 'h') ->> 'status', 'wait', 'checking whether addresses are on TUNR is limited like codes');
select tests.eq(public.backup_email_start(tests.id('ana'), 'ana@test.tunr', 'h') ->> 'status', 'same_as_login', 'your own sign-in email still gets its own answer');

-- A day's limit, not just an hour's.
insert into public.recovery_sends (key, at) select 'code:' || tests.id('ben'), now() - interval '2 hours' from generate_series(1, 10);
select tests.eq(public.backup_email_start(tests.id('ben'), 'ben.b@else.com', 'h') ->> 'status', 'wait', 'ten codes in a day is the most');
delete from public.recovery_sends where key = 'code:' || tests.id('ben');

-- One inbox can't be flooded with codes from many accounts.
select tests.eq(public.backup_email_start(tests.id('ben'), 'Target@Else.com', 'h') ->> 'status', 'ok', 'one inbox: first code');
select tests.eq(public.backup_email_start(tests.id('cat'), 'target@else.com', 'h') ->> 'status', 'ok', 'second, from another account');
select tests.eq(public.backup_email_start(tests.id('dan'), 'target@else.com ', 'h') ->> 'status', 'ok', 'third');
select tests.eq(public.backup_email_start(tests.id('eve'), 'target@else.com', 'h') ->> 'status', 'address_wait', 'a fourth code to the same inbox in an hour waits, whoever asks');

-- The address stored is the address the code goes to. The mailer reads
-- x<a@evil.com> as a@evil.com, so odd shapes would let one inbox back up
-- many accounts and keep text in the column that isn't an address.
select tests.eq(public.backup_email_start(tests.id('fay'), 'x<fay@evil.com>', 'h') ->> 'status', 'bad_email', 'no display names or brackets');
select tests.eq(public.backup_email_start(tests.id('fay'), 'fay@evil.com,x.y', 'h') ->> 'status', 'bad_email', 'no lists');
select tests.eq(public.backup_email_start(tests.id('fay'), 'fay@evil.com;x.y', 'h') ->> 'status', 'bad_email', 'no lists with ;');
select tests.eq(public.backup_email_start(tests.id('fay'), '"f"@evil.com', 'h') ->> 'status', 'bad_email', 'no quotes');
select tests.eq(public.backup_email_start(tests.id('fay'), E'fay@evil.com\r\nBcc: x@y.z', 'h') ->> 'status', 'bad_email', 'no line breaks');
select tests.eq(public.backup_email_start(tests.id('fay'), 'fаy@evil.com', 'h') ->> 'status', 'bad_email', 'no look-alike letters (Cyrillic а)');
select tests.eq(public.backup_email_start(tests.id('fay'), 'O''Brien+tunr@Mail.co.uk', 'h') ->> 'status', 'ok', 'ordinary addresses with '' and + are fine');
select tests.fails($$ insert into public.backup_emails (user_id, email, verified_at) values (tests.id('gus'), 'x<gus@evil.com>', now()) $$, 'check', 'the table refuses odd shapes too');
select tests.fails($$ insert into public.backup_emails (user_id, pending_email) values (tests.id('gus'), 'x<gus@evil.com>') $$, 'check', 'pending ones too');

-- Every server email comes out of one daily budget (the Gmail sender is
-- shared with Supabase's sign-up and password emails), so nobody can use
-- up TUNR's sending and stop those.
select tests.ok(public.mail_budget_left() > 0, 'budget left to start with');
insert into public.recovery_sends (key) select 'mail' from generate_series(1, public.mail_budget_left());
select tests.eq(public.mail_budget_left(), 0, 'spent');
select tests.eq(public.backup_email_start(tests.id('gus'), 'gus.b@else.com', 'h') ->> 'status', 'busy', 'no more codes today once it''s spent');
select tests.ok(not public.mail_budget_take(), 'nothing else can send either');
select tests.eq((select pending_email from public.backup_emails where user_id = tests.id('gus')), null, 'no code was stored for gus');

-- Parallel requests can't all slip under a limit: checks for one key run
-- one at a time (two connections both passed a limit of 1 before 164).
select tests.ok(pg_get_functiondef('public.recovery_take(text, int, int)'::regprocedure) like '%pg_advisory_xact_lock%', 'limit checks take a lock per key');
select tests.ok(pg_get_functiondef('public.recovery_room(text, int, int)'::regprocedure) like '%pg_advisory_xact_lock%', 'peeks take the same lock');

rollback;
