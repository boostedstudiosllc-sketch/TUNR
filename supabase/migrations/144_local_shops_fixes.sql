-- Local shops fixes (security review of 143):
--   * shop logos live in their own public bucket, in a folder named after
--     the shop (not the owner's account id, which a logo address in the
--     avatars bucket gave away); only the shop's owner can upload there
--   * changing links, logo, pin or banner on an approved page asks admins
--     to look again, and the "checked by TUNR" badge waits for them
--   * a second running subscription for a shop that's already paying is
--     refused (the webhook cancels it and admins refund the charge)
--   * admins get at most one "shop to check" alert per owner a day
--   * only confirmed accounts count in a shop's stats

insert into storage.buckets (id, name, public)
values ('shop-logos', 'shop-logos', true)
on conflict (id) do nothing;

-- Does the signed-in member own this shop? (For the storage rules, which
-- can't read local_shops themselves.)
create or replace function public.owns_local_shop(p_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.local_shops where id::text = p_id and owner_id = auth.uid());
$$;
revoke execute on function public.owns_local_shop(text) from public, anon;
grant execute on function public.owns_local_shop(text) to authenticated;

drop policy if exists "shop logos are publicly readable" on storage.objects;
create policy "shop logos are publicly readable" on storage.objects for select to anon, authenticated
  using (bucket_id = 'shop-logos');
drop policy if exists "shop owners upload their logo" on storage.objects;
create policy "shop owners upload their logo" on storage.objects for insert to authenticated
  with check (bucket_id = 'shop-logos' and public.owns_local_shop((storage.foldername(name))[1]));
drop policy if exists "shop owners replace their logo" on storage.objects;
create policy "shop owners replace their logo" on storage.objects for update to authenticated
  using (bucket_id = 'shop-logos' and public.owns_local_shop((storage.foldername(name))[1]));
drop policy if exists "shop owners delete their logo" on storage.objects;
create policy "shop owners delete their logo" on storage.objects for delete to authenticated
  using (bucket_id = 'shop-logos' and public.owns_local_shop((storage.foldername(name))[1]));

-- Logos already saved in the avatars bucket give away the owner: dropped
-- (the owner uploads it again).
update public.local_shops set logo_url = null where logo_url like '%/storage/v1/object/public/avatars/%';

create or replace function public.local_shop_card(s public.local_shops, p_miles numeric default null)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object('id', s.id, 'name', s.name, 'category', s.category, 'city', s.city, 'logo_url', s.logo_url,
    'makes', to_jsonb(s.makes), 'deal_title', s.deal_title,
    'verified', s.verified_at is not null and not s.recheck, -- not while a change waits for an admin's look
    'miles', p_miles);
$$;
revoke execute on function public.local_shop_card(public.local_shops, numeric) from public, anon, authenticated;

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
  -- Confirmed accounts only, so throwaway sign-ups can't pad a shop's numbers.
  if v_uid is null or p_kind not in ('view', 'deal', 'link') or not public.email_confirmed(v_uid) then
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
  -- A logo: a picture uploaded for this shop.
  -- (144) in the shop-logos folder named after this shop, so the address
  -- never gives away the owner's account. A brand-new shop adds it after
  -- its first save.
  if v_logo is not null and (s.id is null or char_length(v_logo) > 500 or v_logo !~ ('^(https://[a-z0-9]{20}\.supabase\.co|http://(127\.0\.0\.1|localhost):[0-9]+)/storage/v1/object/public/shop-logos/' || s.id::text || '/[A-Za-z0-9._-]+$')) then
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
    -- Keyed on the owner and the day, so deleting and re-creating a shop
    -- can't alert admins over and over.
    perform public.notify_admins('local_shop_review', left('🏪 New shop to check: ' || v_name, 120),
      'Settings → Admin → Local shops. Check it''s a real business, then approve or send it back.', 'local-shop-review:' || v_uid || ':' || to_char(now(), 'YYYYMMDD'));
    return jsonb_build_object('status', 'ok', 'id', s.id, 'review', 'pending');
  end if;

  -- Once approved, the pin is the one an admin checked unless the owner moves it.
  if s.status = 'approved' and v_lat is null then
    v_lat := s.lat;
    v_lng := s.lng;
  end if;
  -- What admins checked: who and where the shop is, and where its links,
  -- logo and Discover banner send members (a swapped link could be a scam).
  v_identity := v_name is distinct from s.name or v_address is distinct from s.address or v_city is distinct from s.city
             or v_category is distinct from s.category or v_lat is distinct from s.lat or v_lng is distinct from s.lng
             or v_website is distinct from s.website or v_booking is distinct from s.booking_url or v_logo is distinct from s.logo_url
             or v_banner_title is distinct from s.banner_title or v_banner_body is distinct from s.banner_body;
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
      'Settings → Admin → Local shops.', 'local-shop-review:' || v_uid || ':' || to_char(now(), 'YYYYMMDD'));
  elsif s.recheck then
    perform public.notify_admins('local_shop_review', left('🏪 ' || v_name || ' changed its page', 120),
      'It''s still showing. Take a look in Settings → Admin → Local shops.', 'local-shop-recheck:' || s.id || ':' || to_char(now(), 'YYYYMMDD'));
  end if;
  return jsonb_build_object('status', 'ok', 'id', s.id, 'review', s.status);
end;
$$;
revoke execute on function public.save_local_shop(jsonb) from public, anon;
grant execute on function public.save_local_shop(jsonb) to authenticated;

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
  -- A second running listing for a shop that's already paying (two checkout
  -- tabs at once): refused; the webhook cancels it in Stripe and admins
  -- refund the extra charge.
  if v_on and s.stripe_subscription is not null and p_subscription is not null and s.stripe_subscription <> p_subscription
     and s.billing_status in ('active', 'trialing', 'past_due') and s.paid_until > now() then
    perform public.notify_admins('local_shop_review', left('🏪 ' || s.name || ' paid twice', 120),
      'The second listing (' || left(p_subscription, 60) || ') was cancelled. Refund its charge in Stripe.', 'local-shop-duplicate:' || p_subscription);
    return jsonb_build_object('status', 'duplicate');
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
