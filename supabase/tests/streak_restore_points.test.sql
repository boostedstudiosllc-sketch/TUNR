-- 138: streak restores: the free TUNR+ one, and paying with points.
begin;

select tests.user('free');
select tests.user('member');
select tests.logout();
update public.points_settings set restore_points = 50, restore_points_days = 7, member_restore_days = 30;
-- Both had a 9-day streak that ended three days ago.
insert into public.daily_pit_stops (user_id, day, streak, points)
select tests.id(n), public.atl_today() - 12 + g, g, 1 from unnest(array['free', 'member']) n, generate_series(1, 9) g;
insert into public.memberships (user_id, via, plan, status, active_until)
values (tests.id('member'), 'admin', 'month', 'active', now() + interval '20 days')
on conflict (user_id) do update set status = 'active', active_until = now() + interval '20 days';
update public.profiles set is_member = true where id = tests.id('member');
insert into public.point_ledger (user_id, delta, reason, note) values (tests.id('free'), 30, 'admin_adjust', 'test');

-- Not a member, not enough points.
select tests.login(tests.id('free'));
create temp table st as select public.pit_stop_status() as j;
grant select on st to authenticated;
select tests.eq((select j->>'free_ready' from st), 'false', 'no free restore without TUNR+');
select tests.eq((select (j->>'points_cost')::int from st), 50, 'the app knows the price in points');
select tests.eq((select j->>'points_ready' from st), 'true', 'and that restoring with points is open');
select tests.eq((select (j->>'balance')::int from st), 30, 'and the balance');
select tests.eq((public.restore_pit_stop())->>'status', 'not_member', 'the free restore is for TUNR+');
select tests.eq((public.restore_pit_stop(true))->>'status', 'not_enough', 'points restore needs 50 points');
select tests.logout();
insert into public.point_ledger (user_id, delta, reason, note) values (tests.id('free'), 40, 'admin_adjust', 'test');

-- With enough points.
select tests.login(tests.id('free'));
create temp table r1 as select public.restore_pit_stop(true) as j;
grant select on r1 to authenticated;
select tests.eq((select j->>'status' from r1), 'ok', 'anyone can restore with points');
select tests.eq((select (j->>'streak')::int from r1), 11, 'the streak comes back, missed days filled');
select tests.eq((select (j->>'balance')::int from r1), 20, '50 points spent');
select tests.ok((select j->>'points_at' from r1) is not null, 'and the app is told when the next points restore is');
select tests.logout();
select tests.ok(exists (select 1 from public.point_ledger where user_id = tests.id('free') and reason = 'streak_restore' and delta = -50), 'the ledger shows it');
-- Lose it again: points restore waits a week.
delete from public.daily_pit_stops where user_id = tests.id('free') and day >= public.atl_today() - 2;
select tests.login(tests.id('free'));
select tests.eq((public.restore_pit_stop(true))->>'status', 'too_soon', 'one points restore a week');
select tests.eq((public.pit_stop_status())->>'points_ready', 'false', 'and the app knows');
select tests.logout();

-- A member: the free one first, then points.
select tests.login(tests.id('member'));
select tests.eq((public.pit_stop_status())->>'free_ready', 'true', 'a member has a free restore ready');
create temp table r2 as select public.restore_pit_stop() as j;
grant select on r2 to authenticated;
select tests.eq((select j->>'status' from r2), 'ok', 'the free restore');
select tests.eq((select (j->>'paid')::int from r2), 0, 'costs nothing');
select tests.ok((select (j->>'free_at')::timestamptz from r2) > now() + interval '29 days', 'the next free one is in 30 days');
select tests.logout();
delete from public.daily_pit_stops where user_id = tests.id('member') and day >= public.atl_today() - 2;
insert into public.point_ledger (user_id, delta, reason, note) values (tests.id('member'), 100, 'admin_adjust', 'test');
select tests.login(tests.id('member'));
create temp table st2 as select public.pit_stop_status() as j;
grant select on st2 to authenticated;
select tests.eq((select j->>'free_ready' from st2), 'false', 'used: not ready');
select tests.ok((select j->>'free_at' from st2) is not null, 'and the app says when it''s back');
select tests.eq((public.restore_pit_stop())->>'status', 'too_soon', 'one free restore a month');
select tests.eq((public.restore_pit_stop(true))->>'status', 'ok', 'but a member can still restore with points');
select tests.logout();

-- Turned off by admins.
update public.points_settings set restore_points = 0;
delete from public.daily_pit_stops where user_id = tests.id('member') and day >= public.atl_today() - 2;
delete from public.pit_stop_restores where user_id = tests.id('member') and paid_points > 0;
select tests.login(tests.id('member'));
select tests.eq((public.restore_pit_stop(true))->>'status', 'off', 'points restores can be switched off');
select tests.eq((public.pit_stop_status())->>'points_ready', 'false', 'and the app hides it');
select tests.logout();

