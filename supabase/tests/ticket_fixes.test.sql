-- 146: fixes from the Tickets security audit. Each section starts from the
-- same meet (savepoints), so one can't hide another.
begin;

select tests.user('host');
select tests.user('cohost');
select tests.user('buyer');
select tests.user('buyer2');
select tests.user('other');
select tests.logout();

insert into public.events (id, title, created_by, start_at, end_at, location, lat, lng) values
  ('00000000-0000-0000-0000-0000000b0001', 'Fall Show', tests.id('host'), now() + interval '10 days', now() + interval '10 days 5 hours', 'Lot', 33.75, -84.39);
insert into public.event_cohosts (event_id, host, user_id, status) values
  ('00000000-0000-0000-0000-0000000b0001', 'cohost', tests.id('cohost'), 'accepted');
insert into public.host_payouts (user_id, stripe_account, charges_enabled) values
  (tests.id('host'), 'acct_fh', true), (tests.id('cohost'), 'acct_fc', true), (tests.id('other'), 'acct_fo', true);
select tests.login(tests.id('host'));
create temp table ft as select
  (public.save_ticket_type('00000000-0000-0000-0000-0000000b0001', null, 'Show car', 2500, 2))->>'id' as paid,
  (public.save_ticket_type('00000000-0000-0000-0000-0000000b0001', null, 'Spectator', 0))->>'id' as free;
grant select on ft to authenticated, anon, service_role;
select tests.logout();
create temp table fo (name text, id uuid);
grant all on fo to authenticated, anon, service_role;

-- buyer's paid order 'a' (1 × $25 + $1.74), paid
select tests.login(tests.id('buyer'));
insert into fo select 'a', ((public.start_ticket_order((select paid::uuid from ft), 1))->>'order_id')::uuid;
insert into fo select 'f', ((public.start_ticket_order((select free::uuid from ft), 1))->>'order_id')::uuid;
select tests.logout();
set local role service_role;
create temp table p0 as select public.pay_ticket_order((select id from fo where name = 'a'), 'cs_a', 'pi_a', 2674) as j;
reset role;
select tests.eq((select j->>'status' from p0), 'ok', 'the four-argument call (the live webhook) still works, in dollars');

-- ---------- a meet with sales can't be deleted ----------
savepoint s;
select tests.login(tests.id('host'));
select tests.fails($$ delete from public.events where id = '00000000-0000-0000-0000-0000000b0001' $$, 'meet_has_tickets',
  'the owner can''t delete a meet with paid tickets (the orders would vanish, never refunded)');
select tests.fails($$ select public.delete_my_account() $$, 'meet_has_tickets', 'nor by deleting their account');
select tests.logout();
select tests.fails($$ delete from public.events where id = '00000000-0000-0000-0000-0000000b0001' $$, 'meet_has_tickets', 'nor anyone');
update public.ticket_orders set status = 'refunded' where event_id = '00000000-0000-0000-0000-0000000b0001';
delete from public.events where id = '00000000-0000-0000-0000-0000000b0001';
select tests.ok(not exists (select 1 from public.events where id = '00000000-0000-0000-0000-0000000b0001'), 'once everyone is refunded it can go');
rollback to savepoint s;

savepoint s;
select tests.login(tests.id('buyer2'));
insert into fo select 'p', ((public.start_ticket_order((select paid::uuid from ft), 1))->>'order_id')::uuid;
select tests.logout();
update public.ticket_orders set status = 'refunded' where id in (select id from fo where name in ('a', 'f'));
select tests.fails($$ delete from public.events where id = '00000000-0000-0000-0000-0000000b0001' $$, 'meet_has_tickets',
  'nor while someone is checking out (their payment would land on nothing)');
rollback to savepoint s;

