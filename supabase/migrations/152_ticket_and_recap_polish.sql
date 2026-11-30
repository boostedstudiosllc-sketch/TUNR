-- Polish from the phone check of 145–150:
--   * my_tickets() also returns the meet's timezone, so times show as the
--     meet's own (a Pacific show isn't shown in Eastern time)
--   * scan_ticket(code, event): at a meet's gate, a ticket for another meet
--     the same host runs is turned away ("wrong meet"), and every answer
--     names the meet
--   * meet_recap_day(event): just whether a meet has a recap (for the button)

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
    'timezone', coalesce(e.timezone, 'America/New_York'),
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

drop function if exists public.scan_ticket(text);
create or replace function public.scan_ticket(p_code text, p_event uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.tickets;
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_title text;
  v_type text;
  v_holder text;
begin
  if auth.uid() is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  select * into t from public.tickets where code = v_code;
  if not found or not public.is_event_host(t.event_id) then
    return jsonb_build_object('status', 'not_found'); -- not a ticket for a meet you host
  end if;
  select title into v_title from public.events where id = t.event_id;
  select name into v_type from public.ticket_types where id = t.ticket_type_id;
  select username into v_holder from public.profiles where id = t.holder_id;
  if p_event is not null and t.event_id <> p_event then
    return jsonb_build_object('status', 'wrong_meet', 'event_title', v_title, 'type', v_type, 'holder', v_holder);
  end if;
  select * into t from public.tickets where id = t.id for update;
  if t.void then
    return jsonb_build_object('status', 'void', 'event_title', v_title, 'type', v_type);
  end if;
  if t.checked_in_at is not null then
    return jsonb_build_object('status', 'used', 'at', t.checked_in_at, 'event_title', v_title, 'holder', v_holder, 'type', v_type);
  end if;
  update public.tickets set checked_in_at = now(), checked_in_by = auth.uid() where id = t.id;
  return jsonb_build_object('status', 'ok', 'event_id', t.event_id, 'event_title', v_title, 'holder', v_holder, 'type', v_type,
    'checked_in', (select count(*) from public.tickets where event_id = t.event_id and checked_in_at is not null and not void),
    'total', (select count(*) from public.tickets where event_id = t.event_id and not void));
end;
$$;
revoke execute on function public.scan_ticket(text, uuid) from public, anon;
grant execute on function public.scan_ticket(text, uuid) to authenticated;

-- The day of a meet's latest recap (3+ check-ins, past, last 30 days), or null.
create or replace function public.meet_recap_day(p_event uuid)
returns date
language sql
stable
security definer
set search_path = public
as $$
  select c.occurrence from public.meet_checkins c join public.events e on e.id = c.event_id
   where c.event_id = p_event and c.voided_at is null and not coalesce(e.hidden, false)
     and public.can_access_event(p_event)
     and c.occurrence < public.atl_today() and c.occurrence > public.atl_today() - 30
   group by c.occurrence having count(*) >= 3
   order by c.occurrence desc limit 1;
$$;
revoke execute on function public.meet_recap_day(uuid) from public, anon;
grant execute on function public.meet_recap_day(uuid) to authenticated;
