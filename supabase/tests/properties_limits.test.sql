-- Randomized checks for limits that past bugs got round: random sequences of
-- the moves a member (or a script calling the API) can make, and the limit
-- must hold after every one of them. setseed makes each run the same.
--   * 162: unsending messages made room for more (request and per-minute limits)
--   * 126: the same shop item split over cart lines beat the stock and 5-a-thing checks
--   * 146: ticket seats sold twice
--   * 012: an RSVP moved onto a private meet by UPDATE
-- docs/BUG_INVENTORY.md lists the bugs these guard.
begin;

select setseed(0.162);
select tests.user('quiet');     -- gets message requests, follows nobody
select tests.user('pesty');     -- keeps sending them
select tests.user('pal');       -- quiet follows pal: pal's messages land in chats
select tests.user('shopper');
select tests.user('boss', true, true);
select tests.user('seller');
select tests.user('joiner');
select tests.logout();
insert into public.user_follows (follower_id, followee_id) values (tests.id('quiet'), tests.id('pal'));

create temp table log (what text, n int, status text);
grant all on log to authenticated;

-- ============ 162: unsending never makes room ============
-- 40 random moves: send a request message, or unsend one of mine.
select tests.login(tests.id('pesty'));
do $$
declare r jsonb; m uuid;
begin
  for i in 1..40 loop
    if random() < 0.6 then
      r := public.send_dm(tests.id('quiet'), 'hi ' || i);
      insert into log values ('request', i, r->>'status');
    else
      select id into m from public.dm_messages where sender_id = auth.uid() order by random() limit 1;
      if m is not null then perform public.dm_unsend(m); insert into log values ('request', i, 'unsent'); end if;
    end if;
  end loop;
end $$;
select tests.eq((select count(*)::int from log where what = 'request' and status = 'ok'), 3, 'random sends and unsends: exactly 3 request messages ever get through');
select tests.eq((select string_agg(distinct status, ',') from log where what = 'request' and status not in ('ok', 'unsent')), 'wait_for_accept', 'every other send waits for them to answer');
select tests.logout();

-- 60 random moves in an accepted chat: never more than 20 sends a minute.
select tests.login(tests.id('pal'));
do $$
declare r jsonb; m uuid;
begin
  for i in 1..60 loop
    if random() < 0.7 then
      r := public.send_dm(tests.id('quiet'), 'yo ' || i);
      insert into log values ('chat', i, r->>'status');
    else
      select id into m from public.dm_messages where sender_id = auth.uid() order by random() limit 1;
      if m is not null then perform public.dm_unsend(m); insert into log values ('chat', i, 'unsent'); end if;
    end if;
  end loop;
end $$;
select tests.eq((select count(*)::int from log where what = 'chat' and status = 'ok'), 20, 'random sends and unsends: 20 sends in the minute, however many were unsent');
select tests.eq((select count(*)::int from log where what = 'chat' and status = 'ok' and n > (select min(n) from log where what = 'chat' and status = 'rate_limited')), 0,
  'once limited, nothing more gets through that minute');
select tests.logout();

-- ============ 126: shop stock and the 5-of-a-thing limit ============
update public.shop_settings set open = true;
create temp table hat as select id from public.shop_products where name = 'TUNR Hat';
grant select on hat to authenticated;
create temp table carts (stock int, lines jsonb, total int, status text);
grant all on carts to authenticated;
-- 150 random carts: the hat split over 1-4 lines of 1-4 each, against a random stock.
do $$
declare v_stock int; v_lines jsonb; v_total int; r jsonb; k int;
begin
  for i in 1..150 loop
    v_stock := floor(random() * 8)::int;
    update public.shop_products set stock = jsonb_build_object('One size', v_stock) where name = 'TUNR Hat';
    v_lines := '[]'; v_total := 0;
    for j in 1..(1 + floor(random() * 4)::int) loop
      k := 1 + floor(random() * 4)::int;
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('product', (select id from hat), 'qty', k));
      v_total := v_total + k;
    end loop;
    perform tests.login(tests.id('shopper'));
    r := public.start_order(v_lines);
    perform tests.logout();
    insert into carts values (v_stock, v_lines, v_total, r->>'status');
    -- Keep each cart on its own: drop any order it made.
    delete from public.shop_orders where user_id = tests.id('shopper');
  end loop;
end $$;
select tests.eq((select string_agg(total || ' of ' || stock || ' → ' || status, ', ') from (select * from carts where status = 'ok' and (total > stock or total > 5) limit 3) x),
  null, '150 random carts: an order only goes through when the lines together fit the stock and the 5-of-a-thing limit');
select tests.eq((select string_agg(total || ' of ' || stock || ' → ' || status, ', ') from (select * from carts where status <> 'ok' and total <= stock and total <= 5 limit 3) x),
  null, 'and one that fits always goes through');
select tests.ok((select count(*) filter (where status = 'ok') > 10 and count(*) filter (where status <> 'ok') > 10 from carts), 'both kinds of cart were tried');

-- ============ 146: no seat sold twice ============
insert into public.events (id, title, created_by, start_at, end_at, location, lat, lng) values
  ('00000000-0000-0000-0000-0000000f1460', 'Seat Show', tests.id('seller'), now() + interval '10 days', now() + interval '10 days 4 hours', 'Lot', 33.75, -84.39);
