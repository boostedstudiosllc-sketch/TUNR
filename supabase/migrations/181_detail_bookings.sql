-- Boosted Detailing appointments: members pick a day and a start time on a
-- calendar instead of typing "when works for you".
--
-- * Which weekdays are open is a setting (detail_booking_settings), not code:
--   Thursday, Friday and Saturday to start. The calendar still shows every
--   other day, greyed out as unavailable, so more days can be opened later
--   by an admin (Settings → Admin → Detailing bookings).
-- * One detailer: a booking holds the time its detail takes (the tier plus
--   30 minutes per add-on), and nothing else can overlap it.
-- * Times are Atlanta time. Start on the hour, from 9 AM, finished by 6 PM.
-- * Book at least 12 hours ahead and at most 60 days out; two upcoming
--   bookings per member.
-- * Each booking also lands in the admins' Inbox (feedback, topic
--   'detailing') so they can reply there, like the old request form.
-- * Members only ever see busy times, never who booked them.

create table if not exists public.detail_booking_settings (
  id smallint primary key default 1 check (id = 1),
  open_days smallint[] not null default '{4,5,6}',   -- 0 = Sunday … 6 = Saturday
  day_start time not null default '09:00',
  day_end time not null default '18:00',
  lead_hours int not null default 12,
  max_days_ahead int not null default 60,
  updated_at timestamptz not null default now(),
  constraint detail_open_days_valid check (open_days <@ '{0,1,2,3,4,5,6}'::smallint[]),
  constraint detail_hours_valid check (day_start < day_end)
);
insert into public.detail_booking_settings (id) values (1) on conflict (id) do nothing;

alter table public.detail_booking_settings enable row level security;
drop policy if exists "detail settings readable" on public.detail_booking_settings;
create policy "detail settings readable" on public.detail_booking_settings
  for select to anon, authenticated using (true);
revoke insert, update, delete on public.detail_booking_settings from anon, authenticated;

create table if not exists public.detail_bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  service text not null,
  addons text[] not null default '{}',
  car text not null,
  area text,
  phone text,
  reply_email text,
  notes text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'booked' check (status in ('booked', 'cancelled')),
  cancelled_at timestamptz,
  feedback_id uuid,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists detail_bookings_starts on public.detail_bookings (starts_at) where status = 'booked';
create index if not exists detail_bookings_user on public.detail_bookings (user_id, starts_at);

alter table public.detail_bookings enable row level security;
drop policy if exists "own or admin reads detail bookings" on public.detail_bookings;
create policy "own or admin reads detail bookings" on public.detail_bookings
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
-- Writes only through the functions below.
revoke insert, update, delete on public.detail_bookings from anon, authenticated;

-- How long a detail takes, in minutes. Mirrors src/lib/detailBooking.js.
create or replace function public.detail_minutes(p_service text, p_addons text[])
returns int
language sql
immutable
set search_path = public
as $$
  select case p_service
           when 'Express Detail' then 90
           when 'Deep Clean' then 180
           when 'Showroom Detail' then 360
           when 'Not sure yet' then 180
         end
       + 30 * coalesce(cardinality(p_addons), 0);
$$;