-- ---------- Audit: abuse checks ----------
update public.points_settings set restore_points = 50, restore_points_days = 7, member_restore_days = 30, daily_points = 1;
select tests.user('payer');
select tests.user('late');
select tests.user('pending');
select tests.logout();
-- payer: a TUNR+ member who pays first; late: streak ended 8 days ago; pending: points not claimed yet.
insert into public.memberships (user_id, via, plan, status, active_until)
values (tests.id('payer'), 'admin', 'month', 'active', now() + interval '20 days')
on conflict (user_id) do update set status = 'active', active_until = now() + interval '20 days';
update public.profiles set is_member = true where id = tests.id('payer');
insert into public.daily_pit_stops (user_id, day, streak, points) values
  (tests.id('payer'), public.atl_today() - 3, 5, 1),
  (tests.id('late'), public.atl_today() - 8, 5, 1),
  (tests.id('pending'), public.atl_today() - 3, 5, 1);
insert into public.point_ledger (user_id, delta, reason, note) values
  (tests.id('payer'), 50, 'admin_adjust', 'test'),
  (tests.id('late'), 500, 'admin_adjust', 'test'),
  (tests.id('pending'), 40, 'admin_adjust', 'test'),
  (tests.id('pending'), 40, 'daily_bonus', 'test'); -- held until claimed

-- Signed out: nothing.
select tests.login(null);
select tests.fails($$ select public.restore_pit_stop(true) $$, 'permission denied', 'signed out, no points restore');
select tests.fails($$ select public.restore_pit_stop() $$, 'permission denied', 'signed out, no free restore');
select tests.fails($$ select public.pit_stop_status() $$, 'permission denied', 'signed out, no status');
select tests.logout();

-- Points waiting to be claimed don't pay for a restore.
select tests.login(tests.id('pending'));
select tests.eq((public.restore_pit_stop(true))->>'status', 'not_enough', 'unclaimed points don''t count toward the price');
select tests.logout();
select tests.eq(public.points_balance(tests.id('pending')), 40, 'and nothing was spent');

-- Older than a week: no restore and no charge.
select tests.login(tests.id('late'));
select tests.eq((public.restore_pit_stop(true))->>'status', 'nothing_to_restore', 'a streak lost 8 days ago can''t be bought back');
select tests.logout();
select tests.eq(public.points_balance(tests.id('late')), 500, 'and nothing was charged');

-- Paying exactly the balance leaves 0, never below; a second restore the same day does nothing.
select tests.login(tests.id('payer'));
create temp table r3 as select public.restore_pit_stop(true) as j;
grant select on r3 to authenticated;
select tests.eq((select j->>'status' from r3), 'ok', 'paying the whole balance works');
select tests.eq((select (j->>'balance')::int from r3), 0, 'and leaves exactly 0');
select tests.eq((public.restore_pit_stop())->>'status', 'nothing_to_restore', 'no second (free) restore the same day');
select tests.eq((public.restore_pit_stop(true))->>'status', 'nothing_to_restore', 'no second (paid) restore the same day');
-- A paid restore doesn't use up the free one.
select tests.eq((public.pit_stop_status())->>'free_ready', 'true', 'paying doesn''t use the free restore');
-- Can't reset the timers or the price, or pay yourself back.
select tests.blocked_by_rls($$ delete from public.pit_stop_restores where user_id = auth.uid() $$, 'restores can''t be deleted to reset the wait');
select tests.blocked_by_rls($$ update public.pit_stop_restores set used_at = now() - interval '1 year', paid_points = 0 where user_id = auth.uid() $$, 'restores can''t be backdated');
select tests.blocked_by_rls($$ delete from public.daily_pit_stops where user_id = auth.uid() $$, 'pit stops can''t be deleted');
select tests.blocked_by_rls($$ update public.daily_pit_stops set points = 50 where user_id = auth.uid() $$, 'pit stops can''t be changed');
select tests.blocked_by_rls($$ delete from public.point_ledger where user_id = auth.uid() and reason = 'streak_restore' $$, 'the charge can''t be deleted');
select tests.blocked_by_rls($$ insert into public.point_ledger (user_id, delta, reason, note) values (auth.uid(), 50, 'streak_restore', 'x') $$, 'nobody writes the ledger directly');
select tests.blocked_by_rls($$ update public.points_settings set restore_points = 1, restore_points_days = 1, member_restore_days = 7 $$, 'members can''t change the price or the waits');
select tests.logout();
select tests.eq((select count(*)::int from public.pit_stop_restores where user_id = tests.id('payer')), 1, 'the restore is still on record');
select tests.eq((select restore_points from public.points_settings limit 1), 50, 'the price is unchanged');
select tests.eq(public.points_balance(tests.id('payer')), 0, 'and the balance is still 0');
-- Restored days pay nothing, and today's claim just carries the streak on.
select tests.eq((select coalesce(sum(points), 0)::int from public.daily_pit_stops where user_id = tests.id('payer') and day > public.atl_today() - 3), 0, 'filled days pay no points');
select tests.login(tests.id('payer'));
create temp table c3 as select public.claim_pit_stop() as j;
grant select on c3 to authenticated;
select tests.eq((select (j->>'streak')::int from c3), 8, 'today''s claim is day 8');
select tests.eq((select (j->>'points')::int from c3), 1, 'and pays the normal day''s point');
select tests.logout();

-- Pit Stop switched off: no restores, nothing charged.
select tests.logout();
update public.points_settings set daily_points = 0, restore_points = 50;
select tests.login(tests.id('member'));
select tests.eq((public.restore_pit_stop(true))->>'status', 'off', 'no restores while the Pit Stop is off');
select tests.logout();

rollback;
