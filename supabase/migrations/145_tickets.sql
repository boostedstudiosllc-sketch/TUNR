-- Tickets for car shows and meets: hosts sell show-car entry, spectator
-- passes and the like; buyers pay the ticket price plus TUNR's service fee
-- ($0.99 + 3% a ticket by default, admin-set). Free tickets work too.
--
-- Money goes straight to the host through Stripe Connect (Express): the
-- host links a bank account once (Stripe checks who they are), each sale is
-- a destination charge to the meet owner's Stripe account, and TUNR keeps
-- only its fee (the application fee). TUNR never holds hosts' money.
--
-- Each ticket has its own code (a QR on the buyer's phone). At the gate the
-- host scans it (or types the code): admitted once. A cancelled or removed
-- meet is refunded in full by the daily job (api/_routes/daily.js); a host
-- can also refund one order (the ticket price; TUNR's fee is kept).
--
-- One-off meets only (not weekly or monthly ones): a ticket is for one day.
--
--   ticket_settings            fee and limits (admins)
--   host_payouts               a host's Stripe account and whether it can take money
--   ticket_types               what a meet sells (name, price, how many, sales end)
--   ticket_orders / tickets    who bought what; each ticket's code and gate check
--
--   event_tickets(event)               everyone: what's on sale, the fee, how many left
--   save_ticket_type(...)              hosts
--   start_ticket_order(type, qty)      buyers: holds seats 31 min (paid) or issues free tickets
--   pay_ticket_order(...)              Stripe's webhook (service key only)
--   my_tickets()                       buyers: their tickets and codes
--   host_ticket_sales(event) / scan_ticket(code)   hosts: sales and the gate
--   refund_ticket_check(order)         hosts, before api/tickets refunds in Stripe
--   mark_ticket_order_refunded(...)    the server, after Stripe refunds
--   tickets_to_refund()                the daily job: paid orders for cancelled/removed meets
--   my_payout_account() / set_payout_account(...) / sync_payout_account(...)
--   admin_ticket_stats() / admin_set_ticket_settings(...)

create table if not exists public.ticket_settings (
  id integer primary key default 1 check (id = 1),
  fee_fixed_cents integer not null default 99 check (fee_fixed_cents between 0 and 1000),
  fee_percent numeric(4, 2) not null default 3.00 check (fee_percent between 0 and 20),
  max_per_order integer not null default 10 check (max_per_order between 1 and 50),
  open boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.ticket_settings (id) values (1) on conflict do nothing;
alter table public.ticket_settings enable row level security;
revoke all on public.ticket_settings from public, anon, authenticated;

create table if not exists public.host_payouts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  stripe_account text not null unique,
  charges_enabled boolean not null default false,
  payouts_enabled boolean not null default false,
  details_submitted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.host_payouts enable row level security;
revoke all on public.host_payouts from public, anon, authenticated;

create table if not exists public.ticket_types (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 40),
  description text check (char_length(description) <= 140),
  price_cents integer not null check (price_cents = 0 or price_cents between 100 and 100000),
  capacity integer check (capacity between 1 and 100000), -- null: no limit
  sales_end timestamptz,
  sort integer not null default 0,
  active boolean not null default true,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists ticket_types_event on public.ticket_types (event_id);
alter table public.ticket_types enable row level security;
revoke all on public.ticket_types from public, anon, authenticated;

create table if not exists public.ticket_orders (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  ticket_type_id uuid not null references public.ticket_types (id) on delete cascade,
  buyer_id uuid references auth.users (id) on delete set null,
  qty integer not null check (qty between 1 and 50),
  unit_cents integer not null,
  fee_cents integer not null, -- TUNR's fee for the whole order
  total_cents integer not null,
  stripe_account text, -- the host's, at the time of sale
  status text not null default 'pending' check (status in ('pending', 'paid', 'refunded')),
  expires_at timestamptz, -- a pending order holds seats until then
  stripe_session text,
  payment_intent text,
  paid_at timestamptz,
  refunded_at timestamptz,
  refund_cents integer,
  created_at timestamptz not null default now()
);
create index if not exists ticket_orders_type on public.ticket_orders (ticket_type_id, status);
create index if not exists ticket_orders_buyer on public.ticket_orders (buyer_id);
create index if not exists ticket_orders_event on public.ticket_orders (event_id, status);
alter table public.ticket_orders enable row level security;
revoke all on public.ticket_orders from public, anon, authenticated;

create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.ticket_orders (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  ticket_type_id uuid not null references public.ticket_types (id) on delete cascade,
  holder_id uuid references auth.users (id) on delete set null,
  code text not null unique,
  void boolean not null default false,
  checked_in_at timestamptz,
  checked_in_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists tickets_event on public.tickets (event_id);
create index if not exists tickets_holder on public.tickets (holder_id);
alter table public.tickets enable row level security;
revoke all on public.tickets from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['ticket_settings'] loop
    execute format('drop trigger if exists log_admin_change on public.%I', t);
    execute format('create trigger log_admin_change after insert or update or delete on public.%I for each row execute function public.log_admin_change()', t);
  end loop;
end $$;

-- TUNR's fee on one ticket at this price.
create or replace function public.ticket_fee_cents(p_price integer)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case when coalesce(p_price, 0) <= 0 then 0
              else s.fee_fixed_cents + round(p_price * s.fee_percent / 100.0)::int end
    from public.ticket_settings s where id = 1;
$$;
grant execute on function public.ticket_fee_cents(integer) to anon, authenticated;

-- Tickets taken (paid) or held (an unpaid checkout that hasn't run out).
create or replace function public.ticket_type_taken(p_type uuid)
returns integer
language sql
stable
set search_path = public
as $$
  select coalesce(sum(qty), 0)::int from public.ticket_orders
   where ticket_type_id = p_type and (status = 'paid' or (status = 'pending' and expires_at > now()));
$$;
revoke execute on function public.ticket_type_taken(uuid) from public, anon, authenticated;

-- Can this meet sell tickets right now? One-off, listed, not cancelled, not over.
create or replace function public.ticket_event_open(e public.events)
returns boolean
language sql
stable
set search_path = public
as $$
  select e.recurrence is null and not coalesce(e.hidden, false) and e.cancelled_at is null
     and e.start_at is not null and coalesce(e.end_at, e.start_at + interval '4 hours') > now();
$$;
revoke execute on function public.ticket_event_open(public.events) from public, anon, authenticated;

create or replace function public.payout_ready(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select charges_enabled from public.host_payouts where user_id = p_user), false);
$$;
revoke execute on function public.payout_ready(uuid) from public, anon, authenticated;

-- ---------- what's on sale ----------
create or replace function public.event_tickets(p_event uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  e public.events;
  v_uid uuid := auth.uid();
  v_open boolean;
  v_ready boolean;
begin
  select * into e from public.events where id = p_event;
  if not found or (coalesce(e.hidden, false) and not public.is_admin()) or not public.can_access_event(p_event) then
    return null;
  end if;
  v_open := public.ticket_event_open(e) and (select open from public.ticket_settings where id = 1);
  v_ready := public.payout_ready(e.created_by);
  return jsonb_build_object(
    'can_sell', e.recurrence is null,
    'open', v_open,
    'host', public.is_event_host(p_event),
    'payout_ready', case when public.is_event_host(p_event) then v_ready end,
    'max_per_order', (select max_per_order from public.ticket_settings where id = 1),
    'mine', case when v_uid is null then 0 else (select count(*) from public.tickets t where t.event_id = p_event and t.holder_id = v_uid and not t.void) end,
    'types', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name, 'description', t.description, 'price_cents', t.price_cents,
        'fee_cents', public.ticket_fee_cents(t.price_cents), 'capacity', t.capacity, 'sales_end', t.sales_end,
        'left', case when t.capacity is null then null else greatest(0, t.capacity - public.ticket_type_taken(t.id)) end,
        'on_sale', v_open and t.active and (t.sales_end is null or t.sales_end > now())
                   and (t.price_cents = 0 or v_ready)
                   and (t.capacity is null or public.ticket_type_taken(t.id) < t.capacity),
        'active', t.active)
        order by t.sort, t.price_cents, t.created_at)
        from public.ticket_types t
       where t.event_id = p_event and (t.active or public.is_event_host(p_event))), '[]'::jsonb));
end;
$$;
grant execute on function public.event_tickets(uuid) to anon, authenticated;

-- ---------- hosts: what's for sale ----------
create or replace function public.save_ticket_type(p_event uuid, p_id uuid, p_name text, p_price_cents integer,
  p_capacity integer default null, p_sales_end timestamptz default null, p_active boolean default true, p_description text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  e public.events;
  t public.ticket_types;
  v_name text := btrim(coalesce(p_name, ''));
  v_sold int;
begin
  if auth.uid() is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  select * into e from public.events where id = p_event for update;
  if not found or not public.is_event_host(p_event) then
    return jsonb_build_object('status', 'not_host');
  end if;
  if e.recurrence is not null then
    return jsonb_build_object('status', 'recurring'); -- tickets are for one-off meets
  end if;
  if not public.ticket_event_open(e) then
    return jsonb_build_object('status', 'meet_over');
  end if;
  if char_length(v_name) not between 2 and 40 or public.clean_words(v_name) <> v_name then
    return jsonb_build_object('status', 'bad_name');
  end if;
  if p_price_cents is null or not (p_price_cents = 0 or p_price_cents between 100 and 100000) then
    return jsonb_build_object('status', 'bad_price');
  end if;
  if p_capacity is not null and p_capacity not between 1 and 100000 then
    return jsonb_build_object('status', 'bad_capacity');
  end if;
  if char_length(coalesce(p_description, '')) > 140 then
    return jsonb_build_object('status', 'bad_description');
  end if;
  -- Paid tickets pay the meet's owner, so the owner needs a payout account.
  if p_price_cents > 0 and not public.payout_ready(e.created_by) then
    return jsonb_build_object('status', 'payouts_needed');
  end if;
  if (select count(*) from public.ticket_types where event_id = p_event) >= 8 and p_id is null then
    return jsonb_build_object('status', 'too_many');
  end if;
  if p_id is null then
    insert into public.ticket_types (event_id, name, description, price_cents, capacity, sales_end, active, created_by,
                                     sort)
    values (p_event, v_name, nullif(btrim(public.clean_words(p_description)), ''), p_price_cents, p_capacity, p_sales_end,
            coalesce(p_active, true), auth.uid(), (select coalesce(max(sort), 0) + 1 from public.ticket_types where event_id = p_event))
    returning * into t;
    return jsonb_build_object('status', 'ok', 'id', t.id);
  end if;
  select * into t from public.ticket_types where id = p_id and event_id = p_event for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  v_sold := (select coalesce(sum(qty), 0) from public.ticket_orders where ticket_type_id = p_id and status in ('paid', 'pending'));
  -- Once anyone has bought (or is checking out), the price stays put.
  if v_sold > 0 and p_price_cents <> t.price_cents then
    return jsonb_build_object('status', 'has_sales');
  end if;
  if p_capacity is not null and p_capacity < public.ticket_type_taken(p_id) then
    return jsonb_build_object('status', 'below_sold', 'sold', public.ticket_type_taken(p_id));
  end if;
  update public.ticket_types set name = v_name, description = nullif(btrim(public.clean_words(p_description)), ''),
    price_cents = p_price_cents, capacity = p_capacity, sales_end = p_sales_end, active = coalesce(p_active, true)
   where id = p_id;
  return jsonb_build_object('status', 'ok', 'id', p_id);
end;
$$;
revoke execute on function public.save_ticket_type(uuid, uuid, text, integer, integer, timestamptz, boolean, text) from public, anon;
grant execute on function public.save_ticket_type(uuid, uuid, text, integer, integer, timestamptz, boolean, text) to authenticated;

-- A ticket code: 10 letters and numbers, no look-alikes (0/O, 1/I/L).
create or replace function public.new_ticket_code()
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  a constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v text;
begin
  loop
    v := '';
    for i in 1..10 loop
      v := v || substr(a, 1 + floor(random() * length(a))::int, 1);
    end loop;
    exit when not exists (select 1 from public.tickets where code = v);
  end loop;
  return v;
end;
$$;
revoke execute on function public.new_ticket_code() from public, anon, authenticated;

-- Paid: tickets issued, RSVP'd going, the buyer told.
create or replace function public.issue_ticket_order(p_order uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.ticket_orders;
  e public.events;
begin
  select * into o from public.ticket_orders where id = p_order;
  select * into e from public.events where id = o.event_id;
  insert into public.tickets (order_id, event_id, ticket_type_id, holder_id, code)
  select o.id, o.event_id, o.ticket_type_id, o.buyer_id, public.new_ticket_code() from generate_series(1, o.qty);
  if o.buyer_id is not null then
    insert into public.rsvps (user_id, event_id, status) values (o.buyer_id, o.event_id, 'going')
    on conflict (user_id, event_id) do update set status = 'going';
    perform public.notify(o.buyer_id, 'ticket', left('🎟️ Your ' || case when o.qty > 1 then o.qty || ' tickets' else 'ticket' end || ' for ' || e.title, 120),
      'Show the QR code at the gate: Profile → My tickets.', 'open:tickets', 'ticket:' || o.id);
  end if;
end;
$$;
revoke execute on function public.issue_ticket_order(uuid) from public, anon, authenticated;

-- ---------- buying ----------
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
     or (t.sales_end is not null and t.sales_end <= now()) then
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

-- Stripe's webhook: a ticket checkout was paid. The amount must match.
create or replace function public.pay_ticket_order(p_order uuid, p_session text, p_payment_intent text, p_amount_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.ticket_orders;
begin
  select * into o from public.ticket_orders where id = p_order for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if o.status <> 'pending' then
    return jsonb_build_object('status', 'already');
  end if;
  if p_amount_cents is null or p_amount_cents < o.total_cents then
    return jsonb_build_object('status', 'underpaid');
  end if;
  update public.ticket_orders set status = 'paid', paid_at = now(), stripe_session = p_session, payment_intent = p_payment_intent, expires_at = null
   where id = p_order;
  perform public.issue_ticket_order(p_order);
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function public.pay_ticket_order(uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.pay_ticket_order(uuid, text, text, integer) to service_role;

create or replace function public.my_tickets()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'code', t.code, 'void', t.void, 'checked_in_at', t.checked_in_at,
    'type', y.name, 'event_id', e.id, 'event_title', e.title, 'start_at', e.start_at, 'end_at', e.end_at,
    'location', e.location, 'city', e.city, 'cancelled', e.cancelled_at is not null,
    'order_id', o.id, 'refunded', o.status = 'refunded')
    order by e.start_at desc, t.created_at), '[]'::jsonb)
    from public.tickets t
    join public.ticket_orders o on o.id = t.order_id
    join public.ticket_types y on y.id = t.ticket_type_id
    join public.events e on e.id = t.event_id
   where t.holder_id = auth.uid();
$$;
revoke execute on function public.my_tickets() from public, anon;
grant execute on function public.my_tickets() to authenticated;

-- ---------- hosts: sales and the gate ----------
create or replace function public.host_ticket_sales(p_event uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_event_host(p_event) and not public.is_admin() then
    return jsonb_build_object('status', 'not_host');
  end if;
  return jsonb_build_object('status', 'ok',
    'types', coalesce((
      select jsonb_agg(jsonb_build_object('id', y.id, 'name', y.name, 'price_cents', y.price_cents, 'capacity', y.capacity,
        'sold', (select coalesce(sum(qty), 0) from public.ticket_orders where ticket_type_id = y.id and status = 'paid'),
        'checked_in', (select count(*) from public.tickets where ticket_type_id = y.id and checked_in_at is not null and not void))
        order by y.sort, y.created_at)
        from public.ticket_types y where y.event_id = p_event), '[]'::jsonb),
    'gross_cents', (select coalesce(sum(qty * unit_cents), 0) from public.ticket_orders where event_id = p_event and status = 'paid'),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'buyer', p.username, 'qty', o.qty, 'type', y.name,
        'ticket_cents', o.qty * o.unit_cents, 'status', o.status, 'paid_at', o.paid_at, 'refunded_at', o.refunded_at)
        order by o.paid_at desc nulls last)
        from public.ticket_orders o
        join public.ticket_types y on y.id = o.ticket_type_id
        left join public.profiles p on p.id = o.buyer_id
       where o.event_id = p_event and o.status in ('paid', 'refunded')), '[]'::jsonb));
