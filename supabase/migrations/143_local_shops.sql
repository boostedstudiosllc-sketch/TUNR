-- Local shops: detailers, tint and wrap shops, tuners and the like pay
-- monthly for a verified page in Perks, a deal for TUNR members, and a turn
-- in the Discover banner. A shop page says which car brands the shop works
-- on, so members see "shops for your car", nearest first.
--
-- How it goes: a shop owner (any confirmed TUNR account, one shop each)
-- fills in the page and sends it for review → an admin checks it's a real
-- business and approves it (with a map pin) → the owner pays monthly by card
-- (Stripe subscription, api/local-shop) → the page is live while it's paid
-- (or while an admin gives it free time). Nobody pays before they're
-- approved, so there's nothing to refund.
--
-- Everything goes through the functions below; members never touch the
-- tables, so billing details and the deal code stay out of reach.
--
--   local_shops_list(lat, lng, make, category)  everyone: live shops, nearest first
--   local_shop_page(id)                         everyone: a shop page (deal code signed in only)
--   local_shop_banner(make)                     everyone: today's shop for the Discover banner
--   record_local_shop_event(id, kind)           signed in: a view / deal opened / link tapped
--   my_local_shop() / save_local_shop(p) / delete_local_shop()   the owner
--   start_local_shop_listing()                  the owner, before Checkout (api/local-shop)
--   sync_local_shop_billing(...)                Stripe's webhook (service key only)
--   admin_local_shops() / admin_review_local_shop(...) / admin_comp_local_shop(...)
--   admin_set_local_shop_plan(price, open)

create table if not exists public.local_shop_plan (
  id integer primary key default 1 check (id = 1),
  price_cents integer not null default 3900 check (price_cents between 500 and 100000),
  open boolean not null default true, -- taking new shops
  updated_at timestamptz not null default now()
);
insert into public.local_shop_plan (id) values (1) on conflict do nothing;
alter table public.local_shop_plan enable row level security;
revoke all on public.local_shop_plan from public, anon, authenticated;

create table if not exists public.local_shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 60),
  category text not null check (category in ('detailing', 'tint', 'wraps', 'ppf', 'tuning', 'performance', 'wheels_tires', 'audio', 'body_paint', 'other')),
  about text check (char_length(about) <= 600),
  address text not null check (char_length(btrim(address)) between 5 and 200),
  city text not null check (char_length(btrim(city)) between 2 and 60),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  makes text[] not null default '{}', -- empty: every make
  logo_url text check (logo_url is null or char_length(logo_url) <= 500),
  website text check (website is null or (website ~ '^https://[^\s<>"]+$' and char_length(website) <= 300)),
  booking_url text check (booking_url is null or (booking_url ~ '^https://[^\s<>"]+$' and char_length(booking_url) <= 300)),
  instagram text check (instagram is null or instagram ~ '^[A-Za-z0-9._]{1,30}$'),
  phone text check (phone is null or phone ~ '^[0-9+() .-]{7,20}$'),
  deal_title text not null check (char_length(btrim(deal_title)) between 3 and 60),
  deal_details text check (char_length(deal_details) <= 300),
  deal_code text check (deal_code is null or deal_code ~ '^[A-Za-z0-9_-]{2,30}$'),
  banner_title text check (banner_title is null or char_length(btrim(banner_title)) between 2 and 60),
  banner_body text check (char_length(banner_body) <= 140),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'paused')),
  review_note text check (char_length(review_note) <= 300),
  verified_at timestamptz,
  recheck boolean not null default false, -- name, address or kind changed after approval
  comp_until timestamptz, -- free time from an admin
  billing_status text,
  paid_until timestamptz,
  cancel_at timestamptz,
  stripe_customer text,
  stripe_subscription text,
  synced_at timestamptz, -- Stripe event time, so an older event can't undo a newer one
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint local_shops_pin check ((lat is null) = (lng is null))
);
create index if not exists local_shops_status on public.local_shops (status);
alter table public.local_shops enable row level security;
revoke all on public.local_shops from public, anon, authenticated;

