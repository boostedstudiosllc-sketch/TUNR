-- 148: each car's build log.
begin;

select tests.user('builder');
select tests.user('viewer');
select tests.logout();
insert into public.vehicles (id, owner_id, year, make, model, is_primary, public_page) values
  ('00000000-0000-0000-0000-0000000b1001', tests.id('builder'), 2019, 'Subaru', 'WRX', true, true),
  ('00000000-0000-0000-0000-0000000b1002', tests.id('builder'), 2005, 'Honda', 'S2000', false, false),
  ('00000000-0000-0000-0000-0000000b1003', tests.id('viewer'), 2020, 'Toyota', 'Supra', true, true);
insert into public.local_shops (id, owner_id, name, category, address, city, lat, lng, deal_title, status, verified_at, paid_until, billing_status)
values ('00000000-0000-0000-0000-0000000b1500', tests.id('viewer'), 'Peach Tune', 'tuning', '1 Main St', 'Atlanta, GA', 33.75, -84.39, '10% off', 'approved', now(), now() + interval '20 days', 'active');

select tests.login(tests.id('builder'));
create temp table e1 as select public.save_build_entry(jsonb_build_object('vehicle_id', '00000000-0000-0000-0000-0000000b1001', 'done_on', public.atl_today() - 30,
  'title', 'Cobb Accessport stage 1', 'category', 'engine', 'notes', 'Pulls so fucking hard', 'shop_id', '00000000-0000-0000-0000-0000000b1500',
  'mileage', 41000, 'cost_cents', 65000, 'add_to_mods', true)) as j;
grant select on e1 to authenticated, anon;
select tests.eq((select j->>'status' from e1), 'ok', 'the owner logs a mod');
select public.save_build_entry(jsonb_build_object('vehicle_id', '00000000-0000-0000-0000-0000000b1001', 'done_on', public.atl_today() - 10,
  'title', 'Oil change', 'category', 'maintenance', 'shop_name', 'My driveway', 'cost_cents', 4500, 'show_cost', true, 'add_to_mods', true));
select tests.ok((select mods @> '[{"cat": "engine", "name": "Cobb Accessport stage 1"}]' from public.vehicles where id = '00000000-0000-0000-0000-0000000b1001'), 'and it goes on the build sheet''s mod list');
select tests.ok((select not mods @> '[{"name": "Oil change"}]' from public.vehicles where id = '00000000-0000-0000-0000-0000000b1001'), 'maintenance doesn''t');
select tests.eq((public.save_build_entry(jsonb_build_object('vehicle_id', '00000000-0000-0000-0000-0000000b1003', 'done_on', public.atl_today(), 'title', 'Wrap', 'category', 'exterior')))->>'status', 'not_your_car', 'only your own car');
select tests.eq((public.save_build_entry(jsonb_build_object('vehicle_id', '00000000-0000-0000-0000-0000000b1001', 'done_on', public.atl_today() + 3, 'title', 'Future mod', 'category', 'engine')))->>'status', 'bad_date', 'not in the future');
select tests.eq((public.save_build_entry(jsonb_build_object('vehicle_id', '00000000-0000-0000-0000-0000000b1001', 'done_on', 'soon', 'title', 'Wrap', 'category', 'exterior')))->>'status', 'bad_value', 'a real date');
select tests.eq((public.save_build_entry(jsonb_build_object('vehicle_id', '00000000-0000-0000-0000-0000000b1001', 'done_on', public.atl_today(), 'title', 'Wrap', 'category', 'crime')))->>'status', 'bad_category', 'a known category');
select tests.eq((public.save_build_entry(jsonb_build_object('vehicle_id', '00000000-0000-0000-0000-0000000b1001', 'done_on', public.atl_today(), 'title', 'Wrap', 'category', 'exterior', 'photo_url', 'https://evil.example/x.jpg')))->>'status', 'bad_photo', 'photos from your own uploads only');
select tests.eq((public.save_build_entry(jsonb_build_object('vehicle_id', '00000000-0000-0000-0000-0000000b1001', 'done_on', public.atl_today(), 'title', 'Wrap', 'category', 'exterior', 'shop_id', gen_random_uuid())))->>'status', 'bad_shop', 'a real shop');
select tests.fails($$ select * from public.build_log $$, 'permission denied', 'the table is closed');
create temp table mine as select public.build_log_for('00000000-0000-0000-0000-0000000b1001') as j;
grant select on mine to authenticated, anon;
select tests.eq((select (j->>'spent_cents')::int from mine), 69500, 'the owner sees everything it''s cost');
select tests.eq((select j->'entries'->1->>'notes' from mine), 'Pulls so *** hard', 'swear words starred out');
select tests.eq((select j->'entries'->1->>'shop_name' from mine), 'Peach Tune', 'a TUNR shop, by name');
select tests.logout();

select tests.login(tests.id('viewer'));
create temp table theirs as select public.build_log_for('00000000-0000-0000-0000-0000000b1001') as j;
grant select on theirs to authenticated, anon;
select tests.eq((select jsonb_array_length(j->'entries') from theirs), 2, 'others see the log on a public build page');
select tests.eq((select (j->>'spent_cents')::int from theirs), 4500, 'but only costs the owner chose to show');
select tests.ok((select j->'entries'->1->'cost_cents' = 'null'::jsonb from theirs), 'a hidden cost isn''t sent at all');
select tests.eq(public.build_log_for('00000000-0000-0000-0000-0000000b1002'), null, 'nothing for a private build page');
select tests.eq((public.delete_build_entry((select (j->>'id')::uuid from e1)))->>'status', 'not_found', 'others can''t delete entries');
select tests.login(null);
select tests.eq((select jsonb_array_length(j->'entries') from public.build_log_for('00000000-0000-0000-0000-0000000b1001') x(j)), 2, 'signed-out visitors (a scanned sticker) see it too');
select tests.fails($$ select public.save_build_entry('{}') $$, 'permission denied', 'but can''t write');
select tests.logout();

-- A shop that stops paying shows as a plain name, not a link.
update public.local_shops set paid_until = now() - interval '1 day' where id = '00000000-0000-0000-0000-0000000b1500';
select tests.login(tests.id('builder'));
select tests.ok((select j->'entries'->1->>'shop_id' is null and j->'entries'->1->>'shop_name' is null from public.build_log_for('00000000-0000-0000-0000-0000000b1001') x(j)), 'a shop that''s gone off TUNR isn''t linked');
select tests.eq((public.delete_build_entry((select (j->>'id')::uuid from e1)))->>'status', 'ok', 'the owner deletes an entry');
select tests.logout();

rollback;
