-- Build log: each car's story, mod by mod. An entry is a date, what was done
-- (with the same categories as the build sheet's mods, plus maintenance),
-- notes, where it was done (a Local shop on TUNR, or a name), the mileage,
-- a photo, and what it cost (private unless the owner shows it). It shows
-- on the car's build page wherever the page is public; only the owner
-- writes it. Saving can also add the part to the build sheet's mod list.
--
--   build_log_for(vehicle)       anyone who can see the build page
--   save_build_entry(p jsonb)    the car's owner (new, or p.id to change)
--   delete_build_entry(id)       the car's owner

create table if not exists public.build_log (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  done_on date not null check (done_on between '1950-01-01' and '2100-01-01'),
  title text not null check (char_length(btrim(title)) between 2 and 80),
  category text not null check (category in ('engine', 'suspension', 'wheels', 'exterior', 'interior', 'audio', 'other', 'maintenance')),
  notes text check (char_length(notes) <= 500),
  shop_id uuid references public.local_shops (id) on delete set null,
  shop_name text check (char_length(shop_name) <= 60),
  mileage integer check (mileage between 0 and 2000000),
  cost_cents integer check (cost_cents between 0 and 100000000),
  show_cost boolean not null default false,
  photo_url text check (char_length(photo_url) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists build_log_vehicle on public.build_log (vehicle_id, done_on desc);
alter table public.build_log enable row level security;
revoke all on public.build_log from public, anon, authenticated;

create or replace function public.build_log_for(p_vehicle uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v public.vehicles;
  v_mine boolean;
begin
  select * into v from public.vehicles where id = p_vehicle;
  if not found then
    return null;
  end if;
  v_mine := v.owner_id = auth.uid();
  if not v_mine and not coalesce(v.public_page, false) then
    return null; -- the same rule as the build page
  end if;
  return jsonb_build_object(
    'mine', v_mine,
    'count', (select count(*) from public.build_log where vehicle_id = p_vehicle),
    -- What it's cost: the owner sees everything; others only what's shown.
    'spent_cents', (select sum(cost_cents) from public.build_log where vehicle_id = p_vehicle and (v_mine or show_cost)),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'done_on', b.done_on, 'title', b.title, 'category', b.category, 'notes', b.notes,
        'shop_id', case when s.id is not null and public.local_shop_live(s) then s.id end,
        'shop_name', coalesce(case when s.id is not null and public.local_shop_live(s) then s.name end, b.shop_name),
        'mileage', b.mileage, 'photo_url', b.photo_url, 'show_cost', b.show_cost,
        'cost_cents', case when v_mine or b.show_cost then b.cost_cents end)
        order by b.done_on desc, b.created_at desc)
        from public.build_log b left join public.local_shops s on s.id = b.shop_id
       where b.vehicle_id = p_vehicle), '[]'::jsonb));
end;
$$;
grant execute on function public.build_log_for(uuid) to anon, authenticated;

