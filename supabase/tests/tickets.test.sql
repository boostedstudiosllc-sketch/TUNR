-- 145: tickets for one-off meets, paid to the host through Stripe Connect.
begin;

select tests.user('host');
select tests.user('cohost');
select tests.user('buyer');
select tests.user('other');
select tests.user('newbie', false);
select tests.user('boss', true, true);
select tests.logout();

insert into public.events (id, title, created_by, start_at, end_at, location, lat, lng) values
  ('00000000-0000-0000-0000-0000000a0001', 'Spring Show', tests.id('host'), now() + interval '10 days', now() + interval '10 days 5 hours', 'Lot', 33.75, -84.39);
insert into public.events (id, title, created_by, start_at, location, recurrence) values
  ('00000000-0000-0000-0000-0000000a0002', 'Weekly Meet', tests.id('host'), now() + interval '2 days', 'Lot', 'weekly:SAT');

-- ---------- hosts set up tickets ----------
select tests.login(tests.id('other'));
select tests.eq((public.save_ticket_type('00000000-0000-0000-0000-0000000a0001', null, 'Spectator', 0))->>'status', 'not_host', 'only hosts sell tickets');
select tests.login(tests.id('host'));
select tests.eq((public.save_ticket_type('00000000-0000-0000-0000-0000000a0002', null, 'Spectator', 0))->>'status', 'recurring', 'not for weekly meets');
select tests.eq((public.save_ticket_type('00000000-0000-0000-0000-0000000a0001', null, 'Show car', 2500, 2))->>'status', 'payouts_needed', 'paid tickets need a payout account first');
select tests.eq((public.save_ticket_type('00000000-0000-0000-0000-0000000a0001', null, 'Show car', 50))->>'status', 'bad_price', 'at least $1 (or free)');
select tests.eq((public.save_ticket_type('00000000-0000-0000-0000-0000000a0001', null, 'Shit pass', 0))->>'status', 'bad_name', 'clean names');
create temp table free_t as select (public.save_ticket_type('00000000-0000-0000-0000-0000000a0001', null, 'Spectator', 0, 3))->>'id' as id;
grant select on free_t to authenticated, anon, service_role;
select tests.ok((select id is not null from free_t), 'free tickets need no payout account');
select tests.fails($$ select * from public.ticket_types $$, 'permission denied', 'the tables are closed');
select tests.fails($$ select public.set_payout_account(auth.uid(), 'acct_fake', true, true, true) $$, 'permission denied', 'hosts can''t mark their own account ready');
select tests.logout();

-- The server links the host's Stripe account; Stripe says it can take payments.
create temp table hid as select tests.id('host') as id;
grant select on hid to service_role;
set local role service_role;
select public.set_payout_account((select id from hid), 'acct_host1', false, false, false);
select public.sync_payout_account('acct_host1', true, true, true);
reset role;
select tests.login(tests.id('host'));
select tests.eq((public.my_payout_account())->>'charges_enabled', 'true', 'the host sees they can take payments');
create temp table paid_t as select (public.save_ticket_type('00000000-0000-0000-0000-0000000a0001', null, 'Show car', 2500, 2))->>'id' as id;
grant select on paid_t to authenticated, anon, service_role;
select tests.ok((select id is not null from paid_t), 'now paid tickets');
select tests.logout();

-- ---------- what's on sale ----------
select tests.login(null);
create temp table pub as select public.event_tickets('00000000-0000-0000-0000-0000000a0001') as j;
grant select on pub to authenticated, anon, service_role;
select tests.eq((select jsonb_array_length(j->'types') from pub), 2, 'everyone sees what''s on sale');
select tests.eq((select (x->>'fee_cents')::int from pub, jsonb_array_elements(j->'types') x where x->>'name' = 'Show car'), 174, '$0.99 + 3% of $25 = $1.74');
select tests.eq((select (x->>'fee_cents')::int from pub, jsonb_array_elements(j->'types') x where x->>'name' = 'Spectator'), 0, 'no fee on free tickets');
select tests.ok((select j->>'payout_ready' is null from pub), 'visitors don''t see the host''s payout state');
select tests.fails($$ select public.start_ticket_order((select id::uuid from free_t), 1) $$, 'permission denied', 'signed out can''t order');
select tests.logout();

