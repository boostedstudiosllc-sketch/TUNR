-- Car spotter: take a photo of a car and TUNR says what it is (Google
-- Gemini, api/_routes/identify-car.js), asking for another angle when it
-- isn't sure. Photos are sent straight to the check and never stored (they
-- often show other people's plates); TUNR keeps only that a check happened,
-- for the limit.
--
--   start_car_id(p_images)   the API, as the signed-in member, before it
--                            calls Gemini: confirmed accounts, 12 an hour and
--                            40 a day (admins aren't limited)

create table if not exists public.car_id_reads (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  images smallint not null check (images between 1 and 3),
  created_at timestamptz not null default now()
);
create index if not exists car_id_reads_user on public.car_id_reads (user_id, created_at desc);
alter table public.car_id_reads enable row level security;
revoke all on public.car_id_reads from public, anon, authenticated;

create or replace function public.start_car_id(p_images integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  if not public.email_confirmed(v_uid) then
    return jsonb_build_object('status', 'unconfirmed');
  end if;
  if p_images is null or p_images not between 1 and 3 then
    return jsonb_build_object('status', 'bad_request');
  end if;
  perform pg_advisory_xact_lock(hashtext('tunr_car_id:' || v_uid::text));
  if not public.is_admin() and (
       (select count(*) from public.car_id_reads where user_id = v_uid and created_at > now() - interval '1 hour') >= 12
    or (select count(*) from public.car_id_reads where user_id = v_uid and created_at > now() - interval '1 day') >= 40) then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  insert into public.car_id_reads (user_id, images) values (v_uid, p_images);
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function public.start_car_id(integer) from public, anon;
grant execute on function public.start_car_id(integer) to authenticated;