insert into public.host_payouts (user_id, stripe_account, charges_enabled) values (tests.id('seller'), 'acct_seats', true);
select tests.login(tests.id('seller'));
create temp table seat_types as select
  ((public.save_ticket_type('00000000-0000-0000-0000-0000000f1460', null, 'Paid seat', 2000, 7))->>'id')::uuid as paid,
  ((public.save_ticket_type('00000000-0000-0000-0000-0000000f1460', null, 'Free seat', 0, 9))->>'id')::uuid as free;
grant select on seat_types to authenticated;
select tests.logout();
do $$
begin
  for b in 1..8 loop perform tests.user('seat' || b); end loop;
end $$;
create temp table buys (n int, buyer int, kind text, qty int, taken_before int, cap int, status text);
grant all on buys to authenticated;
-- 80 random tries by 8 buyers, 1-4 seats at a time, at either type.
do $$
declare b int; q int; t uuid; k text; r jsonb; before int; cap int;
begin
  for i in 1..80 loop
    b := 1 + floor(random() * 8)::int;
    q := 1 + floor(random() * 4)::int;
    k := case when random() < 0.5 then 'paid' else 'free' end;
    t := case k when 'paid' then (select paid from seat_types) else (select free from seat_types) end;
    before := public.ticket_type_taken(t);
    cap := (select capacity from public.ticket_types where id = t);
    perform tests.login(tests.id('seat' || b));
    r := public.start_ticket_order(t, q);
    perform tests.logout();
    insert into buys values (i, b, k, q, before, cap, r->>'status');
  end loop;
end $$;
select tests.ok(public.ticket_type_taken((select paid from seat_types)) <= 7 and public.ticket_type_taken((select free from seat_types)) <= 9,
  'after 80 random tries, no type has more seats taken than it has');
select tests.eq((select string_agg(n || ': ' || qty || ' with ' || taken_before || '/' || cap || ' taken → ' || status, ', ') from (
    select * from buys where (status = 'ok' and taken_before + qty > cap) or (status = 'sold_out' and taken_before + qty <= cap) limit 3) x),
  null, 'each try is sold exactly when the seats are there');
select tests.ok((select count(*) filter (where status = 'ok') > 3 and count(*) filter (where status = 'sold_out') > 3 from buys), 'both sold and sold-out tries happened');

-- ============ 012: an RSVP can't be moved onto a private meet ============
insert into public.events (id, title, created_by, start_at, location, visibility) values
  ('00000000-0000-0000-0000-0000000f0121', 'Open Meet A', tests.id('boss'), now() + interval '3 days', 'Lot', 'public'),
  ('00000000-0000-0000-0000-0000000f0122', 'Open Meet B', tests.id('boss'), now() + interval '4 days', 'Lot', 'public'),
  ('00000000-0000-0000-0000-0000000f0123', 'Hidden Meet A', tests.id('boss'), now() + interval '3 days', 'Lot', 'private'),
  ('00000000-0000-0000-0000-0000000f0124', 'Hidden Meet B', tests.id('boss'), now() + interval '5 days', 'Lot', 'private'),
  ('00000000-0000-0000-0000-0000000f0125', 'Hidden Meet C', tests.id('boss'), now() + interval '6 days', 'Lot', 'private');
create temp table moves (n int, sql text, result text);
grant all on moves to authenticated;
select tests.login(tests.id('joiner'));
insert into public.rsvps (user_id, event_id, status) values
  (auth.uid(), '00000000-0000-0000-0000-0000000f0121', 'going'),
  (auth.uid(), '00000000-0000-0000-0000-0000000f0122', 'interested');
-- 60 random moves: change an RSVP's meet (and maybe its status) to a private one, or add one there.
do $$
declare v_sql text; v_from text; v_to text; n int;
begin
  for i in 1..60 loop
    v_from := (array['00000000-0000-0000-0000-0000000f0121', '00000000-0000-0000-0000-0000000f0122'])[1 + floor(random() * 2)::int];
    v_to := (array['00000000-0000-0000-0000-0000000f0123', '00000000-0000-0000-0000-0000000f0124', '00000000-0000-0000-0000-0000000f0125'])[1 + floor(random() * 3)::int];
    v_sql := case floor(random() * 3)::int
      when 0 then format('update public.rsvps set event_id = %L where user_id = auth.uid() and event_id = %L', v_to, v_from)
      when 1 then format('update public.rsvps set event_id = %L, status = %L where user_id = auth.uid()', v_to, (array['going', 'interested'])[1 + floor(random() * 2)::int])
      else format('insert into public.rsvps (user_id, event_id, status) values (auth.uid(), %L, %L)', v_to, 'going') end;
    begin
      execute v_sql;
      get diagnostics n = row_count;
      insert into moves values (i, v_sql, case when n = 0 then 'nothing changed' else n || ' changed' end);
    exception when others then
      insert into moves values (i, v_sql, 'refused');
    end;
  end loop;
end $$;
select tests.logout();
select tests.eq((select string_agg(sql, ' | ') from (select * from moves where result not in ('refused', 'nothing changed') limit 2) x),
  null, '60 random tries: no RSVP is ever moved onto or added to a private meet');
select tests.eq((select count(*)::int from public.rsvps where event_id in ('00000000-0000-0000-0000-0000000f0123', '00000000-0000-0000-0000-0000000f0124', '00000000-0000-0000-0000-0000000f0125')),
  0, 'the private meets'' going counts are untouched');
select tests.eq((select count(*)::int from public.rsvps where user_id = tests.id('joiner')), 2, 'the member''s own RSVPs are still where they were');

rollback;