-- ---------- buying ----------
select tests.login(tests.id('newbie'));
select tests.eq((public.start_ticket_order((select id::uuid from free_t), 1))->>'status', 'unconfirmed', 'confirm your email first');
select tests.login(tests.id('buyer'));
select tests.eq((public.start_ticket_order((select id::uuid from free_t), 11))->>'status', 'bad_qty', '10 at a time at most');
select tests.eq((public.start_ticket_order((select id::uuid from free_t), 2))->>'free', 'true', 'free tickets are issued at once');
select tests.eq((select jsonb_array_length(public.my_tickets())), 2, 'two tickets with codes');
select tests.ok((select bool_and(x->>'code' ~ '^[A-Z2-9]{10}$') from jsonb_array_elements(public.my_tickets()) x), 'each with a 10-character code');
select tests.eq((public.start_ticket_order((select id::uuid from free_t), 2))->>'status', 'sold_out', 'only 3 spectator spots');
create temp table o1 as select public.start_ticket_order((select id::uuid from paid_t), 2) as j;
grant select on o1 to authenticated, anon, service_role;
select tests.eq((select j->>'status' from o1), 'ok', 'a paid order starts');
select tests.eq((select (j->>'total_cents')::int from o1), 5348, '2 × ($25 + $1.74)');
select tests.eq((select j->>'stripe_account' from o1), 'acct_host1', 'money goes to the host''s account');
select tests.eq((select jsonb_array_length(public.my_tickets())), 2, 'no tickets until it''s paid');
select tests.login(tests.id('other'));
select tests.eq((public.start_ticket_order((select id::uuid from paid_t), 1))->>'status', 'sold_out', 'seats are held while someone pays');
select tests.logout();

-- Stripe: underpaid is refused; paid issues the tickets once.
set local role service_role;
create temp table p1 as select
  public.pay_ticket_order((select (j->>'order_id')::uuid from o1), 'cs_1', 'pi_1', 100) as a,
  public.pay_ticket_order((select (j->>'order_id')::uuid from o1), 'cs_1', 'pi_1', 5348) as b,
  public.pay_ticket_order((select (j->>'order_id')::uuid from o1), 'cs_1', 'pi_1', 5348) as c;
reset role;
select tests.eq((select a->>'status' from p1), 'underpaid', 'underpaid is refused');
select tests.eq((select b->>'status' from p1), 'ok', 'paid');
select tests.eq((select c->>'status' from p1), 'already', 'only once');
select tests.eq((select count(*)::int from public.tickets where order_id = (select (j->>'order_id')::uuid from o1)), 2, 'two tickets issued');
select tests.ok(exists (select 1 from public.rsvps where user_id = tests.id('buyer') and event_id = '00000000-0000-0000-0000-0000000a0001' and status = 'going'), 'the buyer is RSVP''d going');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('buyer') and kind = 'ticket'), 'and told');
select tests.login(tests.id('buyer'));
select tests.fails($$ select public.pay_ticket_order((select (j->>'order_id')::uuid from o1), 'x', 'x', 999999) $$, 'permission denied', 'buyers can''t mark orders paid');
select tests.fails($$ select * from public.tickets $$, 'permission denied', 'or read tickets directly');
select tests.eq((public.scan_ticket((select x->>'code' from jsonb_array_elements(public.my_tickets()) x limit 1)))->>'status', 'not_found', 'buyers can''t admit themselves');