-- ---------- paid after the meet was cancelled ----------
savepoint s;
select tests.login(tests.id('buyer2'));
insert into fo select 'c', ((public.start_ticket_order((select paid::uuid from ft), 1))->>'order_id')::uuid;
select tests.login(tests.id('host'));
select public.cancel_meet('00000000-0000-0000-0000-0000000b0001', 'Rain');
select tests.logout();
set local role service_role;
create temp table pc as select public.pay_ticket_order((select id from fo where name = 'c'), 'cs_c', 'pi_c', 2674) as j;
create temp table qc as select public.tickets_to_refund() as j;
reset role;
select tests.eq((select j->>'status' from pc), 'refund_due', 'a payment after the meet was cancelled is recorded, not thrown back at Stripe');
select tests.eq((select count(*)::int from public.tickets where order_id = (select id from fo where name = 'c')), 0, 'no tickets for it');
select tests.eq((select (x->>'amount_cents')::int from qc, jsonb_array_elements(qc.j) x where x->>'order_id' = (select id::text from fo where name = 'c')), 2674,
  'and it''s refunded in full by the daily job');
-- Un-cancelled before the job runs: still owed.
select tests.login(tests.id('host'));
select public.cancel_meet('00000000-0000-0000-0000-0000000b0001', null, true);
select tests.eq((public.refund_ticket_check((select id from fo where name = 'c')))->>'status', 'refund_due', 'the host can''t refund it again (TUNR already is)');
select tests.logout();
set local role service_role;
create temp table qc2 as select public.tickets_to_refund() as j;
reset role;
select tests.ok(exists (select 1 from qc2, jsonb_array_elements(qc2.j) x where x->>'order_id' = (select id::text from fo where name = 'c')), 'still refunded if the meet is back on');
rollback to savepoint s;

-- ---------- paid after the hold ran out ----------
savepoint s;
select tests.login(tests.id('buyer2'));
insert into fo select 'late', ((public.start_ticket_order((select paid::uuid from ft), 1))->>'order_id')::uuid;
select tests.logout();
update public.ticket_orders set expires_at = now() - interval '1 minute' where id = (select id from fo where name = 'late');
select tests.login(tests.id('other'));
insert into fo select 'b', ((public.start_ticket_order((select paid::uuid from ft), 1))->>'order_id')::uuid;
select tests.logout();
set local role service_role;
create temp table pl as select
  public.pay_ticket_order((select id from fo where name = 'b'), 'cs_b', 'pi_b', 2674) as b,
  public.pay_ticket_order((select id from fo where name = 'late'), 'cs_l', 'pi_l', 2674) as late;
create temp table ql as select public.tickets_to_refund() as j;
reset role;
select tests.eq((select late->>'reason' from pl), 'sold_out', 'a payment after the hold ran out, with the seat resold, is refunded');
select tests.eq((select count(*)::int from public.tickets where ticket_type_id = (select paid::uuid from ft) and not void), 2, 'a 2-seat ticket never sells 3');
select tests.ok(exists (select 1 from ql, jsonb_array_elements(ql.j) x where x->>'order_id' = (select id::text from fo where name = 'late')), 'queued for the daily job');
rollback to savepoint s;

savepoint s;
select tests.login(tests.id('buyer2'));
insert into fo select 'late', ((public.start_ticket_order((select paid::uuid from ft), 1))->>'order_id')::uuid;
select tests.logout();
update public.ticket_orders set expires_at = now() - interval '1 minute' where id = (select id from fo where name = 'late');
set local role service_role;
create temp table pl2 as select public.pay_ticket_order((select id from fo where name = 'late'), 'cs_l', 'pi_l', 2674) as j;
reset role;
select tests.eq((select j->>'status' from pl2), 'ok', 'late but the seat is still free: tickets as usual');
rollback to savepoint s;

-- ---------- currency ----------
savepoint s;
select tests.login(tests.id('buyer2'));
insert into fo select 'cur', ((public.start_ticket_order((select paid::uuid from ft), 1))->>'order_id')::uuid;
select tests.logout();
set local role service_role;
create temp table pcur as select
  public.pay_ticket_order((select id from fo where name = 'cur'), 'cs', 'pi', 999999, 'jpy') as jpy,
  public.pay_ticket_order((select id from fo where name = 'cur'), 'cs', 'pi', 2674, 'USD') as usd;
