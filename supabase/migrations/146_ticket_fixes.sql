-- Fixes from the Tickets security audit (145, already live):
--
--   * A meet with ticket sales can't be deleted (by its owner, by deleting
--     the owner's account, or by anyone). Deleting it wiped the orders and
--     tickets, so the daily job never refunded anyone and the host kept the
--     money; a checkout finishing afterwards was charged with no order left.
--     Cancel it instead: everyone is refunded, then it can be deleted.
--   * A payment that lands after the meet was cancelled or taken down no
--     longer fails (the "no RSVPs to a cancelled meet" rule threw, Stripe kept
--     retrying, and the buyer was charged with no tickets and no refund). It's
--     recorded as paid and queued for a full refund instead.
--   * A payment that lands after its 31-minute hold ran out, when the seats
--     were sold to someone else meanwhile, no longer oversells: no tickets,
--     a full refund.
--   * Only US dollars count as paid (pay_ticket_order takes the currency).
--   * Refunds come only out of the caller's own Stripe account: a co-host, or
--     a new owner after a meet was handed over, can't refund sales that were
--     paid to someone else. (Free tickets: any host can still cancel them.)
--   * The daily refund job: a paid order is never treated as free (that marked
--     it refunded with $0 and no money back), and failures go to the back of
--     the line (refund_tries) instead of blocking every refund behind them.
--   * Someone the meet's owner blocked (or who blocked them) can't buy.

alter table public.ticket_orders add column if not exists refund_due text; -- why the server owes a full refund
alter table public.ticket_orders add column if not exists refund_tries integer not null default 0;
alter table public.ticket_orders add column if not exists refund_error text;

-- ---------- no deleting a meet with sales ----------
create or replace function public.no_delete_ticketed_meet()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Paid orders, or a checkout that may still be paid (Stripe retries late webhooks).
  if exists (select 1 from public.ticket_orders o
              where o.event_id = old.id
                and (o.status = 'paid' or (o.status = 'pending' and o.expires_at > now() - interval '1 day'))) then
    raise exception 'meet_has_tickets';
  end if;
  return old;
end;
$$;
drop trigger if exists no_delete_ticketed_meet on public.events;
create trigger no_delete_ticketed_meet before delete on public.events for each row execute function public.no_delete_ticketed_meet();

-- A seat owed a refund isn't taken.
create or replace function public.ticket_type_taken(p_type uuid)
returns integer
language sql
stable
set search_path = public
as $$
  select coalesce(sum(qty), 0)::int from public.ticket_orders
   where ticket_type_id = p_type
     and ((status = 'paid' and refund_due is null) or (status = 'pending' and expires_at > now()));
$$;
revoke execute on function public.ticket_type_taken(uuid) from public, anon, authenticated;