-- ---------- the gate ----------
create temp table code1 as select code from public.my_tickets() j(j), jsonb_array_elements(j) x(x), lateral (select x->>'code' as code) c where x->>'type' = 'Show car' limit 1;
grant select on code1 to authenticated, anon, service_role;
select tests.login(tests.id('host'));
select tests.eq((public.scan_ticket(lower((select code from code1))))->>'status', 'ok', 'the host scans a ticket in (any case)');
select tests.eq((public.scan_ticket((select code from code1)))->>'status', 'used', 'once only');
select tests.eq((public.scan_ticket('ZZZZZZZZZZ'))->>'status', 'not_found', 'a made-up code');
create temp table sales as select public.host_ticket_sales('00000000-0000-0000-0000-0000000a0001') as j;
grant select on sales to authenticated, anon, service_role;
select tests.eq((select (j->>'gross_cents')::int from sales), 5000, 'sales: $50 of tickets (TUNR''s fee isn''t theirs)');
select tests.eq((select (x->>'checked_in')::int from sales, jsonb_array_elements(j->'types') x where x->>'name' = 'Show car'), 1, 'and who''s in');
select tests.eq((public.save_ticket_type('00000000-0000-0000-0000-0000000a0001', (select id::uuid from paid_t), 'Show car', 3000, 2))->>'status', 'has_sales', 'the price can''t change after sales');
select tests.eq((public.save_ticket_type('00000000-0000-0000-0000-0000000a0001', (select id::uuid from paid_t), 'Show car', 2500, 1))->>'status', 'below_sold', 'nor the limit go under what''s sold');
select tests.eq((public.refund_ticket_check((select (j->>'order_id')::uuid from o1)))->>'amount_cents', '5000', 'a host refund is the ticket price');
select tests.login(tests.id('other'));
select tests.eq((public.host_ticket_sales('00000000-0000-0000-0000-0000000a0001'))->>'status', 'not_host', 'others can''t see sales');
select tests.eq((public.refund_ticket_check((select (j->>'order_id')::uuid from o1)))->>'status', 'not_found', 'or refund');
select tests.eq((public.scan_ticket((select code from code1)))->>'status', 'not_found', 'or scan');
select tests.logout();

-- ---------- cancelled: everyone refunded ----------
update public.events set cancelled_at = now() where id = '00000000-0000-0000-0000-0000000a0001';
set local role service_role;
create temp table rf as select public.tickets_to_refund() as j;
reset role;
select tests.eq((select jsonb_array_length(j) from rf), 2, 'a cancelled meet''s orders are queued for refunds');
select tests.eq((select (x->>'amount_cents')::int from rf, jsonb_array_elements(j) x where not (x->>'free')::boolean), 5348, 'in full, TUNR''s fee too');
set local role service_role;
select public.mark_ticket_order_refunded((select (j->>'order_id')::uuid from o1), 5348, 'The meet was cancelled.');
reset role;
select tests.ok((select bool_and(void) from public.tickets where order_id = (select (j->>'order_id')::uuid from o1)), 'refunded tickets stop working');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('buyer') and title like '%Refund%' and body like '%53.48%'), 'the buyer is told how much');
select tests.login(tests.id('host'));
select tests.eq((public.scan_ticket((select code from code1)))->>'status', 'void', 'a refunded ticket is turned away');
select tests.logout();

-- ---------- admins ----------
select tests.login(tests.id('buyer'));
select tests.fails($$ select public.admin_ticket_stats() $$, 'admins_only', 'members can''t see totals');
select tests.fails($$ select public.admin_set_ticket_settings(0, 0, 50, true) $$, 'admins_only', 'or change the fee');
select tests.login(tests.id('boss'));
select tests.eq((public.admin_set_ticket_settings(149, 5, 10, true))->>'status', 'ok', 'admins set the fee');
select tests.eq(public.ticket_fee_cents(2000), 249, '$1.49 + 5% of $20');
select tests.ok((public.admin_ticket_stats())->>'tickets_sold' is not null, 'admins see totals');
select tests.logout();

rollback;