end;
$$;
revoke execute on function public.host_ticket_sales(uuid) from public, anon;
grant execute on function public.host_ticket_sales(uuid) to authenticated;

-- The gate: let a ticket in once.
create or replace function public.scan_ticket(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.tickets;
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if auth.uid() is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  select * into t from public.tickets where code = v_code for update;
  if not found or not public.is_event_host(t.event_id) then
    return jsonb_build_object('status', 'not_found'); -- not a ticket for a meet you host
  end if;
  if t.void then
    return jsonb_build_object('status', 'void', 'type', (select name from public.ticket_types where id = t.ticket_type_id));
  end if;
  if t.checked_in_at is not null then
    return jsonb_build_object('status', 'used', 'at', t.checked_in_at,
      'holder', (select username from public.profiles where id = t.holder_id),
      'type', (select name from public.ticket_types where id = t.ticket_type_id));
  end if;
  update public.tickets set checked_in_at = now(), checked_in_by = auth.uid() where id = t.id;
  return jsonb_build_object('status', 'ok', 'event_id', t.event_id,
    'holder', (select username from public.profiles where id = t.holder_id),
    'type', (select name from public.ticket_types where id = t.ticket_type_id),
    'checked_in', (select count(*) from public.tickets where event_id = t.event_id and checked_in_at is not null and not void),
    'total', (select count(*) from public.tickets where event_id = t.event_id and not void));
end;
$$;
revoke execute on function public.scan_ticket(text) from public, anon;
grant execute on function public.scan_ticket(text) to authenticated;

-- ---------- refunds ----------
-- A host refunding one order: checks it's theirs and paid. api/tickets then
-- refunds in Stripe (the ticket price, from the host's balance) and marks it.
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
  if o.unit_cents = 0 or o.payment_intent is null then
    return jsonb_build_object('status', 'ok', 'free', true, 'order_id', o.id);
  end if;
  return jsonb_build_object('status', 'ok', 'free', false, 'order_id', o.id, 'payment_intent', o.payment_intent,
    'amount_cents', o.qty * o.unit_cents);
end;
$$;
revoke execute on function public.refund_ticket_check(uuid) from public, anon;
grant execute on function public.refund_ticket_check(uuid) to authenticated;

create or replace function public.mark_ticket_order_refunded(p_order uuid, p_refund_cents integer, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.ticket_orders;
  e public.events;
begin
  select * into o from public.ticket_orders where id = p_order for update;
  if not found or o.status <> 'paid' then
    return jsonb_build_object('status', 'not_paid');
  end if;
  update public.ticket_orders set status = 'refunded', refunded_at = now(), refund_cents = coalesce(p_refund_cents, 0) where id = p_order;
  update public.tickets set void = true where order_id = p_order;
  select * into e from public.events where id = o.event_id;
  if o.buyer_id is not null then
    perform public.notify(o.buyer_id, 'ticket', left('🎟️ Refund for ' || e.title, 120),
      case when coalesce(p_refund_cents, 0) > 0
           then '$' || to_char(p_refund_cents / 100.0, 'FM999990.00') || ' is on its way back to your card (5–10 days). ' || coalesce(p_reason, '')
           else 'Your free ticket was cancelled. ' || coalesce(p_reason, '') end,
      'open:tickets', 'ticket-refund:' || o.id);
  end if;
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function public.mark_ticket_order_refunded(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.mark_ticket_order_refunded(uuid, integer, text) to service_role;

-- Hosts refunding a free order need no Stripe: done here.
create or replace function public.cancel_free_ticket_order(p_order uuid)
returns jsonb
language plpgsql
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
  if o.unit_cents <> 0 then
    return jsonb_build_object('status', 'paid_order');
  end if;
  return public.mark_ticket_order_refunded(p_order, 0, 'The host cancelled it.');
end;
$$;
revoke execute on function public.cancel_free_ticket_order(uuid) from public, anon;
grant execute on function public.cancel_free_ticket_order(uuid) to authenticated;

-- The daily job: paid orders for meets that were cancelled or taken down,
-- to refund in full (TUNR's fee too).
create or replace function public.tickets_to_refund()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('order_id', o.id, 'payment_intent', o.payment_intent, 'amount_cents', o.total_cents,
    'free', o.unit_cents = 0 or o.payment_intent is null) order by o.paid_at), '[]'::jsonb)
    from public.ticket_orders o join public.events e on e.id = o.event_id
   where o.status = 'paid' and (e.cancelled_at is not null or coalesce(e.hidden, false));
$$;
revoke execute on function public.tickets_to_refund() from public, anon, authenticated;
grant execute on function public.tickets_to_refund() to service_role;

-- ---------- payouts (Stripe Connect) ----------
create or replace function public.my_payout_account()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('linked', h.user_id is not null, 'charges_enabled', coalesce(h.charges_enabled, false),
    'payouts_enabled', coalesce(h.payouts_enabled, false), 'details_submitted', coalesce(h.details_submitted, false),
    'account', h.stripe_account)
    from (select 1) x left join public.host_payouts h on h.user_id = auth.uid();
$$;
revoke execute on function public.my_payout_account() from public, anon;
grant execute on function public.my_payout_account() to authenticated;

-- The server (api/tickets) after creating a host's Stripe account, and
-- whenever it reads the account's state from Stripe.
create or replace function public.set_payout_account(p_user uuid, p_account text, p_charges boolean, p_payouts boolean, p_details boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user is null or p_account !~ '^acct_[A-Za-z0-9]+$' then
    return jsonb_build_object('status', 'bad_account');
  end if;
  insert into public.host_payouts as h (user_id, stripe_account, charges_enabled, payouts_enabled, details_submitted)
  values (p_user, p_account, coalesce(p_charges, false), coalesce(p_payouts, false), coalesce(p_details, false))
  on conflict (user_id) do update set stripe_account = excluded.stripe_account, charges_enabled = excluded.charges_enabled,
    payouts_enabled = excluded.payouts_enabled, details_submitted = excluded.details_submitted, updated_at = now();
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function public.set_payout_account(uuid, text, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.set_payout_account(uuid, text, boolean, boolean, boolean) to service_role;

-- Stripe's account.updated (by account id).
create or replace function public.sync_payout_account(p_account text, p_charges boolean, p_payouts boolean, p_details boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  h public.host_payouts;
begin
  update public.host_payouts set charges_enabled = coalesce(p_charges, false), payouts_enabled = coalesce(p_payouts, false),
    details_submitted = coalesce(p_details, false), updated_at = now()
   where stripe_account = p_account
  returning * into h;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function public.sync_payout_account(text, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.sync_payout_account(text, boolean, boolean, boolean) to service_role;

-- ---------- admins ----------
create or replace function public.admin_ticket_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admins_only';
  end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'id' from public.ticket_settings s where id = 1),
    'hosts_linked', (select count(*) from public.host_payouts where charges_enabled),
    'paid_orders', (select count(*) from public.ticket_orders where status = 'paid'),
    'tickets_sold', (select coalesce(sum(qty), 0) from public.ticket_orders where status = 'paid'),
    'sales_cents', (select coalesce(sum(qty * unit_cents), 0) from public.ticket_orders where status = 'paid'),
    'fees_cents', (select coalesce(sum(fee_cents), 0) from public.ticket_orders where status = 'paid'),
    'fees_30d_cents', (select coalesce(sum(fee_cents), 0) from public.ticket_orders where status = 'paid' and paid_at > now() - interval '30 days'),
    'refunded_orders', (select count(*) from public.ticket_orders where status = 'refunded'),
    'events', coalesce((
      select jsonb_agg(x order by x.start_at desc) from (
        select e.id, e.title, e.start_at, e.cancelled_at is not null as cancelled,
               sum(o.qty) filter (where o.status = 'paid') as sold,
               sum(o.fee_cents) filter (where o.status = 'paid') as fees_cents,
               sum(o.qty * o.unit_cents) filter (where o.status = 'paid') as sales_cents
          from public.ticket_orders o join public.events e on e.id = o.event_id
         group by e.id order by e.start_at desc limit 50) x), '[]'::jsonb));
end;
$$;
revoke execute on function public.admin_ticket_stats() from public, anon;
grant execute on function public.admin_ticket_stats() to authenticated;

create or replace function public.admin_set_ticket_settings(p_fee_fixed_cents integer, p_fee_percent numeric, p_max_per_order integer, p_open boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admins_only';
  end if;
  if p_fee_fixed_cents not between 0 and 1000 or p_fee_percent not between 0 and 20 or p_max_per_order not between 1 and 50 then
    return jsonb_build_object('status', 'bad_value');
  end if;
  update public.ticket_settings set fee_fixed_cents = p_fee_fixed_cents, fee_percent = p_fee_percent,
    max_per_order = p_max_per_order, open = coalesce(p_open, open), updated_at = now() where id = 1;
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function public.admin_set_ticket_settings(integer, numeric, integer, boolean) from public, anon;
grant execute on function public.admin_set_ticket_settings(integer, numeric, integer, boolean) to authenticated;