-- ---------- buying: not from a host who blocked you ----------
create or replace function public.start_ticket_order(p_type uuid, p_qty integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  t public.ticket_types;
  e public.events;
  k public.ticket_settings;
  v_fee int;
  v_mine int;
  o public.ticket_orders;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  if not public.email_confirmed(v_uid) then
    return jsonb_build_object('status', 'unconfirmed');
  end if;
  select * into k from public.ticket_settings where id = 1;
  if p_qty is null or p_qty < 1 or p_qty > k.max_per_order then
    return jsonb_build_object('status', 'bad_qty', 'max', k.max_per_order);
  end if;
  -- One buyer at a time per ticket type, so the last seats aren't sold twice.
  perform pg_advisory_xact_lock(hashtext('tunr_tickets:' || coalesce(p_type::text, '')));
  select * into t from public.ticket_types where id = p_type;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  select * into e from public.events where id = t.event_id;
  if not public.can_access_event(e.id) or not k.open or not public.ticket_event_open(e) or not t.active
     or (t.sales_end is not null and t.sales_end <= now())
     or (e.created_by is not null and public.blocked_either_way(v_uid, e.created_by)) then
    return jsonb_build_object('status', 'not_on_sale');
  end if;
  if t.price_cents > 0 and not public.payout_ready(e.created_by) then
    return jsonb_build_object('status', 'not_on_sale');
  end if;
  if t.capacity is not null and public.ticket_type_taken(t.id) + p_qty > t.capacity then
    return jsonb_build_object('status', 'sold_out', 'left', greatest(0, t.capacity - public.ticket_type_taken(t.id)));
  end if;
  -- At most max_per_order of a ticket type per person (paid or being paid).
  v_mine := (select coalesce(sum(qty), 0) from public.ticket_orders
              where ticket_type_id = t.id and buyer_id = v_uid and (status = 'paid' or (status = 'pending' and expires_at > now())));
  if v_mine + p_qty > k.max_per_order then
    return jsonb_build_object('status', 'limit', 'max', k.max_per_order, 'have', v_mine);
  end if;
  if (select count(*) from public.ticket_orders where buyer_id = v_uid and status = 'pending' and created_at > now() - interval '1 hour') >= 6 then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  v_fee := public.ticket_fee_cents(t.price_cents);
  insert into public.ticket_orders (event_id, ticket_type_id, buyer_id, qty, unit_cents, fee_cents, total_cents, stripe_account, status, expires_at, paid_at)
  values (e.id, t.id, v_uid, p_qty, t.price_cents, v_fee * p_qty, (t.price_cents + v_fee) * p_qty,
          (select stripe_account from public.host_payouts where user_id = e.created_by),
          case when t.price_cents = 0 then 'paid' else 'pending' end,
          case when t.price_cents = 0 then null else now() + interval '31 minutes' end,
          case when t.price_cents = 0 then now() end)
  returning * into o;
  if t.price_cents = 0 then
    perform public.issue_ticket_order(o.id);
    return jsonb_build_object('status', 'ok', 'free', true, 'order_id', o.id);
  end if;
  return jsonb_build_object('status', 'ok', 'free', false, 'order_id', o.id, 'qty', p_qty,
    'unit_cents', t.price_cents, 'fee_cents', v_fee, 'total_cents', o.total_cents, 'stripe_account', o.stripe_account,
    'ticket_name', t.name, 'event_title', e.title, 'event_id', e.id);
end;
$$;
revoke execute on function public.start_ticket_order(uuid, integer) from public, anon;
grant execute on function public.start_ticket_order(uuid, integer) to authenticated;

-- ---------- Stripe's webhook: paid ----------
-- Never throws for a real payment (Stripe would retry for days while the
-- buyer is charged): a payment TUNR can't honour is recorded and refunded.
drop function if exists public.pay_ticket_order(uuid, text, text, integer);
create or replace function public.pay_ticket_order(p_order uuid, p_session text, p_payment_intent text, p_amount_cents integer, p_currency text default 'usd')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.ticket_orders;
  e public.events;
  t public.ticket_types;
  v_due text;
begin
  select * into o from public.ticket_orders where id = p_order for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if o.status <> 'pending' then
    return jsonb_build_object('status', 'already');
  end if;
  if lower(coalesce(p_currency, '')) <> 'usd' then
    return jsonb_build_object('status', 'wrong_currency');
  end if;
  if p_amount_cents is null or p_amount_cents < o.total_cents then
    return jsonb_build_object('status', 'underpaid');
  end if;
  -- The same lock start_ticket_order takes, so the seat count is settled.
  perform pg_advisory_xact_lock(hashtext('tunr_tickets:' || o.ticket_type_id::text));
  select * into e from public.events where id = o.event_id;
  select * into t from public.ticket_types where id = o.ticket_type_id;
  if e.cancelled_at is not null or coalesce(e.hidden, false) then
    v_due := 'meet_cancelled';
  elsif o.expires_at <= now() and t.capacity is not null
        and public.ticket_type_taken(t.id) + o.qty > t.capacity then
    v_due := 'sold_out'; -- the hold ran out and the seats went to someone else
  end if;
  update public.ticket_orders set status = 'paid', paid_at = now(), stripe_session = p_session, payment_intent = p_payment_intent,
    expires_at = null, refund_due = v_due
   where id = p_order;
  if v_due is not null then
    return jsonb_build_object('status', 'refund_due', 'reason', v_due);
  end if;
  perform public.issue_ticket_order(p_order);
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function public.pay_ticket_order(uuid, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.pay_ticket_order(uuid, text, text, integer, text) to service_role;

-- ---------- refunds ----------
-- Paid orders: only from the caller's own Stripe account (the one the money
-- went to). Free orders: any host.
create or replace function public.refund_ticket_check(p_order uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  o public.ticket_orders;
begin
  select * into o from public.ticket_orders where id = p_order;
  if not found or not public.is_event_host(o.event_id) then
    return jsonb_build_object('status', 'not_found');
  end if;
  if o.status <> 'paid' then
    return jsonb_build_object('status', 'not_paid');
  end if;
  if o.refund_due is not null then
    return jsonb_build_object('status', 'refund_due'); -- TUNR is already refunding it in full
  end if;
  if o.unit_cents = 0 then
    return jsonb_build_object('status', 'ok', 'free', true, 'order_id', o.id);
  end if;
  if o.stripe_account is null or o.stripe_account is distinct from (select stripe_account from public.host_payouts where user_id = auth.uid()) then
    return jsonb_build_object('status', 'owner_only');
  end if;
  if o.payment_intent is null then
    return jsonb_build_object('status', 'not_paid');
  end if;
  return jsonb_build_object('status', 'ok', 'free', false, 'order_id', o.id, 'payment_intent', o.payment_intent,
    'amount_cents', o.qty * o.unit_cents);
end;
$$;
revoke execute on function public.refund_ticket_check(uuid) from public, anon;
grant execute on function public.refund_ticket_check(uuid) to authenticated;

-- The daily job: cancelled or removed meets, and payments TUNR couldn't
-- honour. A paid order is never "free"; ones that keep failing go last.
create or replace function public.tickets_to_refund()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('order_id', o.id, 'payment_intent', o.payment_intent, 'amount_cents', o.total_cents,
    'free', o.unit_cents = 0, 'reason', coalesce(o.refund_due, 'meet_cancelled'))
    order by o.refund_tries, o.paid_at), '[]'::jsonb)
    from public.ticket_orders o join public.events e on e.id = o.event_id
   where o.status = 'paid' and (e.cancelled_at is not null or coalesce(e.hidden, false) or o.refund_due is not null);
$$;
revoke execute on function public.tickets_to_refund() from public, anon, authenticated;
grant execute on function public.tickets_to_refund() to service_role;

-- The daily job, when Stripe refused a refund: try it again later, after the others.
create or replace function public.note_ticket_refund_failed(p_order uuid, p_error text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.ticket_orders set refund_tries = refund_tries + 1, refund_error = left(p_error, 300)
   where id = p_order and status = 'paid';
$$;
revoke execute on function public.note_ticket_refund_failed(uuid, text) from public, anon, authenticated;
grant execute on function public.note_ticket_refund_failed(uuid, text) to service_role;