-- One row per member, shop, day and kind: what owners see as views, deal
-- opens and link taps (unique members, so refreshing doesn't pad it).
create table if not exists public.local_shop_events (
  shop_id uuid not null references public.local_shops (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('view', 'deal', 'link')),
  primary key (shop_id, day, kind, user_id)
);
alter table public.local_shop_events enable row level security;
revoke all on public.local_shop_events from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['local_shop_plan', 'local_shops'] loop
    execute format('drop trigger if exists log_admin_change on public.%I', t);
    execute format('create trigger log_admin_change after insert or update or delete on public.%I for each row execute function public.log_admin_change()', t);
  end loop;
end $$;

-- Is this shop's page showing? Approved, pinned, and paid up (or comped).
create or replace function public.local_shop_live(s public.local_shops)
returns boolean
language sql
stable
set search_path = public
as $$
  select s.status = 'approved' and s.lat is not null
     and (coalesce(s.paid_until, '-infinity') > now() or coalesce(s.comp_until, '-infinity') > now());
$$;
revoke execute on function public.local_shop_live(public.local_shops) from public, anon, authenticated;

-- What a list or banner shows of a shop (never who owns it).
create or replace function public.local_shop_card(s public.local_shops, p_miles numeric default null)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object('id', s.id, 'name', s.name, 'category', s.category, 'city', s.city, 'logo_url', s.logo_url,
    'makes', to_jsonb(s.makes), 'deal_title', s.deal_title, 'verified', s.verified_at is not null, 'miles', p_miles);
$$;
revoke execute on function public.local_shop_card(public.local_shops, numeric) from public, anon, authenticated;

create or replace function public.local_shops_list(
  p_lat double precision default null, p_lng double precision default null,
  p_make text default null, p_category text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_here boolean := p_lat between -90 and 90 and p_lng between -180 and 180;
begin
  return coalesce((
    select jsonb_agg(public.local_shop_card(x.s, x.miles) order by x.miles nulls last, (x.s).name)
      from (
        select s, case when v_here then round(public.miles_between(p_lat, p_lng, s.lat, s.lng)::numeric, 1) end as miles
          from public.local_shops s
         where public.local_shop_live(s)
           and (nullif(p_make, '') is null or cardinality(s.makes) = 0 or exists (select 1 from unnest(s.makes) m where lower(m) = lower(p_make)))
           and (nullif(p_category, '') is null or s.category = p_category)
         order by miles nulls last, s.name
         limit 100) x
  ), '[]'::jsonb);
end;
$$;
grant execute on function public.local_shops_list(double precision, double precision, text, text) to anon, authenticated;

create or replace function public.local_shop_page(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  s public.local_shops;
  v_live boolean;
begin
  select * into s from public.local_shops where id = p_id;
  if not found then
    return null;
  end if;
  v_live := public.local_shop_live(s);
  -- The owner and admins can preview it before it's live.
  if not v_live and s.owner_id is distinct from v_uid and not public.is_admin() then
    return null;
  end if;
  return public.local_shop_card(s) || jsonb_build_object(
    'about', s.about, 'address', s.address, 'lat', s.lat, 'lng', s.lng,
    'website', s.website, 'booking_url', s.booking_url, 'instagram', s.instagram, 'phone', s.phone,
    'deal_details', s.deal_details,
    'has_code', s.deal_code is not null,
    'deal_code', case when v_uid is not null then s.deal_code end, -- the deal is for TUNR members
    'signed_in', v_uid is not null,
    'live', v_live,
    'mine', s.owner_id = v_uid);
end;
$$;
grant execute on function public.local_shop_page(uuid) to anon, authenticated;

-- One live shop for the Discover banner, a different one each day; a shop
-- that works on your car first.
create or replace function public.local_shop_banner(p_make text default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select public.local_shop_card(s) || jsonb_build_object(
           'banner_title', coalesce(s.banner_title, s.name),
           'banner_body', coalesce(nullif(s.banner_body, ''), s.deal_title || ' for TUNR members · ' || s.city),
           'for_your_car', exists (select 1 from unnest(s.makes) m where lower(m) = lower(p_make)))
    from public.local_shops s
   where public.local_shop_live(s)
   order by exists (select 1 from unnest(s.makes) m where lower(m) = lower(p_make)) desc,
            md5(s.id::text || public.atl_today()::text)
   limit 1;
$$;
grant execute on function public.local_shop_banner(text) to anon, authenticated;

create or replace function public.record_local_shop_event(p_shop uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  s public.local_shops;
begin
  if v_uid is null or p_kind not in ('view', 'deal', 'link') then
    return;
  end if;
  select * into s from public.local_shops where id = p_shop;
  if not found or s.owner_id = v_uid or not public.local_shop_live(s) then
    return; -- the owner looking at their own page doesn't count
  end if;
  insert into public.local_shop_events (shop_id, user_id, day, kind)
  values (p_shop, v_uid, public.atl_today(), p_kind)
  on conflict do nothing;
end;
$$;
revoke execute on function public.record_local_shop_event(uuid, text) from public, anon;
grant execute on function public.record_local_shop_event(uuid, text) to authenticated;

create or replace function public.local_shop_stats(p_shop uuid)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'views_30', count(distinct user_id) filter (where kind = 'view'),
    'deals_30', count(distinct user_id) filter (where kind = 'deal'),
    'links_30', count(distinct user_id) filter (where kind = 'link'),
    'views_7', count(distinct user_id) filter (where kind = 'view' and day > public.atl_today() - 7))
    from public.local_shop_events
   where shop_id = p_shop and day > public.atl_today() - 30;
$$;
revoke execute on function public.local_shop_stats(uuid) from public, anon, authenticated;

-- The owner's own shop: the page, review status, billing state, price, stats.
create or replace function public.my_local_shop()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  s public.local_shops;
  k public.local_shop_plan;
begin
  select * into k from public.local_shop_plan where id = 1;
  select * into s from public.local_shops where owner_id = v_uid;
  return jsonb_build_object(
    'signed_in', v_uid is not null,
    'price_cents', k.price_cents,
    'open', k.open,
    'shop', case when s.id is null then null else
      to_jsonb(s) - 'owner_id' - 'stripe_customer' - 'stripe_subscription' - 'synced_at' end,
    'live', s.id is not null and public.local_shop_live(s),
    'paying', s.id is not null and s.billing_status in ('active', 'trialing', 'past_due') and s.paid_until > now(),
    'can_manage', s.stripe_customer is not null,
    'stats', case when s.id is null then null else public.local_shop_stats(s.id) end);
end;
$$;
revoke execute on function public.my_local_shop() from public, anon;
grant execute on function public.my_local_shop() to authenticated;

-- Create or change your shop page. A new page (or one sent back) goes to
-- admins for review; changing the name, address or kind of an approved
-- shop keeps it live but asks admins to look again.
create or replace function public.save_local_shop(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  s public.local_shops;
  k public.local_shop_plan;
  v_name text := btrim(coalesce(p ->> 'name', ''));
  v_category text := coalesce(p ->> 'category', '');
  v_about text := nullif(btrim(coalesce(p ->> 'about', '')), '');
  v_address text := btrim(coalesce(p ->> 'address', ''));
  v_city text := btrim(coalesce(p ->> 'city', ''));
  v_lat double precision;
  v_lng double precision;
  v_makes text[];
  v_logo text := nullif(btrim(coalesce(p ->> 'logo_url', '')), '');
  v_website text := nullif(btrim(coalesce(p ->> 'website', '')), '');
  v_booking text := nullif(btrim(coalesce(p ->> 'booking_url', '')), '');
  v_instagram text := nullif(ltrim(btrim(coalesce(p ->> 'instagram', '')), '@'), '');
  v_phone text := nullif(btrim(coalesce(p ->> 'phone', '')), '');
  v_deal text := btrim(coalesce(p ->> 'deal_title', ''));
  v_deal_details text := nullif(btrim(coalesce(p ->> 'deal_details', '')), '');
  v_code text := nullif(btrim(coalesce(p ->> 'deal_code', '')), '');
  v_banner_title text := nullif(btrim(coalesce(p ->> 'banner_title', '')), '');
  v_banner_body text := nullif(btrim(coalesce(p ->> 'banner_body', '')), '');
  v_identity boolean;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  if not public.email_confirmed(v_uid) then
    return jsonb_build_object('status', 'unconfirmed');
  end if;
  select * into k from public.local_shop_plan where id = 1;
  select * into s from public.local_shops where owner_id = v_uid for update;
  if s.id is null and not k.open then
    return jsonb_build_object('status', 'closed');
  end if;

  if char_length(v_name) not between 2 and 60 or public.clean_words(v_name) <> v_name then
    return jsonb_build_object('status', 'bad_name');
  end if;
  if v_category not in ('detailing', 'tint', 'wraps', 'ppf', 'tuning', 'performance', 'wheels_tires', 'audio', 'body_paint', 'other') then
    return jsonb_build_object('status', 'bad_category');
  end if;
  if char_length(v_address) not between 5 and 200 then
    return jsonb_build_object('status', 'bad_address');
  end if;
  if char_length(v_city) not between 2 and 60 then
    return jsonb_build_object('status', 'bad_city');
  end if;
  if char_length(coalesce(v_about, '')) > 600 then
    return jsonb_build_object('status', 'bad_about');
  end if;
  if char_length(v_deal) not between 3 and 60 or char_length(coalesce(v_deal_details, '')) > 300 then
    return jsonb_build_object('status', 'bad_deal');
  end if;
  if v_code is not null and v_code !~ '^[A-Za-z0-9_-]{2,30}$' then
    return jsonb_build_object('status', 'bad_code');
  end if;
  if (v_banner_title is not null and char_length(v_banner_title) not between 2 and 60) or char_length(coalesce(v_banner_body, '')) > 140 then
    return jsonb_build_object('status', 'bad_banner');
  end if;
  if (v_website is not null and (v_website !~ '^https://[^\s<>"]+$' or char_length(v_website) > 300))
     or (v_booking is not null and (v_booking !~ '^https://[^\s<>"]+$' or char_length(v_booking) > 300)) then
    return jsonb_build_object('status', 'bad_link');
  end if;
  if v_instagram is not null and v_instagram !~ '^[A-Za-z0-9._]{1,30}$' then
    return jsonb_build_object('status', 'bad_instagram');
  end if;
  if v_phone is not null and v_phone !~ '^[0-9+() .-]{7,20}$' then
    return jsonb_build_object('status', 'bad_phone');
  end if;
  -- A logo: a picture you uploaded to your own folder of TUNR's storage.
  if v_logo is not null and (char_length(v_logo) > 500 or v_logo !~ ('^(https://[a-z0-9]{20}\.supabase\.co|http://(127\.0\.0\.1|localhost):[0-9]+)/storage/v1/object/public/avatars/' || v_uid::text || '/[A-Za-z0-9._-]+$')) then
    return jsonb_build_object('status', 'bad_logo');
  end if;
  -- The pin: both numbers or neither (admins can set it when they approve).
  begin
    v_lat := (p ->> 'lat')::double precision;
    v_lng := (p ->> 'lng')::double precision;
  exception when others then
    return jsonb_build_object('status', 'bad_pin');
  end;
  if (v_lat is null) <> (v_lng is null) or v_lat not between -90 and 90 or v_lng not between -180 and 180 then
    return jsonb_build_object('status', 'bad_pin');
  end if;
  -- The makes it works on: real makes from the garage list, or none for all.
  if jsonb_typeof(coalesce(p -> 'makes', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p -> 'makes', '[]'::jsonb)) > 80 then
    return jsonb_build_object('status', 'bad_make');
  end if;
  select coalesce(array_agg(distinct m order by m), '{}') into v_makes
    from jsonb_array_elements_text(coalesce(p -> 'makes', '[]'::jsonb)) m;
  if exists (select 1 from unnest(v_makes) m where not exists (select 1 from public.car_makes c where c.name = m)) then
    return jsonb_build_object('status', 'bad_make');
  end if;

  v_about := public.clean_words(v_about);
  v_deal := public.clean_words(v_deal);
  v_deal_details := public.clean_words(v_deal_details);
  v_banner_title := public.clean_words(v_banner_title);
  v_banner_body := public.clean_words(v_banner_body);

  if s.id is null then
    insert into public.local_shops (owner_id, name, category, about, address, city, lat, lng, makes, logo_url, website, booking_url,
                                    instagram, phone, deal_title, deal_details, deal_code, banner_title, banner_body)
    values (v_uid, v_name, v_category, v_about, v_address, v_city, v_lat, v_lng, v_makes, v_logo, v_website, v_booking,
            v_instagram, v_phone, v_deal, v_deal_details, v_code, v_banner_title, v_banner_body)
    returning * into s;
    perform public.notify_admins('local_shop_review', left('🏪 New shop to check: ' || v_name, 120),
      'Settings → Admin → Local shops. Check it''s a real business, then approve or send it back.', 'local-shop-review:' || s.id);
    return jsonb_build_object('status', 'ok', 'id', s.id, 'review', 'pending');
  end if;

  -- Once approved, the pin is the one an admin checked unless the owner moves it.
  if s.status = 'approved' and v_lat is null then
    v_lat := s.lat;
    v_lng := s.lng;
  end if;
  v_identity := v_name is distinct from s.name or v_address is distinct from s.address or v_city is distinct from s.city
             or v_category is distinct from s.category or v_lat is distinct from s.lat or v_lng is distinct from s.lng;
  update public.local_shops set
    name = v_name, category = v_category, about = v_about, address = v_address, city = v_city,
    lat = v_lat, lng = v_lng,
    makes = v_makes, logo_url = v_logo, website = v_website, booking_url = v_booking, instagram = v_instagram,
    phone = v_phone, deal_title = v_deal, deal_details = v_deal_details, deal_code = v_code,
    banner_title = v_banner_title, banner_body = v_banner_body,
    status = case when status = 'rejected' then 'pending' else status end,
    review_note = case when status = 'rejected' then null else review_note end,
    recheck = recheck or (status = 'approved' and v_identity),
    updated_at = now()
   where id = s.id
   returning * into s;
  if s.status = 'pending' then
    perform public.notify_admins('local_shop_review', left('🏪 Shop to check: ' || v_name, 120),
      'Settings → Admin → Local shops.', 'local-shop-review:' || s.id || ':' || to_char(now(), 'YYYYMMDD'));
  elsif s.recheck then
    perform public.notify_admins('local_shop_review', left('🏪 ' || v_name || ' changed its name or address', 120),
      'It''s still showing. Take a look in Settings → Admin → Local shops.', 'local-shop-recheck:' || s.id || ':' || to_char(now(), 'YYYYMMDD'));
  end if;
  return jsonb_build_object('status', 'ok', 'id', s.id, 'review', s.status);
end;
$$;
revoke execute on function public.save_local_shop(jsonb) from public, anon;
grant execute on function public.save_local_shop(jsonb) to authenticated;

create or replace function public.delete_local_shop()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  s public.local_shops;
begin
  select * into s from public.local_shops where owner_id = v_uid for update;
  if s.id is null then
    return jsonb_build_object('status', 'not_found');
  end if;
  -- Still being charged: cancel in billing first, or the card keeps paying.
  if s.billing_status in ('active', 'trialing', 'past_due') and s.cancel_at is null and s.paid_until > now() then
    return jsonb_build_object('status', 'paying');
  end if;
  delete from public.local_shops where id = s.id;
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function public.delete_local_shop() from public, anon;
grant execute on function public.delete_local_shop() to authenticated;

-- Before Checkout (api/local-shop, run as the owner): approved, not already
-- paying, and the price (never from the phone).
create or replace function public.start_local_shop_listing()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  s public.local_shops;
  k public.local_shop_plan;
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  select * into s from public.local_shops where owner_id = v_uid;
  if s.id is null then
    return jsonb_build_object('status', 'no_shop');
  end if;
  if s.status <> 'approved' then
    return jsonb_build_object('status', 'not_approved');
  end if;
  if s.billing_status in ('active', 'trialing', 'past_due') and s.paid_until > now() then
    return jsonb_build_object('status', 'already');
  end if;
  select * into k from public.local_shop_plan where id = 1;
  return jsonb_build_object('status', 'ok', 'shop_id', s.id, 'name', s.name, 'price_cents', k.price_cents, 'customer', s.stripe_customer);
end;
$$;
revoke execute on function public.start_local_shop_listing() from public, anon;
grant execute on function public.start_local_shop_listing() to authenticated;

-- Stripe's webhook: a listing checkout finished or its subscription changed.
-- Active, trialing and past_due (Stripe retrying the card) keep the page up
-- until the paid period ends.
create or replace function public.sync_local_shop_billing(
  p_shop uuid, p_status text, p_until timestamptz, p_cancel_at timestamptz,
  p_customer text, p_subscription text, p_event_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.local_shops;
  v_on boolean := p_status in ('active', 'trialing', 'past_due');
  v_was boolean;
begin
  select * into s from public.local_shops where id = p_shop for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if s.synced_at is not null and p_event_at < s.synced_at then
    return jsonb_build_object('status', 'stale');
  end if;
  -- A cancelled old subscription mustn't end a newer one.
  if not v_on and s.stripe_subscription is not null and p_subscription is not null and s.stripe_subscription <> p_subscription then
    return jsonb_build_object('status', 'other_subscription');
  end if;
  v_was := public.local_shop_live(s);
  update public.local_shops set
    billing_status = coalesce(p_status, billing_status),
    paid_until = case when v_on then coalesce(p_until, greatest(paid_until, now() + interval '35 days')) else least(coalesce(paid_until, now()), now()) end,
    cancel_at = case when v_on then p_cancel_at end,
    stripe_customer = coalesce(p_customer, stripe_customer),
    stripe_subscription = coalesce(p_subscription, stripe_subscription),
    synced_at = p_event_at,
    updated_at = now()
   where id = p_shop
   returning * into s;
  if not v_was and public.local_shop_live(s) then
    perform public.notify(s.owner_id, 'local_shop', '🏪 Your shop page is live', 'Members can find ' || s.name || ' in Perks → Local shops.', 'biz:' || s.id, 'local-shop-live:' || s.id || ':' || to_char(now(), 'YYYYMMDD'));
  end if;
  return jsonb_build_object('status', 'ok', 'live', public.local_shop_live(s));
end;
$$;
revoke execute on function public.sync_local_shop_billing(uuid, text, timestamptz, timestamptz, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.sync_local_shop_billing(uuid, text, timestamptz, timestamptz, text, text, timestamptz) to service_role;

-- ---------- admins ----------
create or replace function public.admin_local_shops()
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
    'plan', (select to_jsonb(k) - 'id' from public.local_shop_plan k where id = 1),
    'shops', coalesce((
      select jsonb_agg(to_jsonb(s) - 'stripe_customer' - 'stripe_subscription' - 'synced_at'
                       || jsonb_build_object('owner', p.username, 'live', public.local_shop_live(s), 'stats', public.local_shop_stats(s.id))
                       order by (s.status = 'pending' or s.recheck) desc, s.created_at desc)
        from public.local_shops s left join public.profiles p on p.id = s.owner_id), '[]'::jsonb),
    'paying', (select count(*) from public.local_shops s where s.billing_status in ('active', 'trialing', 'past_due') and s.paid_until > now()),
    'monthly_cents', (select count(*) from public.local_shops s where s.billing_status in ('active', 'trialing', 'past_due') and s.paid_until > now())
                     * (select price_cents from public.local_shop_plan where id = 1));
end;
$$;
revoke execute on function public.admin_local_shops() from public, anon;
grant execute on function public.admin_local_shops() to authenticated;

-- approve (needs a pin: the shop's or p_lat/p_lng), reject (with a reason),
-- pause, unpause.
create or replace function public.admin_review_local_shop(p_id uuid, p_action text, p_note text default null,
  p_lat double precision default null, p_lng double precision default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.local_shops;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then
    raise exception 'admins_only';
  end if;
  select * into s from public.local_shops where id = p_id for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if char_length(coalesce(v_note, '')) > 300 then
    return jsonb_build_object('status', 'bad_note');
  end if;
  if (p_lat is null) <> (p_lng is null) or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    return jsonb_build_object('status', 'bad_pin');
  end if;
  if p_action = 'approve' then
    if coalesce(p_lat, s.lat) is null then
      return jsonb_build_object('status', 'no_pin');
    end if;
    update public.local_shops set status = 'approved', review_note = v_note, recheck = false,
      verified_at = coalesce(verified_at, now()), lat = coalesce(p_lat, lat), lng = coalesce(p_lng, lng), updated_at = now()
     where id = p_id;
    if s.status <> 'approved' then
      perform public.notify(s.owner_id, 'local_shop', '✅ ' || left(s.name, 60) || ' is approved',
        case when coalesce(s.paid_until, '-infinity') > now() or coalesce(s.comp_until, '-infinity') > now() then 'Your page is live in Perks → Local shops.'
             else 'Start your monthly listing to put it live: Perks → Local shops → My shop.' end,
        'open:my-shop', 'local-shop-approved:' || s.id || ':' || to_char(now(), 'YYYYMMDDHH24MI'));
    end if;
  elsif p_action = 'reject' then
    if v_note is null then
      return jsonb_build_object('status', 'note_needed');
    end if;
    if s.billing_status in ('active', 'trialing', 'past_due') and s.paid_until > now() then
      return jsonb_build_object('status', 'paying'); -- pause it instead, and cancel in Stripe
    end if;
    update public.local_shops set status = 'rejected', review_note = v_note, updated_at = now() where id = p_id;
    perform public.notify(s.owner_id, 'local_shop', 'Your shop page needs a change', left(v_note, 200), 'open:my-shop',
      'local-shop-rejected:' || s.id || ':' || to_char(now(), 'YYYYMMDDHH24MI'));
  elsif p_action = 'pause' then
    update public.local_shops set status = 'paused', review_note = v_note, updated_at = now() where id = p_id;
    perform public.notify(s.owner_id, 'local_shop', 'Your shop page is paused', coalesce(left(v_note, 200), 'Contact TUNR to find out why.'), 'open:my-shop',
      'local-shop-paused:' || s.id || ':' || to_char(now(), 'YYYYMMDDHH24MI'));
  elsif p_action = 'unpause' then
    if s.status <> 'paused' then
      return jsonb_build_object('status', 'not_paused');
    end if;
    update public.local_shops set status = 'approved', review_note = v_note, updated_at = now() where id = p_id;
  else
    return jsonb_build_object('status', 'bad_action');
  end if;
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function public.admin_review_local_shop(uuid, text, text, double precision, double precision) from public, anon;
grant execute on function public.admin_review_local_shop(uuid, text, text, double precision, double precision) to authenticated;

-- Free time (a trial, a partner, Boosted's own shops): p_days from now, 0 ends it.
create or replace function public.admin_comp_local_shop(p_id uuid, p_days integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admins_only';
  end if;
  if p_days is null or p_days < 0 or p_days > 3650 then
    return jsonb_build_object('status', 'bad_days');
  end if;
  update public.local_shops set comp_until = case when p_days = 0 then null else now() + make_interval(days => p_days) end, updated_at = now()
   where id = p_id;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function public.admin_comp_local_shop(uuid, integer) from public, anon;
grant execute on function public.admin_comp_local_shop(uuid, integer) to authenticated;

create or replace function public.admin_set_local_shop_plan(p_price_cents integer, p_open boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admins_only';
  end if;
  if p_price_cents is null or p_price_cents not between 500 and 100000 then
    return jsonb_build_object('status', 'bad_price');
  end if;
  update public.local_shop_plan set price_cents = p_price_cents, open = coalesce(p_open, open), updated_at = now() where id = 1;
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function public.admin_set_local_shop_plan(integer, boolean) from public, anon;
grant execute on function public.admin_set_local_shop_plan(integer, boolean) to authenticated;

-- For api/local-shop's billing page: your own shop's Stripe customer (like
-- memberships, your own row only).
create or replace function public.my_local_shop_customer()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select stripe_customer from public.local_shops where owner_id = auth.uid();
$$;
revoke execute on function public.my_local_shop_customer() from public, anon;
grant execute on function public.my_local_shop_customer() to authenticated;
