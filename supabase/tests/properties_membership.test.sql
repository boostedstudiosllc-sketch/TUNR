-- 123: TUNR+ from Stripe's subscription events, whatever order and mix they
-- come in. 400 random events (two subscriptions, every status, late and
-- out-of-order deliveries, a free membership from TUNR now and then); after
-- each one the fixed rules must hold:
--   * a failed renewal (past_due) never gives more than a week past what was paid
--   * a late "incomplete" changes nothing
--   * an older event (Stripe retrying) changes nothing
--   * a subscription ending never ends a free membership from TUNR (while the
--     row is still the free one: an "active" update in between turns it back
--     into a card membership, open finding 3 in docs/BUG_INVENTORY.md)
--   * an old subscription ending never ends a newer one
--   * the profile's member flag always matches the latest status
-- docs/BUG_INVENTORY.md lists the bugs these guard.
begin;

select setseed(0.123);
select tests.user('subber');
select tests.logout();

create temp table broke (n int, what text);
create temp table answers (status text);
do $$
declare
  v_uid uuid := tests.id('subber');
  b public.memberships; a public.memberships;
  r jsonb; v_status text; v_sub text; v_until timestamptz; v_at timestamptz := now() - interval '1 day';
  v_event_at timestamptz; was_member boolean; is_member boolean;
begin
  for i in 1..400 loop
    -- Now and then TUNR gives a free membership.
    if random() < 0.05 then
      insert into public.memberships (user_id, via, status, active_until) values (v_uid, 'admin', 'active', now() + interval '1 year')
      on conflict (user_id) do update set via = 'admin', status = 'active', active_until = now() + interval '1 year';
      update public.profiles set is_member = true where id = v_uid;
    end if;
    v_status := (array['active', 'trialing', 'past_due', 'incomplete', 'canceled', 'unpaid', 'incomplete_expired'])[1 + floor(random() * 7)::int];
    v_sub := (array['sub_old', 'sub_new'])[1 + floor(random() * 2)::int];
    v_until := case when random() < 0.2 then null else now() + (floor(random() * 70) - 5) * interval '1 day' end;
    v_at := v_at + floor(random() * 60) * interval '1 second';
    -- One in eight arrives late (an older event Stripe retried).
    v_event_at := case when random() < 0.125 then v_at - interval '1 hour' else v_at end;

    select * into b from public.memberships where user_id = v_uid;
    select p.is_member into was_member from public.profiles p where id = v_uid;
    r := public.sync_membership(v_uid, v_status, 'month', v_until, null, 'cus_x', v_sub, v_event_at);
    insert into answers values (r->>'status');
    select * into a from public.memberships where user_id = v_uid;
    select p.is_member into is_member from public.profiles p where id = v_uid;

    if b.synced_at is not null and v_event_at < b.synced_at and (a is distinct from b or is_member is distinct from was_member) then
      insert into broke values (i, 'an older event changed the membership');
    end if;
    if v_status = 'incomplete' and (a is distinct from b or is_member is distinct from was_member) then
      insert into broke values (i, 'a late incomplete changed the membership');
    end if;
    if r->>'status' = 'ok' and v_status = 'past_due'
       and a.active_until > coalesce(b.active_until, now()) + interval '7 days' then
      insert into broke values (i, format('past_due gave until %s (paid until %s)', a.active_until, b.active_until));
    end if;
    if b.via = 'admin' and v_status not in ('active', 'trialing', 'past_due') and (b.synced_at is null or v_event_at >= b.synced_at)
       and (a.active_until is distinct from b.active_until or is_member is not true) then
      insert into broke values (i, format('%s on %s ended a free membership', v_status, v_sub));
    end if;
    if v_status not in ('active', 'trialing', 'past_due', 'incomplete') and b.via is distinct from 'admin'
       and b.stripe_subscription is not null and b.stripe_subscription <> v_sub
       and (a.active_until is distinct from b.active_until or is_member is distinct from was_member) then
      insert into broke values (i, format('%s on %s ended %s', v_status, v_sub, b.stripe_subscription));
    end if;
    if r->>'status' = 'ok' and is_member is distinct from (v_status in ('active', 'trialing', 'past_due')) then
      insert into broke values (i, format('member flag %s after %s', is_member, v_status));
    end if;
  end loop;
end $$;

select tests.eq((select string_agg(n || ': ' || what, '; ') from (select * from broke order by n limit 3) x), null,
  '400 random subscription events: no free month, no late or stale event changes anything, no free membership or newer subscription ended by an old one');

select tests.eq((select string_agg(distinct status, ',' order by status) from answers), 'comp_kept,ignored,ok,other_subscription,stale',
  'every kind of answer came up (paid, ignored, stale, free kept, other subscription)');

rollback;
