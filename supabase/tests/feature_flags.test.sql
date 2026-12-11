-- 166: feature switches. Everyone reads them; only admins flip them; every
-- flip is stamped and logged.
begin;

select tests.user('mem');
select tests.user('boss', true, true);
select tests.logout();

-- ---------- launch (167): core only ----------
select tests.eq((select count(*)::int from public.feature_flags where enabled and audience = 'everyone'), 6, 'the core four plus the two live effects are on for everyone');
-- 170 → 171: the heat map and dashboard intro are live; headlights were dropped.
select tests.eq((select string_agg(id, ',' order by id) from public.feature_flags where id in ('dash_intro', 'headlights', 'meet_heatmap') and enabled and audience = 'everyone'), 'dash_intro,meet_heatmap', 'heat map and intro on for everyone');
select tests.eq((select count(*)::int from public.feature_flags where id = 'headlights'), 0, 'the headlights switch is gone');
select tests.eq((select count(*)::int from public.feature_flags where audience = 'admins'), 0, 'nothing is left at just admins');
select tests.ok((select bool_and(enabled) from public.feature_flags where id in ('linkups', 'tickets', 'promote', 'parked_car')), 'linkups, tickets, promote and parked car are on');
select tests.eq((select enabled from public.feature_flags where id = 'flicks'), false, 'flicks start switched off');

-- ---------- reading ----------
select tests.login(null);
select tests.ok((select count(*) >= 0 from public.feature_flags), 'signed-out visitors can read the switches');
select tests.login(tests.id('mem'));
select tests.ok((select count(*) >= 0 from public.feature_flags), 'members can read the switches');

-- ---------- members can't flip ----------
select tests.blocked_by_rls($$ insert into public.feature_flags (id, enabled) values ('new_thing', false) $$, 'a member can''t switch a feature off');
select tests.login(null);
select tests.fails($$ insert into public.feature_flags (id, enabled) values ('new_thing', false) $$, 'permission denied', 'signed out can''t either');

-- ---------- admins flip ----------
select tests.login(tests.id('boss'));
insert into public.feature_flags (id, enabled, updated_by) values ('new_thing', false, tests.id('mem'));
select tests.eq((select updated_by from public.feature_flags where id = 'new_thing'), tests.id('boss'), 'an admin adds a switch, stamped with the real admin, not what the phone sent');
update public.feature_flags set enabled = true, updated_by = tests.id('mem') where id = 'flicks';
select tests.eq((select enabled from public.feature_flags where id = 'flicks'), true, 'an admin switches flicks back on');
select tests.eq((select updated_by from public.feature_flags where id = 'flicks'), tests.id('boss'), 'stamped with the real admin');
insert into public.feature_flags (id, enabled) values ('flicks', false) on conflict (id) do update set enabled = excluded.enabled;
select tests.eq((select enabled from public.feature_flags where id = 'flicks'), false, 'and off again the way the Features screen saves (upsert)');
select tests.fails($$ insert into public.feature_flags (id, enabled) values ('Bad Name!', false) $$, 'check', 'switch names are plain lower-case words');
select tests.fails($$ delete from public.feature_flags where id = 'flicks' $$, 'permission denied', 'switches are flipped, not deleted');

-- ---------- rolling out (168) ----------
select tests.login(tests.id('boss'));
update public.feature_flags set enabled = true, audience = 'some', percent = 25 where id = 'forums';
select tests.eq((select audience || ':' || percent from public.feature_flags where id = 'forums'), 'some:25', 'an admin rolls forums out to 25%');
update public.feature_flags set audience = 'admins' where id = 'forums';
select tests.eq((select audience from public.feature_flags where id = 'forums'), 'admins', 'or to just admins');
select tests.fails($$ update public.feature_flags set audience = 'friends' where id = 'forums' $$, 'check', 'only everyone, admins or some');
select tests.fails($$ update public.feature_flags set percent = 0 where id = 'forums' $$, 'check', 'a share is 1 to 100');
select tests.fails($$ update public.feature_flags set percent = 101 where id = 'forums' $$, 'check', 'not over 100');
insert into public.feature_flags (id, enabled) values ('another_thing', true);
select tests.eq((select audience || ':' || percent from public.feature_flags where id = 'another_thing'), 'everyone:100', 'a new switch goes to everyone unless told');
select tests.login(tests.id('mem'));
update public.feature_flags set audience = 'everyone', percent = 100 where id = 'forums';
select tests.login(tests.id('boss'));
select tests.eq((select audience from public.feature_flags where id = 'forums'), 'admins', 'a member can''t widen a rollout');

-- ---------- members still can't flip an existing one ----------
select tests.login(tests.id('mem'));
update public.feature_flags set enabled = true where id = 'flicks';
select tests.logout();
select tests.eq((select enabled from public.feature_flags where id = 'flicks'), false, 'a member''s update changes nothing');

-- ---------- logged ----------
select tests.ok((select count(*) >= 2 from public.admin_log where target = 'feature_flags' and row_id = 'flicks' and admin_id = tests.id('boss')), 'each flip is in the admin log');

rollback;