reset role;
select tests.eq((select jpy->>'status' from pcur), 'wrong_currency', 'only US dollars count as paid');
select tests.eq((select usd->>'status' from pcur), 'ok', 'USD in any case');
rollback to savepoint s;
select tests.login(tests.id('buyer'));
select tests.fails($$ select public.pay_ticket_order((select id from fo where name = 'a'), 'x', 'x', 999999, 'usd') $$, 'permission denied', 'buyers still can''t mark orders paid');
select tests.logout();

-- ---------- whose money a refund comes out of ----------
select tests.login(tests.id('cohost'));
select tests.eq((public.refund_ticket_check((select id from fo where name = 'a')))->>'status', 'owner_only',
  'a co-host can''t refund money out of the owner''s Stripe account');
select tests.eq((public.refund_ticket_check((select id from fo where name = 'f')))->>'status', 'ok', 'but can cancel a free ticket');
select tests.login(tests.id('host'));
select tests.eq((public.refund_ticket_check((select id from fo where name = 'a')))->>'amount_cents', '2500', 'the owner refunds their own sales');
select tests.logout();
savepoint s;
update public.events set created_by = tests.id('other') where id = '00000000-0000-0000-0000-0000000b0001';
select tests.login(tests.id('other'));
select tests.eq((public.refund_ticket_check((select id from fo where name = 'a')))->>'status', 'owner_only',
  'a new owner (meet handed over) can''t refund sales paid to the old one');
select tests.logout();
rollback to savepoint s;

-- ---------- the daily job ----------
savepoint s;
select tests.login(tests.id('buyer2'));
insert into fo select 'nopi', ((public.start_ticket_order((select paid::uuid from ft), 1))->>'order_id')::uuid;
select tests.logout();
set local role service_role;
select public.pay_ticket_order((select id from fo where name = 'nopi'), 'cs', null, 2674);
reset role;
update public.events set cancelled_at = now() where id = '00000000-0000-0000-0000-0000000b0001';
set local role service_role;
create temp table q1 as select public.tickets_to_refund() as j;
select public.note_ticket_refund_failed((select id from fo where name = 'a'), 'card_declined');
select public.note_ticket_refund_failed((select id from fo where name = 'a'), 'card_declined');
create temp table q2 as select public.tickets_to_refund() as j;
reset role;
select tests.eq((select x->>'free' from q1, jsonb_array_elements(q1.j) x where x->>'order_id' = (select id::text from fo where name = 'nopi')), 'false',
  'a paid order with no payment on file is never refunded as "free" ($0)');
select tests.eq((select x->>'free' from q1, jsonb_array_elements(q1.j) x where x->>'order_id' = (select id::text from fo where name = 'f')), 'true', 'free ones are');
select tests.eq((select q2.j->(jsonb_array_length(q2.j) - 1)->>'order_id' from q2), (select id::text from fo where name = 'a'),
  'a refund Stripe keeps refusing goes to the back of the line, not blocking the rest');
select tests.eq((select refund_error from public.ticket_orders where id = (select id from fo where name = 'a')), 'card_declined', 'with why');
select tests.login(tests.id('host'));
select tests.fails($$ select public.note_ticket_refund_failed((select id from fo where name = 'a'), 'x') $$, 'permission denied', 'server only');
select tests.logout();
rollback to savepoint s;

-- ---------- blocks ----------
savepoint s;
insert into public.blocks (blocker_id, blocked_id) values (tests.id('host'), tests.id('buyer2'));
select tests.login(tests.id('buyer2'));
select tests.eq((public.start_ticket_order((select free::uuid from ft), 1))->>'status', 'not_on_sale', 'someone the owner blocked can''t get tickets');
select tests.logout();
rollback to savepoint s;
savepoint s;
insert into public.blocks (blocker_id, blocked_id) values (tests.id('buyer2'), tests.id('host'));
select tests.login(tests.id('buyer2'));
select tests.eq((public.start_ticket_order((select free::uuid from ft), 1))->>'status', 'not_on_sale', 'nor someone who blocked the owner');
select tests.logout();
rollback to savepoint s;

rollback;
