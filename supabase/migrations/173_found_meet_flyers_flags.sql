-- Found meets (125) get the flyer picture and a review flag.
--
-- flyer_url: the meet's flyer image (a copy TUNR keeps, since Instagram's
--   image links expire), shown on the admin's review card and carried onto
--   the meet when it's added.
-- unverified + flag: a meet the sweep couldn't confirm (one source only, a
--   time or address conflict, a projected date). It waits in the queue with
--   the reason shown, never as a confirmed find; an admin checks it first.
--
-- Nothing here publishes anything: meets still only reach the app when an
-- admin adds them.

alter table public.found_meets add column if not exists flyer_url text;
alter table public.found_meets add column if not exists unverified boolean not null default false;
alter table public.found_meets add column if not exists flag text;
alter table public.found_meets drop constraint if exists found_meets_flyer_url_check;
alter table public.found_meets add constraint found_meets_flyer_url_check
  check (flyer_url is null or (flyer_url ~ '^https://' and char_length(flyer_url) <= 500));
alter table public.found_meets drop constraint if exists found_meets_flag_check;
alter table public.found_meets add constraint found_meets_flag_check check (char_length(flag) <= 300);

create or replace function public.import_found_meets(p_items jsonb, p_batch text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  it jsonb;
  v_new int := 0;
  v_dup int := 0;
  v_bad int := 0;
  v_seen int := 0;
  v_id uuid;
  v_dupe uuid;
  v_start text;
  v_flag text;
begin
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'not_a_list';
  end if;
  for it in select * from jsonb_array_elements(p_items) limit 300 loop
    begin
      v_start := it ->> 'starts_local';
      -- Only upcoming meets, within ~2 months.
      if v_start is null or v_start !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$'
         or v_start::timestamp < (now() at time zone 'America/New_York') - interval '2 hours'
         or v_start::timestamp > (now() at time zone 'America/New_York') + interval '70 days' then
        v_bad := v_bad + 1;
        continue;
      end if;
      v_flag := left(nullif(btrim(it ->> 'flag'), ''), 300);
      v_dupe := public.found_meet_duplicate(it ->> 'title', left(v_start, 10)::date, it ->> 'source_url');
      insert into public.found_meets (title, kind, starts_local, ends_local, location, city, host, instagram, details, source_url, source_name,
                                      flyer_url, unverified, flag, status, event_id, batch)
      values (left(trim(it ->> 'title'), 120), coalesce(nullif(it ->> 'kind', ''), 'meet'), v_start, nullif(it ->> 'ends_local', ''),
              left(trim(it ->> 'location'), 200), left(nullif(trim(it ->> 'city'), ''), 80), left(nullif(trim(it ->> 'host'), ''), 80),
              nullif(trim(leading '@' from coalesce(it ->> 'instagram', '')), ''), left(nullif(trim(it ->> 'details'), ''), 600),
              it ->> 'source_url', left(nullif(trim(it ->> 'source_name'), ''), 80),
              nullif(it ->> 'flyer_url', ''),
              -- A flag always means unverified, whatever the item says.
              coalesce((it ->> 'unverified')::boolean, false) or v_flag is not null, v_flag,
              case when v_dupe is null then 'new' else 'duplicate' end, v_dupe, p_batch)
      on conflict do nothing
      returning id into v_id;
      if v_id is null then
        v_seen := v_seen + 1;
      elsif v_dupe is null then
        v_new := v_new + 1;
      else
        v_dup := v_dup + 1;
      end if;
      v_id := null;
    exception when others then
      v_bad := v_bad + 1; -- a row that breaks a rule (bad link, too long, …)
    end;
  end loop;
  if v_new > 0 then
    perform public.notify_admins('found_meets', '🔎 ' || v_new || ' meet' || case when v_new = 1 then '' else 's' end || ' found online',
      'Look them over and add the good ones: Settings → Admin → Found meets.', 'found:' || coalesce(p_batch, now()::date::text));
  end if;
  return jsonb_build_object('new', v_new, 'already_on_tunr', v_dup, 'seen_before', v_seen, 'skipped', v_bad);
end;
$$;
revoke execute on function public.import_found_meets(jsonb, text) from public, anon, authenticated;

-- Corrections (156) can now also set the flyer, flag a meet, or clear a
-- flag once it's confirmed, and fix the start time (a sweep that finds the
-- real time; the row keeps its place in the queue).
--   fields: location, city, ends_local, starts_local, note, dismiss,
--           flyer_url, flag (text: marks it unverified with that reason),
--           confirmed (true: clears the flag)
create or replace function public.correct_found_meet(p_title text, p_starts text, p jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
  v_flag text := left(nullif(btrim(p ->> 'flag'), ''), 300);
  v_ok boolean := coalesce((p ->> 'confirmed')::boolean, false);
  v_new_start text := nullif(p ->> 'starts_local', '');
begin
  if v_new_start is not null and v_new_start !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$' then
    raise exception 'bad_start';
  end if;
  update public.found_meets f set
    location = coalesce(nullif(left(btrim(p ->> 'location'), 200), ''), f.location),
    city = coalesce(nullif(left(btrim(p ->> 'city'), 80), ''), f.city),
    starts_local = coalesce(v_new_start, f.starts_local),
    ends_local = case when p ? 'ends_local' then nullif(p ->> 'ends_local', '') else f.ends_local end,
    details = case when nullif(btrim(p ->> 'note'), '') is null then f.details
                   else left(concat_ws(E'\n\n', f.details, 'Update: ' || btrim(p ->> 'note')), 600) end,
    flyer_url = coalesce(nullif(p ->> 'flyer_url', ''), f.flyer_url),
    unverified = case when v_flag is not null then true when v_ok then false else f.unverified end,
    flag = case when v_flag is not null then v_flag when v_ok then null else f.flag end,
    status = case when coalesce((p ->> 'dismiss')::boolean, false) then 'dismissed' else f.status end
   where lower(f.title) = lower(p_title) and f.starts_local = p_starts and f.status in ('new', 'duplicate');
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.correct_found_meet(text, text, jsonb) from public, anon, authenticated;

-- Adding a meet carries its flyer onto it (the meet's picture and flyer).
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
  insert into public.events (title, host, location, city, start_at, end_at, vibe, tags, description, source, source_url, photo_url, flyer_url,
                             lat, lng, timezone, visibility, access_mode, created_by)
  values (f.title, coalesce(f.instagram, f.host, f.source_name, 'TUNR'), f.location, coalesce(f.city, 'Atlanta, GA'), v_start, v_end,
          case when p_vibe in ('JDM', 'Euro', 'Exotic', 'Domestic', 'Truck') then p_vibe else 'JDM' end,
          array['Found online'],
          concat_ws(E'\n\n', f.details, 'Found on ' || coalesce(f.source_name, 'the web') || ': ' || f.source_url
                    || case when f.instagram is not null then E'\nHost: @' || f.instagram else '' end),
          'web', f.source_url, f.flyer_url, f.flyer_url, p_lat, p_lng, f.timezone, 'public', 'both', null)
  returning id into v_event;
  update public.found_meets set status = 'added', event_id = v_event where id = p_id;
  return jsonb_build_object('status', 'ok', 'event_id', v_event);
end;
$$;
revoke execute on function public.admin_add_found_meet(uuid, double precision, double precision, text) from public, anon;
grant execute on function public.admin_add_found_meet(uuid, double precision, double precision, text) to authenticated;
