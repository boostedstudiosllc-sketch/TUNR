-- Brute force and spam limits. The anon key is public, so anything a
-- signed-out visitor or a member can call or insert can be scripted and run
-- in a loop. This closes the ones that had no ceiling:
--
-- 1. Convoy codes (115): join_convoy had no limit on wrong guesses, and a
--    convoy shows its members' live positions. Now 10 wrong codes an hour per
--    account, then even the right code waits ('too_many_tries').
-- 2. Secret codes came from Postgres random(), which isn't a secure random
--    source (its state can in principle be worked out from codes it gave
--    out). Private-meet passcodes, invite codes, host invite links, points
--    cards, ticket codes, verification codes and convoy codes now come from
--    random_code(), built on gen_random_uuid() (the operating system's
--    secure random source), with rejection sampling so no letter is likelier.
-- 3. analytics_events (003) took any insert from anyone: any user_id (so
--    events could be pinned on someone else), any name, any size, any number.
--    Now the user_id is always the caller's own, names are short snake_case,
--    details are a small object, and there's a ceiling per member (600 an
--    hour), per signed-out address (300) and for all signed-out visitors
--    together (10,000), raising 'bad_analytics_event' / 'rate_limit_analytics'
--    (the app's track() ignores both).
-- 4. Reports: meet reports (one per meet, but every meet) and community
--    reports (any made-up target id) had no ceiling, so one account could
--    bury the admins' queue. Now 10 meet reports an hour / 30 a day and 20
--    community reports an hour / 60 a day ('rate_limit_reports'). Admins
--    aren't limited.
-- 5. Storage (003, 019, 111, 143, 091): buckets had no size limit or file-type
--    list, so anything (an .html or .svg page, a 50 MB video) could be put in
--    a public bucket. Each bucket now takes photos only (receipts also PDF),
--    6 MB (receipts 10 MB, stories 4 MB as before), and a member can upload
--    at most 200 files a day into their own folder (a restrictive policy, so
--    it adds to every existing upload rule without replacing any).

-- ============ 2. SECURE RANDOM CODES ============

-- p_len characters from p_alphabet (default: no 0/O or 1/I/L lookalikes),
-- from gen_random_uuid()'s 122 random bits. Bytes that would favour the
-- first letters of the alphabet (the remainder after the largest multiple of
-- its length) are skipped, as are the uuid's version and variant bytes.
create or replace function public.random_code(p_len int, p_alphabet text default 'ABCDEFGHJKMNPQRSTUVWXYZ23456789')
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  v_n int := length(p_alphabet);
  v_cut int;
  v_out text := '';
  v_bytes bytea;
  v_b int;
begin
  if p_len is null or p_len < 1 or p_len > 64 or v_n < 2 or v_n > 256 then
    raise exception 'bad_code_request';
  end if;
  v_cut := 256 - (256 % v_n);
  while length(v_out) < p_len loop
    v_bytes := uuid_send(gen_random_uuid());
    for i in 0..15 loop
      continue when i in (6, 8);
      v_b := get_byte(v_bytes, i);
      continue when v_b >= v_cut;
      v_out := v_out || substr(p_alphabet, 1 + v_b % v_n, 1);
      exit when length(v_out) = p_len;
    end loop;
  end loop;
  return v_out;
end;
$$;

-- Column defaults call these as the person inserting, so they stay callable;
-- a secure code tells nobody anything about the next one.
create or replace function public.gen_event_passcode()
returns text
language sql
volatile
as $$ select public.random_code(6) $$;

create or replace function public.gen_invite_code()
returns text
language sql
volatile
as $$ select public.random_code(8) $$;

create or replace function public.gen_verification_code()
returns text
language sql
volatile
as $$ select 'TUNR-' || public.random_code(6) $$;

create or replace function public.new_ticket_code()
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  v text;
begin
  loop
    v := public.random_code(10);
    exit when not exists (select 1 from public.tickets where code = v);
  end loop;
  return v;
end;
$$;
revoke execute on function public.new_ticket_code() from public, anon, authenticated;

-- 029's host invite, with a secure token.
create or replace function public.create_host_invite(p_handle text, p_event_id uuid default null, p_request_id uuid default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_handle text := lower(regexp_replace(btrim(coalesce(p_handle, '')), '^@', ''));
  v_token text;
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = 'P0001';
  end if;
  if v_handle !~ '^[a-z0-9_.]{1,30}$' then
    raise exception 'bad_handle' using errcode = 'P0001';
  end if;
  -- Only a listing nobody owns can be handed over.
  if p_event_id is not null and not exists (
    select 1 from public.events where id = p_event_id and created_by is null
  ) then
    raise exception 'not_claimable' using errcode = 'P0001';
  end if;

  v_token := public.random_code(16, 'abcdefghjkmnpqrstuvwxyz23456789');

  insert into public.host_invites (token, instagram_handle, created_by, event_id, listing_request_id)
  values (v_token, v_handle, auth.uid(), p_event_id, p_request_id);
  return v_token;
end;
$$;

-- 047's points cards, with secure codes.
create or replace function public.create_point_cards(
  p_label text,
  p_points integer,
  p_value_cents integer,
  p_count integer,
  p_expires_at timestamptz default null
)
returns table (card_code text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch uuid := gen_random_uuid();
  v_code text;
  v_made int := 0;
begin
  if not public.is_admin() then
    raise exception 'admins_only';
  end if;
  if coalesce(p_count, 0) not between 1 and 500 then
    raise exception 'card_count_check';
  end if;

  while v_made < p_count loop
    v_code := public.random_code(12);
    begin
      insert into public.point_cards (code, batch_id, label, points, value_cents, expires_at, created_by)
      values (v_code, v_batch, btrim(p_label), p_points, coalesce(p_value_cents, 0), p_expires_at, auth.uid());
      v_made := v_made + 1;
    exception when unique_violation then
      -- Astronomically unlikely; just draw another.
      null;
    end;
  end loop;

  return query select c.code from public.point_cards c where c.batch_id = v_batch order by c.code;
end;
$$;

-- ============ 1. CONVOYS: SECURE CODES, LIMITED GUESSES ============

-- 115's start_convoy, with a secure code.
create or replace function public.start_convoy(p_name text default null, p_linkup uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  l public.linkups;
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_code text;
  v_id uuid;
  c public.convoys;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  if not public.email_confirmed(v_uid) then
    return jsonb_build_object('status', 'unconfirmed');
  end if;
  perform public.tidy_convoys();

  if p_linkup is not null then
    select * into l from public.linkups where id = p_linkup and cancelled_at is null and ends_at > now();
    if not found then
      return jsonb_build_object('status', 'linkup_over');
    end if;
    if l.user_id <> v_uid and not exists (select 1 from public.linkup_members m where m.linkup_id = l.id and m.user_id = v_uid and m.status = 'in') then
      return jsonb_build_object('status', 'not_in_linkup');
    end if;
    -- One convoy per linkup: if it's already rolling, hop in.
    select * into c from public.convoys where linkup_id = l.id and ended_at is null and ends_at > now() order by created_at limit 1;
    if found then
      insert into public.convoy_members (convoy_id, user_id) values (c.id, v_uid) on conflict do nothing;
      return jsonb_build_object('status', 'ok', 'id', c.id, 'code', c.code, 'joined', true);
    end if;
    v_name := coalesce(v_name, left(l.place, 40));
  end if;

  if (select count(*) from public.convoys where leader_id = v_uid and created_at > now() - interval '1 day') >= 10 then
    return jsonb_build_object('status', 'rate_limit');
  end if;
  if v_name is null then
    select left(coalesce(nullif(username, ''), 'TUNR') || '''s convoy', 40) into v_name from public.profiles where id = v_uid;
  end if;

  loop
    v_code := public.random_code(6);
    exit when not exists (select 1 from public.convoys where code = v_code);
  end loop;
  insert into public.convoys (code, name, leader_id, linkup_id) values (v_code, left(v_name, 40), v_uid, p_linkup) returning id into v_id;
  insert into public.convoy_members (convoy_id, user_id) values (v_id, v_uid);
  return jsonb_build_object('status', 'ok', 'id', v_id, 'code', v_code);
end;
$$;

-- 115's join_convoy, with a ceiling on wrong codes (counted in 163's
-- recovery_sends, which keeps a day of history). Checked before the lookup,
-- so a locked account learns nothing from the right code either.
create or replace function public.join_convoy(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  c public.convoys;
  l public.linkups;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  if not public.email_confirmed(v_uid) then
    return jsonb_build_object('status', 'unconfirmed');
  end if;
  if not public.recovery_room('convoy-miss:' || v_uid::text, 10, 60) then
    return jsonb_build_object('status', 'too_many_tries');
  end if;
  select * into c from public.convoys where code = upper(btrim(coalesce(p_code, ''))) and ended_at is null and ends_at > now();
  if not found then
    perform public.recovery_take('convoy-miss:' || v_uid::text, 1000000, 60);
    return jsonb_build_object('status', 'not_found');
  end if;
  if exists (select 1 from public.convoy_members where convoy_id = c.id and user_id = v_uid) then
    return jsonb_build_object('status', 'ok', 'id', c.id, 'code', c.code);
  end if;
  if public.blocked_either_way(v_uid, c.leader_id) then
    return jsonb_build_object('status', 'blocked');
  end if;
  -- A private linkup's convoy is for the people in it.
  if c.linkup_id is not null then
    select * into l from public.linkups where id = c.linkup_id;
    if found and l.visibility = 'private' and l.user_id <> v_uid
       and not exists (select 1 from public.linkup_members m where m.linkup_id = l.id and m.user_id = v_uid and m.status = 'in') then
      return jsonb_build_object('status', 'not_in_linkup');
    end if;
  end if;
  if (select count(*) from public.convoy_members where convoy_id = c.id) >= 30 then
    return jsonb_build_object('status', 'full');
  end if;
  insert into public.convoy_members (convoy_id, user_id) values (c.id, v_uid);
  return jsonb_build_object('status', 'ok', 'id', c.id, 'code', c.code);
end;
$$;

-- ============ 3. ANALYTICS ============

alter table public.analytics_events add column if not exists visitor text;
create index if not exists analytics_events_user_recent_idx on public.analytics_events (user_id, created_at desc) where user_id is not null;
create index if not exists analytics_events_visitor_recent_idx on public.analytics_events (visitor, created_at desc) where visitor is not null;

create or replace function public.analytics_events_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  -- Always the caller's own (nobody else's, and never made up).
  new.user_id := v_uid;
  new.visitor := case when v_uid is null then md5(coalesce(public.request_ip(), 'unknown') || ':tunr-analytics') end;
  new.created_at := now();
  if new.name is null or new.name !~ '^[a-z0-9_]{1,60}$'
     or new.props is null or jsonb_typeof(new.props) <> 'object' or octet_length(new.props::text) > 4000 then
    raise exception 'bad_analytics_event' using errcode = 'P0001';
  end if;
  -- One at a time per sender, so parallel inserts can't all slip under.
  perform pg_advisory_xact_lock(hashtext('analytics:' || coalesce(v_uid::text, new.visitor)));
  if v_uid is not null then
    if (select count(*) from public.analytics_events
         where user_id = v_uid and created_at > now() - interval '1 hour') >= 600 then
      raise exception 'rate_limit_analytics' using errcode = 'P0001';
    end if;
  elsif (select count(*) from public.analytics_events
          where visitor = new.visitor and created_at > now() - interval '1 hour') >= 300
     or (select count(*) from public.analytics_events
          where visitor is not null and created_at > now() - interval '1 hour') >= 10000 then
    raise exception 'rate_limit_analytics' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists analytics_events_guard on public.analytics_events;
create trigger analytics_events_guard
  before insert on public.analytics_events
  for each row execute function public.analytics_events_guard();

-- ============ 4. REPORTS ============

create index if not exists reports_reporter_recent_idx on public.reports (reporter_id, created_at desc);
create index if not exists community_reports_user_recent_idx on public.community_reports (user_id, created_at desc);

create or replace function public.reports_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_hour int := case when tg_table_name = 'reports' then 10 else 20 end;
  v_day int := case when tg_table_name = 'reports' then 30 else 60 end;
  v_recent int;
  v_today int;
begin
  if v_uid is null or public.is_admin() then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('reports:' || v_uid::text));
  if tg_table_name = 'reports' then
    select count(*) filter (where created_at > now() - interval '1 hour'), count(*)
      into v_recent, v_today
      from public.reports where reporter_id = v_uid and created_at > now() - interval '1 day';
  else
    select count(*) filter (where created_at > now() - interval '1 hour'), count(*)
      into v_recent, v_today
      from public.community_reports where user_id = v_uid and created_at > now() - interval '1 day';
  end if;
  if v_recent >= v_hour or v_today >= v_day then
    raise exception 'rate_limit_reports' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists reports_rate_limit on public.reports;
create trigger reports_rate_limit
  before insert on public.reports
  for each row execute function public.reports_rate_limit();
drop trigger if exists community_reports_rate_limit on public.community_reports;
create trigger community_reports_rate_limit
  before insert on public.community_reports
  for each row execute function public.reports_rate_limit();

-- ============ 5. STORAGE ============

update storage.buckets
   set file_size_limit = 6291456,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/avif']
 where id in ('avatars', 'event-photos', 'meet-photos', 'vehicle-photos', 'shop-logos');
update storage.buckets
   set file_size_limit = 10485760,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']
 where id = 'receipts';
update storage.buckets
   set file_size_limit = coalesce(file_size_limit, 4194304),
       allowed_mime_types = coalesce(allowed_mime_types, array['image/jpeg', 'image/webp'])
 where id = 'stories';
-- A bucket added later without its own limits gets the photo defaults.
update storage.buckets
   set file_size_limit = coalesce(file_size_limit, 6291456),
       allowed_mime_types = coalesce(allowed_mime_types, array['image/jpeg', 'image/png', 'image/webp'])
 where file_size_limit is null or allowed_mime_types is null;

-- Room for one more upload into this folder today: 200 files a day in a
-- member's own folder (every bucket keys uploads by the uploader's id, or for
-- shop logos by the shop's id). Admins aren't limited.
create or replace function public.storage_upload_room(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_folder text := split_part(coalesce(p_name, ''), '/', 1);
begin
  if auth.uid() is null then
    return false;
  end if;
  if public.is_admin() then
    return true;
  end if;
  if v_folder = '' then
    return false;
  end if;
  return (select count(*) from storage.objects o
           where left(o.name, length(v_folder) + 1) = v_folder || '/'
             and o.created_at > now() - interval '1 day') < 200;
end;
$$;
revoke execute on function public.storage_upload_room(text) from public, anon;
grant execute on function public.storage_upload_room(text) to authenticated;

drop policy if exists "uploads have a daily cap" on storage.objects;
create policy "uploads have a daily cap"
  on storage.objects as restrictive for insert to authenticated
  with check (public.storage_upload_room(name));
