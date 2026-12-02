-- Found meets an admin adds (125) belong to nobody, like Instagram imports,
-- so their real hosts can claim them (153/154). They used to be owned by the
-- admin who added them, which hid the claim button. Admins still manage
-- every meet (is_event_host counts admins).

create or replace function public.admin_add_found_meet(p_id uuid, p_lat double precision, p_lng double precision, p_vibe text default 'JDM')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  f public.found_meets;
  v_start timestamptz;
  v_end timestamptz;
  v_event uuid;
begin
  if not public.is_admin() then
    raise exception 'admins_only';
  end if;
  select * into f from public.found_meets where id = p_id for update;
  if not found or f.status not in ('new', 'duplicate') then
    return jsonb_build_object('status', 'not_found');
  end if;
  v_start := f.starts_local::timestamp at time zone f.timezone;
  v_end := case when f.ends_local is not null then f.ends_local::timestamp at time zone f.timezone end;
  if v_end is not null and v_end <= v_start then
    v_end := v_end + interval '1 day';
  end if;
  insert into public.events (title, host, location, city, start_at, end_at, vibe, tags, description, source, source_url, lat, lng, timezone, visibility, access_mode, created_by)
  values (f.title, coalesce(f.instagram, f.host, f.source_name, 'TUNR'), f.location, coalesce(f.city, 'Atlanta, GA'), v_start, v_end,
          case when p_vibe in ('JDM', 'Euro', 'Exotic', 'Domestic', 'Truck') then p_vibe else 'JDM' end,
          array['Found online'],
          concat_ws(E'\n\n', f.details, 'Found on ' || coalesce(f.source_name, 'the web') || ': ' || f.source_url
                    || case when f.instagram is not null then E'\nHost: @' || f.instagram else '' end),
          'web', f.source_url, p_lat, p_lng, f.timezone, 'public', 'both', null)
  returning id into v_event;
  update public.found_meets set status = 'added', event_id = v_event where id = p_id;
  return jsonb_build_object('status', 'ok', 'event_id', v_event);
end;
$$;
revoke execute on function public.admin_add_found_meet(uuid, double precision, double precision, text) from public, anon;
grant execute on function public.admin_add_found_meet(uuid, double precision, double precision, text) to authenticated;

-- Meets already added from the queue: hand them back to nobody, unless the
-- admin who added them has since sold tickets, run lot alerts or made other
-- owner-only changes we can't tell apart (tickets are the one that matters).
update public.events e
   set created_by = null
  from public.found_meets f
 where f.event_id = e.id
   and e.created_by is not null
   and exists (select 1 from public.profiles p where p.id = e.created_by and p.is_admin)
   and not exists (select 1 from public.ticket_orders o where o.event_id = e.id);