-- Busy times between two moments: start and end only, never who.
create or replace function public.detail_busy(p_from timestamptz, p_to timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select b.starts_at, b.ends_at
    from public.detail_bookings b
   where b.status = 'booked'
     and b.ends_at > p_from
     and b.starts_at < least(p_to, p_from + interval '100 days')
   order by b.starts_at;
$$;
revoke execute on function public.detail_busy(timestamptz, timestamptz) from public;
grant execute on function public.detail_busy(timestamptz, timestamptz) to anon, authenticated;

create or replace function public.book_detail(
  p_service text,
  p_addons text[],
  p_car text,
  p_start timestamptz,
  p_area text,
  p_phone text,
  p_reply_email text,
  p_notes text,
  p_device text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  s public.detail_booking_settings;
  v_car text := left(nullif(btrim(coalesce(p_car, '')), ''), 80);
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_email text := lower(nullif(btrim(coalesce(p_reply_email, '')), ''));
  v_addons text[] := coalesce(p_addons, '{}');
  v_local timestamp;
  v_end timestamptz;
  v_id uuid;
  v_fid uuid;
  v_name text;
  v_when text;
  rec record;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;
  if p_service is null or p_service not in ('Express Detail', 'Deep Clean', 'Showroom Detail', 'Not sure yet') then
    raise exception 'detail_bad_service';
  end if;
  if not v_addons <@ array['Pet hair removal', 'Engine bay', 'Odor / ozone treatment', 'Headlight restoration']
     or cardinality(v_addons) <> (select count(distinct a) from unnest(v_addons) a) then
    raise exception 'detail_bad_service';
  end if;
  if v_car is null then
    raise exception 'detail_need_car';
  end if;
  if v_phone is not null and v_phone !~ '^[0-9+() .-]{7,20}$' then
    raise exception 'detail_bad_phone';
  end if;
  if v_email is not null and (char_length(v_email) > 254 or v_email !~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$') then
    raise exception 'detail_bad_email';
  end if;

  select * into s from public.detail_booking_settings where id = 1;
  v_local := p_start at time zone 'America/New_York';
  v_end := p_start + make_interval(mins => public.detail_minutes(p_service, v_addons));

  if p_start is null or not (extract(dow from v_local)::smallint = any (s.open_days)) then
    raise exception 'detail_day_closed';
  end if;
  if date_trunc('hour', v_local) <> v_local then
    raise exception 'detail_bad_time';
  end if;
  if v_local::time < s.day_start
     or (v_end at time zone 'America/New_York') > (v_local::date + s.day_end) then
    raise exception 'detail_outside_hours';
  end if;
  if p_start < now() + make_interval(hours => s.lead_hours) then
    raise exception 'detail_too_soon';
  end if;
  if p_start > now() + make_interval(days => s.max_days_ahead) then
    raise exception 'detail_too_far';
  end if;

  -- One booking at a time decides who gets a slot.
  perform pg_advisory_xact_lock(hashtext('tunr.detail_bookings'));

  if (select count(*) from public.detail_bookings
       where user_id = v_uid and status = 'booked' and starts_at > now()) >= 2 then
    raise exception 'detail_too_many';
  end if;
  if (select count(*) from public.detail_bookings
       where user_id = v_uid and created_at > now() - interval '24 hours') >= 6 then
    raise exception 'rate_limit_detail';
  end if;
  if exists (select 1 from public.detail_bookings b
              where b.status = 'booked' and b.starts_at < v_end and b.ends_at > p_start) then
    raise exception 'detail_slot_taken';
  end if;

  v_when := to_char(v_local, 'FMDay, FMMonth FMDD "at" FMHH12:MI AM');

  insert into public.feedback (user_id, kind, topic, message, reply_email, phone, device)
  values (v_uid, 'contact', 'detailing',
          'Booked: ' || v_when
          || E'\nService: ' || p_service
          || case when cardinality(v_addons) > 0 then E'\nAdd-ons: ' || array_to_string(v_addons, ', ') else '' end
          || E'\nCar: ' || v_car
          || coalesce(E'\nArea: ' || left(nullif(btrim(p_area), ''), 80), '')
          || coalesce(E'\nPhone: ' || v_phone, '')
          || coalesce(E'\n\n' || left(nullif(btrim(p_notes), ''), 1000), ''),
          v_email, v_phone, left(nullif(btrim(p_device), ''), 120))
  returning id into v_fid;

  insert into public.detail_bookings (user_id, service, addons, car, area, phone, reply_email, notes,
                                      starts_at, ends_at, feedback_id)
  values (v_uid, p_service, v_addons, v_car, left(nullif(btrim(p_area), ''), 80), v_phone, v_email,
          left(nullif(btrim(p_notes), ''), 1000), p_start, v_end, v_fid)
  returning id into v_id;

  select coalesce(nullif(username, ''), 'someone') into v_name from public.profiles where id = v_uid;
  for rec in select id from public.profiles where is_admin loop
    perform public.notify(rec.id, 'feedback', '🧽 New detail booked',
      '@' || coalesce(v_name, 'someone') || ': ' || p_service || ', ' || v_car || ', ' || v_when || '.',
      null, 'detailing:' || v_fid);
  end loop;

  return v_id;
end;
$$;
revoke execute on function public.book_detail(text, text[], text, timestamptz, text, text, text, text, text) from public, anon;
grant execute on function public.book_detail(text, text[], text, timestamptz, text, text, text, text, text) to authenticated;

-- The member cancels their own (before it starts), or an admin cancels any.
create or replace function public.cancel_detail_booking(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  b public.detail_bookings;
  v_admin boolean := public.is_admin();
  v_when text;
  rec record;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select * into b from public.detail_bookings where id = p_id for update;
  if not found or (b.user_id <> auth.uid() and not v_admin) then
    raise exception 'detail_booking_not_found';
  end if;
  if b.status <> 'booked' then
    return;
  end if;
  if b.starts_at <= now() and not v_admin then
    raise exception 'detail_already_started';
  end if;

  update public.detail_bookings set status = 'cancelled', cancelled_at = now() where id = p_id;

  v_when := to_char(b.starts_at at time zone 'America/New_York', 'FMDay, FMMonth FMDD "at" FMHH12:MI AM');
  if b.user_id = auth.uid() then
    for rec in select id from public.profiles where is_admin loop
      perform public.notify(rec.id, 'feedback', '🧽 Detail cancelled',
        b.service || ', ' || b.car || ', ' || v_when || ' was cancelled by the member.',
        null, 'detailing_cancel:' || b.id);
    end loop;
  else
    perform public.notify(b.user_id, 'feedback', '🧽 Your detail was cancelled',
      'Boosted Detailing cancelled your ' || b.service || ' on ' || v_when || '. Pick another time in Perks.',
      null, 'detailing_cancel:' || b.id);
  end if;
end;
$$;
revoke execute on function public.cancel_detail_booking(uuid) from public, anon;
grant execute on function public.cancel_detail_booking(uuid) to authenticated;

-- Admins open or close weekdays (0 = Sunday … 6 = Saturday).
create or replace function public.set_detail_open_days(p_days smallint[])
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admins_only';
  end if;
  if p_days is null or not p_days <@ '{0,1,2,3,4,5,6}'::smallint[] then
    raise exception 'detail_bad_days';
  end if;
  update public.detail_booking_settings
     set open_days = (select coalesce(array_agg(distinct d order by d), '{}') from unnest(p_days) d),
         updated_at = now()
   where id = 1;
end;
$$;
revoke execute on function public.set_detail_open_days(smallint[]) from public, anon;
grant execute on function public.set_detail_open_days(smallint[]) to authenticated;
