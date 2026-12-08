-- 165: cancelling a pending backup-email change keeps the confirmed one and
-- doesn't hand back any limit allowance.
begin;

select tests.user('cara');
select tests.user('newc');
select tests.logout();

select tests.eq(public.backup_email_start(tests.id('cara'), 'cara.old@else.com', 'h1') ->> 'status', 'ok', 'cara starts');
select tests.eq(public.backup_email_verify(tests.id('cara'), 'h1') ->> 'status', 'ok', 'and confirms');
select tests.eq(public.backup_email_start(tests.id('cara'), 'cara.new@else.com', 'h2') ->> 'status', 'ok', 'then starts a change');
create temp table before_cancel as select count(*)::int as n from public.recovery_sends;

select public.backup_email_cancel(tests.id('cara'));
select tests.eq((select email from public.backup_emails where user_id = tests.id('cara')), 'cara.old@else.com', 'the confirmed backup stays');
select tests.ok((select pending_email is null and code_hash is null and code_expires is null and code_tries = 0 from public.backup_emails where user_id = tests.id('cara')), 'the whole pending code is gone');
select tests.eq(public.backup_email_verify(tests.id('cara'), 'h2') ->> 'status', 'no_code', 'the cancelled code no longer works');
select tests.eq((select count(*)::int from public.recovery_sends), (select n from before_cancel), 'sends stay counted: no limit allowance back');

-- Never confirmed: cancelling leaves nothing behind.
select tests.eq(public.backup_email_start(tests.id('newc'), 'newc.b@else.com', 'h3') ->> 'status', 'ok', 'newc starts');
select public.backup_email_cancel(tests.id('newc'));
select tests.eq((select count(*)::int from public.backup_emails where user_id = tests.id('newc')), 0, 'no empty row left');

select tests.login(tests.id('cara'));
select tests.fails($$ select public.backup_email_cancel(tests.id('cara')) $$, 'permission denied', 'only the server can cancel');
select tests.logout();

rollback;