create or replace function public.save_build_entry(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v public.vehicles;
  b public.build_log;
  v_id uuid;
  v_day date;
  v_title text := btrim(coalesce(p ->> 'title', ''));
  v_cat text := coalesce(p ->> 'category', '');
  v_notes text := nullif(btrim(coalesce(p ->> 'notes', '')), '');
  v_shop uuid;
  v_shop_name text := nullif(btrim(coalesce(p ->> 'shop_name', '')), '');
  v_mileage int;
  v_cost int;
  v_photo text := nullif(btrim(coalesce(p ->> 'photo_url', '')), '');
begin
  if v_uid is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  begin
    v_id := nullif(p ->> 'id', '')::uuid;
    v_day := (p ->> 'done_on')::date;
    v_shop := nullif(p ->> 'shop_id', '')::uuid;
    v_mileage := nullif(p ->> 'mileage', '')::int;
    v_cost := nullif(p ->> 'cost_cents', '')::int;
  exception when others then
    return jsonb_build_object('status', 'bad_value');
  end;
  select * into v from public.vehicles where id = nullif(p ->> 'vehicle_id', '')::uuid;
  if not found or v.owner_id <> v_uid then
    return jsonb_build_object('status', 'not_your_car');
  end if;
  if v_day is null or v_day > public.atl_today() or v_day < '1950-01-01' then
    return jsonb_build_object('status', 'bad_date');
  end if;
  if char_length(v_title) not between 2 and 80 then
    return jsonb_build_object('status', 'bad_title');
  end if;
  if v_cat not in ('engine', 'suspension', 'wheels', 'exterior', 'interior', 'audio', 'other', 'maintenance') then
    return jsonb_build_object('status', 'bad_category');
  end if;
  if char_length(coalesce(v_notes, '')) > 500 or char_length(coalesce(v_shop_name, '')) > 60 then
    return jsonb_build_object('status', 'too_long');
  end if;
  if v_mileage is not null and v_mileage not between 0 and 2000000 or v_cost is not null and v_cost not between 0 and 100000000 then
    return jsonb_build_object('status', 'bad_value');
  end if;
  if v_shop is not null and not exists (select 1 from public.local_shops s where s.id = v_shop and s.status = 'approved') then
    return jsonb_build_object('status', 'bad_shop');
  end if;
  if v_photo is not null and not public.vehicle_photo_ok(v_photo, v_uid) then
    return jsonb_build_object('status', 'bad_photo');
  end if;
  if v_id is null and (select count(*) from public.build_log where vehicle_id = v.id) >= 200 then
    return jsonb_build_object('status', 'too_many');
  end if;
  if v_id is null and (select count(*) from public.build_log where owner_id = v_uid and created_at > now() - interval '1 hour') >= 40 then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  v_title := public.clean_words(v_title);
  v_notes := public.clean_words(v_notes);
  v_shop_name := public.clean_words(v_shop_name);
  if v_id is null then
    insert into public.build_log (vehicle_id, owner_id, done_on, title, category, notes, shop_id, shop_name, mileage, cost_cents, show_cost, photo_url)
    values (v.id, v_uid, v_day, v_title, v_cat, v_notes, v_shop, case when v_shop is null then v_shop_name end, v_mileage, v_cost,
            coalesce((p ->> 'show_cost')::boolean, false), v_photo)
    returning * into b;
  else
    update public.build_log set done_on = v_day, title = v_title, category = v_cat, notes = v_notes, shop_id = v_shop,
      shop_name = case when v_shop is null then v_shop_name end, mileage = v_mileage, cost_cents = v_cost,
      show_cost = coalesce((p ->> 'show_cost')::boolean, false), photo_url = v_photo, updated_at = now()
     where id = v_id and vehicle_id = v.id and owner_id = v_uid
    returning * into b;
    if b.id is null then
      return jsonb_build_object('status', 'not_found');
    end if;
  end if;

  -- Also on the build sheet's mod list (not maintenance; no repeats; 60 at most).
  if coalesce((p ->> 'add_to_mods')::boolean, false) and v_cat <> 'maintenance'
     and jsonb_array_length(v.mods) < 60
     and not exists (select 1 from jsonb_array_elements(v.mods) m where lower(m ->> 'name') = lower(v_title)) then
    update public.vehicles set mods = mods || jsonb_build_array(jsonb_build_object('cat', v_cat, 'name', v_title)) where id = v.id;
  end if;
  return jsonb_build_object('status', 'ok', 'id', b.id);
end;
$$;
revoke execute on function public.save_build_entry(jsonb) from public, anon;
grant execute on function public.save_build_entry(jsonb) to authenticated;

create or replace function public.delete_build_entry(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.build_log where id = p_id and owner_id = auth.uid();
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function public.delete_build_entry(uuid) from public, anon;
grant execute on function public.delete_build_entry(uuid) to authenticated;
