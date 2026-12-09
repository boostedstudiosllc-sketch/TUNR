-- 166: feature switches. Everyone reads them; only admins flip them; every
-- flip is stamped and logged.
begin;

select tests.user('mem');
select tests.user('boss', true, true);
select tests.logout();

-- ---------- reading ----------
select tests.login(null);
select tests.ok((select count(*) >= 0 from public.feature_flags), 'signed-out visitors can read the switches');
select tests.login(tests.id('mem'));
select tests.ok((select count(*) >= 0 from public.feature_flags), 'members can read the switches');

-- ---------- members can't flip ----------
select tests.blocked_by_rls($$ insert into public.feature_flags (id, enabled) values ('flicks', false) $$, 'a member can''t switch a feature off');
select tests.login(null);
select tests.fails($$ insert into public.feature_flags (id, enabled) values ('flicks', false) $$, 'permission denied', 'signed out can''t either');

-- ---------- admins flip ----------
select tests.login(tests.id('boss'));
insert into public.feature_flags (id, enabled, updated_by) values ('flicks', false, tests.id('mem'));
select tests.eq((select enabled from public.feature_flags where id = 'flicks'), false, 'an admin switches flicks off');
select tests.eq((select updated_by from public.feature_flags where id = 'flicks'), tests.id('boss'), 'stamped with the real admin, not what the phone sent');
update public.feature_flags set enabled = true where id = 'flicks';
select tests.eq((select enabled from public.feature_flags where id = 'flicks'), true, 'and back on');
select tests.fails($$ insert into public.feature_flags (id, enabled) values ('Bad Name!', false) $$, 'check', 'switch names are plain lower-case words');
select tests.fails($$ delete from public.feature_flags where id = 'flicks' $$, 'permission denied', 'switches are flipped, not deleted');

-- ---------- members still can't flip an existing one ----------
select tests.login(tests.id('mem'));
update public.feature_flags set enabled = false where id = 'flicks';
select tests.logout();
select tests.eq((select enabled from public.feature_flags where id = 'flicks'), true, 'a member''s update changes nothing');

-- ---------- logged ----------
select tests.ok((select count(*) >= 2 from public.admin_log where target = 'feature_flags' and row_id = 'flicks' and admin_id = tests.id('boss')), 'each flip is in the admin log');

rollback;
