-- 143: local shops: paid monthly listings, verified by admins, for your car.
begin;

select tests.user('owner');
select tests.user('other');
select tests.user('member');
select tests.user('newbie', false);
select tests.user('boss', true, true);
select tests.logout();

create temp table good as select jsonb_build_object(
  'name', 'Peach State Tint', 'category', 'tint', 'about', 'Ceramic tint and PPF.',
  'address', '123 Main St', 'city', 'Marietta, GA', 'makes', jsonb_build_array('Honda', 'Subaru'),
  'deal_title', '15% off any tint', 'deal_details', 'Show this at the counter.', 'deal_code', 'TUNR15',
  'website', 'https://peachtint.example', 'instagram', '@peachtint', 'phone', '(404) 555-0100') as p;
grant select on good to authenticated, anon;

-- ---------- owners ----------
select tests.login(tests.id('newbie'));
select tests.eq((public.save_local_shop((select p from good)))->>'status', 'unconfirmed', 'unconfirmed accounts can''t list a shop');
select tests.login(tests.id('owner'));
select tests.eq((public.save_local_shop((select p from good) || '{"name": "Shit Tint"}'))->>'status', 'bad_name', 'no swear words in the name');
select tests.eq((public.save_local_shop((select p from good) || '{"category": "casino"}'))->>'status', 'bad_category', 'a known kind of shop');
select tests.eq((public.save_local_shop((select p from good) || '{"makes": ["Hondaa"]}'))->>'status', 'bad_make', 'real makes only');
select tests.eq((public.save_local_shop((select p from good) || '{"makes": "Honda"}'))->>'status', 'bad_make', 'makes are a list');
select tests.eq((public.save_local_shop((select p from good) || '{"website": "javascript:alert(1)"}'))->>'status', 'bad_link', 'https links only');
select tests.eq((public.save_local_shop((select p from good) || '{"deal_title": ""}'))->>'status', 'bad_deal', 'a deal is required');
select tests.eq((public.save_local_shop((select p from good) || '{"deal_code": "<b>x</b>"}'))->>'status', 'bad_code', 'codes are letters and numbers');
select tests.eq((public.save_local_shop((select p from good) || '{"lat": 33.9}'))->>'status', 'bad_pin', 'a pin needs both numbers');
select tests.eq((public.save_local_shop((select p from good) || '{"lat": "north"}'))->>'status', 'bad_pin', 'and real ones');
select tests.eq((public.save_local_shop((select p from good) || jsonb_build_object('logo_url', 'https://abcdefghijabcdefghij.supabase.co/storage/v1/object/public/shop-logos/' || gen_random_uuid() || '/x.jpg')))->>'status', 'bad_logo', 'a new shop adds its logo after the first save');
create temp table s1 as select public.save_local_shop((select p from good) || jsonb_build_object('about', 'Best fucking tint')) as j;
grant select on s1 to authenticated, anon, service_role;
select tests.eq((select j->>'review' from s1), 'pending', 'a new shop waits for review');
select tests.eq((public.save_local_shop((select p from good) || jsonb_build_object('about', 'Best fucking tint', 'logo_url', 'https://abcdefghijabcdefghij.supabase.co/storage/v1/object/public/avatars/' || auth.uid() || '/logo.jpg')))->>'status', 'bad_logo', 'not from the avatars folder (its address names the owner)');
select tests.eq((public.save_local_shop((select p from good) || jsonb_build_object('about', 'Best fucking tint', 'logo_url', 'https://abcdefghijabcdefghij.supabase.co/storage/v1/object/public/shop-logos/' || gen_random_uuid() || '/logo.jpg')))->>'status', 'bad_logo', 'nor another shop''s folder');
select tests.eq((public.save_local_shop((select p from good) || jsonb_build_object('about', 'Best fucking tint', 'logo_url', 'https://abcdefghijabcdefghij.supabase.co/storage/v1/object/public/shop-logos/' || (select j->>'id' from s1) || '/logo.jpg')))->>'status', 'ok', 'a logo in the shop''s own folder');
select tests.ok(public.owns_local_shop((select j->>'id' from s1)), 'the storage rule lets the owner upload to their shop''s folder');
insert into storage.objects (bucket_id, name) values ('shop-logos', (select j->>'id' from s1) || '/logo.jpg');
select tests.blocked_by_rls($$ insert into storage.objects (bucket_id, name) values ('shop-logos', gen_random_uuid() || '/x.jpg') $$, 'but not into anyone else''s');
select tests.ok((select (j->>'id') is not null from s1), 'and is saved');
select tests.eq((public.my_local_shop())->'shop'->>'about', 'Best *** tint', 'swear words are starred out');
select tests.eq((public.my_local_shop())->'shop'->>'instagram', 'peachtint', 'the @ is dropped');
select tests.eq((public.my_local_shop())->>'price_cents', '3900', 'the price comes from the database');
select tests.ok(not ((public.my_local_shop())->'shop' ? 'stripe_customer'), 'billing ids never reach the phone');
select tests.eq((public.start_local_shop_listing())->>'status', 'not_approved', 'nobody pays before they''re approved');
select tests.fails($$ select * from public.local_shops $$, 'permission denied', 'members can''t read the table');
select tests.fails($$ update public.local_shops set status = 'approved' $$, 'permission denied', 'or approve themselves');
select tests.fails($$ insert into public.local_shop_events (shop_id, user_id, day, kind) values ((select (j->>'id')::uuid from s1), auth.uid(), current_date, 'view') $$, 'permission denied', 'or make up views');
select tests.fails($$ select public.sync_local_shop_billing((select (j->>'id')::uuid from s1), 'active', now() + interval '30 days', null, null, null, now()) $$, 'permission denied', 'or mark themselves paid');
select tests.fails($$ select public.admin_review_local_shop((select (j->>'id')::uuid from s1), 'approve') $$, 'admins_only', 'or use the admin review');
select tests.fails($$ select public.admin_comp_local_shop((select (j->>'id')::uuid from s1), 365) $$, 'admins_only', 'or give themselves free time');
select tests.fails($$ select public.admin_set_local_shop_plan(500, true) $$, 'admins_only', 'or change the price');
select tests.ok(exists (select 1 from public.local_shops_list() x(j) where jsonb_array_length(j) = 0), 'not listed while pending');
select tests.eq((public.local_shop_page((select (j->>'id')::uuid from s1)))->>'live', 'false', 'the owner can preview it');

select tests.login(tests.id('other'));
select tests.eq(public.local_shop_page((select (j->>'id')::uuid from s1)), null, 'others can''t see it before it''s live');
select tests.logout();
select tests.ok(exists (select 1 from public.notifications where kind = 'local_shop_review' and user_id = tests.id('boss')), 'admins are told to check it');

-- ---------- admins ----------
select tests.login(tests.id('boss'));
select tests.eq((public.admin_review_local_shop((select (j->>'id')::uuid from s1), 'approve'))->>'status', 'no_pin', 'approving needs a map pin');
select tests.eq((public.admin_review_local_shop((select (j->>'id')::uuid from s1), 'reject'))->>'status', 'note_needed', 'sending it back needs a reason');
select tests.eq((public.admin_review_local_shop((select (j->>'id')::uuid from s1), 'reject', 'Add your street number.'))->>'status', 'ok', 'admins send it back');
select tests.logout();
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('owner') and kind = 'local_shop' and body like '%street number%'), 'the owner hears why');
select tests.login(tests.id('owner'));
select tests.eq((public.save_local_shop((select p from good) || '{"address": "123 Main St NE"}'))->>'review', 'pending', 'fixing it sends it back for review');
select tests.login(tests.id('boss'));
select tests.eq((public.admin_review_local_shop((select (j->>'id')::uuid from s1), 'approve', null, 33.95, -84.55))->>'status', 'ok', 'admins approve it with a pin');
select tests.ok((select jsonb_array_length(j->'shops') >= 1 and j->'shops'->0->>'owner' is not null from public.admin_local_shops() x(j)), 'admins see shops and who owns them');
select tests.logout();
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('owner') and kind = 'local_shop' and title like '%approved%'), 'the owner hears it''s approved');
select tests.ok((select verified_at is not null and status = 'approved' from public.local_shops where id = (select (j->>'id')::uuid from s1)), 'and it''s verified');

-- Approved but unpaid: still not listed.
select tests.ok(exists (select 1 from public.local_shops_list() x(j) where jsonb_array_length(j) = 0), 'approved but unpaid isn''t listed');
select tests.login(tests.id('owner'));
create temp table st as select public.start_local_shop_listing() as j;
grant select on st to authenticated, anon;
select tests.eq((select j->>'status' from st), 'ok', 'the owner can pay once approved');
select tests.eq((select (j->>'price_cents')::int from st), 3900, 'at the database''s price');
select tests.logout();

-- ---------- Stripe ----------
set local role service_role;
create temp table sy as select
  public.sync_local_shop_billing((select (j->>'id')::uuid from s1), 'active', now() + interval '30 days', null, 'cus_1', 'sub_1', now()) as a,
  public.sync_local_shop_billing((select (j->>'id')::uuid from s1), 'canceled', null, null, null, 'sub_1', now() - interval '1 hour') as b,
  public.sync_local_shop_billing((select (j->>'id')::uuid from s1), 'canceled', null, null, null, 'sub_old', now()) as c;
reset role;
select tests.eq((select a->>'live' from sy), 'true', 'paid: it''s live');
select tests.eq((select b->>'status' from sy), 'stale', 'an older event can''t undo a newer one');
select tests.eq((select c->>'status' from sy), 'other_subscription', 'an old subscription ending doesn''t end this one');
-- Paid twice (two checkout tabs open at once): the second listing is refused
-- (the webhook cancels it in Stripe) and admins are told to refund it.
set local role service_role;
create temp table dup as select public.sync_local_shop_billing((select (j->>'id')::uuid from s1), 'active', now() + interval '30 days', null, 'cus_2', 'sub_2', now() + interval '1 second') as j;
reset role;
select tests.eq((select j->>'status' from dup), 'duplicate', 'a second running listing for the same shop is refused');
select tests.ok((select stripe_subscription = 'sub_1' and stripe_customer = 'cus_1' from public.local_shops where id = (select (j->>'id')::uuid from s1)), 'and the first one stays on file');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('boss') and kind = 'local_shop_review' and title like '%paid twice%'), 'admins are told to refund the extra charge');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('owner') and title like '%live%'), 'the owner hears it''s live');

-- ---------- members ----------
insert into public.local_shops (owner_id, name, category, address, city, lat, lng, makes, deal_title, status, verified_at, paid_until, billing_status)
values (tests.id('other'), 'Any Car Detail', 'detailing', '9 Peach St', 'Atlanta, GA', 33.75, -84.39, '{}', 'Free tire shine', 'approved', now(), now() + interval '10 days', 'active'),
       (tests.id('member'), 'BMW Only Tuning', 'tuning', '1 Spark Rd', 'Atlanta, GA', 33.76, -84.39, '{BMW}', '10% off a tune', 'approved', now(), now() + interval '10 days', 'active'),
       (tests.id('newbie'), 'Lapsed Wraps', 'wraps', '4 Old Rd', 'Atlanta, GA', 33.76, -84.39, '{}', '5% off', 'approved', now(), now() - interval '1 day', 'past_due');
create temp table lapsed as select id from public.local_shops where name = 'Lapsed Wraps';
grant select on lapsed to authenticated;
select tests.login(tests.id('member'));
create temp table near as select public.local_shops_list(33.75, -84.39, 'honda', null) as j;
grant select on near to authenticated, anon;
select tests.eq((select jsonb_array_length(j) from near), 2, 'for a Honda: the Honda shop and the every-make shop, not the BMW-only one');
select tests.eq((select j->0->>'name' from near), 'Any Car Detail', 'nearest first');
select tests.ok((select (j->1->>'miles')::numeric > 10 from near), 'with miles');
select tests.ok(not exists (select 1 from near, jsonb_array_elements(j) x where x->>'name' = 'Lapsed Wraps'), 'a shop that stopped paying drops off');
select tests.ok(not exists (select 1 from near, jsonb_array_elements(j) x where x ? 'owner_id' or x ? 'deal_code' or x ? 'paid_until'), 'lists never show the owner, the code or billing');
select tests.eq((select jsonb_array_length(j) from public.local_shops_list(null, null, null, 'tuning') x(j)), 1, 'filter by kind');
select tests.eq((public.local_shop_page((select (j->>'id')::uuid from s1)))->>'deal_code', 'TUNR15', 'signed-in members see the deal code');
select public.record_local_shop_event((select (j->>'id')::uuid from s1), 'view');
select public.record_local_shop_event((select (j->>'id')::uuid from s1), 'view');
select public.record_local_shop_event((select (j->>'id')::uuid from s1), 'deal');
select public.record_local_shop_event((select (j->>'id')::uuid from s1), 'hack');
select tests.ok((public.local_shop_banner('Subaru'))->>'name' = 'Peach State Tint', 'the banner picks a shop for your car first');
select tests.login(null);
select tests.eq((public.local_shop_page((select (j->>'id')::uuid from s1)))->>'deal_code', null, 'signed out: the deal shows, the code doesn''t');
select tests.eq((select jsonb_array_length(j) from public.local_shops_list() x(j)), 3, 'signed-out visitors can browse shops');
select tests.fails($$ select public.record_local_shop_event((select (j->>'id')::uuid from s1), 'view') $$, 'permission denied', 'but don''t count as views');
select tests.logout();
select tests.eq((select count(*) from public.local_shop_events)::int, 2, 'one view and one deal open: once a day per member, signed in only');

select tests.login(tests.id('owner'));
select public.record_local_shop_event((select (j->>'id')::uuid from s1), 'view');
select tests.eq((public.my_local_shop())->'stats'->>'views_30', '1', 'the owner sees views (their own don''t count)');
select tests.eq((public.my_local_shop())->>'paying', 'true', 'and that they''re paying');
select tests.eq((public.start_local_shop_listing())->>'status', 'already', 'no paying twice');
select tests.eq((public.delete_local_shop())->>'status', 'paying', 'can''t delete while still being charged');
-- Renaming an approved shop keeps it live but asks admins to look again.
select tests.eq((public.save_local_shop((select p from good) || '{"name": "Totally Different Casino", "address": "123 Main St NE"}'))->>'review', 'approved', 'a rename keeps it showing');
select tests.logout();
select tests.ok((select recheck and lat = 33.95 from public.local_shops where id = (select (j->>'id')::uuid from s1)), 'flagged for a re-check, pin kept');

-- Pausing hides it at once, paid or not.
select tests.login(tests.id('boss'));
select tests.eq((public.admin_review_local_shop((select (j->>'id')::uuid from s1), 'reject', 'nope'))->>'status', 'paying', 'a paying shop is paused, not rejected');
select public.admin_review_local_shop((select (j->>'id')::uuid from s1), 'pause', 'Checking a complaint.');
select tests.eq(public.local_shop_page((select (j->>'id')::uuid from s1))->>'live', 'false', 'paused: not live');
select tests.eq((public.admin_set_local_shop_plan(4900, false))->>'status', 'ok', 'admins set the price and close sign-ups');
select tests.eq((public.admin_comp_local_shop((select id from lapsed), 30))->>'status', 'ok', 'and give a shop free time');
select tests.logout();
select tests.ok(exists (select 1 from public.admin_log where target = 'local_shop_plan'), 'admin changes are logged');
select tests.login(tests.id('member'));
select tests.ok(exists (select 1 from public.local_shops_list() x(j), jsonb_array_elements(j) e where e->>'name' = 'Lapsed Wraps'), 'a comped shop shows');
select tests.ok(not exists (select 1 from public.local_shops_list() x(j), jsonb_array_elements(j) e where e->>'name' = 'Totally Different Casino'), 'a paused one doesn''t');
select tests.logout();
-- Closed to new shops.
select tests.user('late');
select tests.login(tests.id('late'));
select tests.eq((public.save_local_shop((select p from good)))->>'status', 'closed', 'no new shops while sign-ups are closed');
select tests.logout();

-- ---------- abuse checks (security audit) ----------
select tests.user('spammer');
create temp table acd as select id from public.local_shops where name = 'Any Car Detail';
grant select on acd to authenticated, anon;
select tests.login(tests.id('boss'));
select public.admin_set_local_shop_plan(4900, true);
-- Creating and deleting a shop over and over mustn't alert admins each time.
select tests.login(tests.id('spammer'));
select public.save_local_shop((select p from good) || '{"name": "Spam Shop"}');
select public.delete_local_shop();
select public.save_local_shop((select p from good) || '{"name": "Spam Shop"}');
select public.delete_local_shop();
select public.save_local_shop((select p from good) || '{"name": "Spam Shop"}');
select public.save_local_shop((select p from good) || '{"name": "Spam Shop", "about": "edit"}');
select tests.logout();
select tests.eq((select count(*)::int from public.notifications where user_id = tests.id('boss') and kind = 'local_shop_review' and title like '%Spam Shop%'), 1,
  'saving, deleting and saving again alerts admins once a day, not every time');

-- Throwaway unconfirmed accounts don't pad a shop's numbers.
select tests.login(tests.id('newbie'));
select public.record_local_shop_event((select id from acd), 'view');
select tests.logout();
select tests.eq((select count(*)::int from public.local_shop_events where shop_id = (select id from acd)), 0,
  'unconfirmed accounts don''t count as views');

-- Swapping the links on an approved page asks admins to look again, and the
-- "checked by TUNR" badge waits for that look.
select tests.login(tests.id('other'));
select public.save_local_shop(jsonb_build_object('name', 'Any Car Detail', 'category', 'detailing', 'address', '9 Peach St', 'city', 'Atlanta, GA',
  'deal_title', 'Free tire shine', 'website', 'https://not-the-shop.example/login', 'booking_url', 'https://not-the-shop.example/pay',
  'logo_url', 'https://abcdefghijabcdefghij.supabase.co/storage/v1/object/public/shop-logos/' || (select id from acd) || '/logo.jpg'));
select tests.logout();
select tests.ok((select recheck from public.local_shops where name = 'Any Car Detail'), 'a new website or booking link on an approved page is flagged for a re-check');
select tests.ok(exists (select 1 from public.notifications where user_id = tests.id('boss') and kind = 'local_shop_review' and title like '%Any Car Detail%'), 'and admins are told');
select tests.login(tests.id('member'));
select tests.eq((public.local_shop_page((select id from acd)))->>'verified', 'false', 'no "checked by TUNR" badge on changes nobody has checked');
select tests.logout();
select tests.login(tests.id('boss'));
select public.admin_review_local_shop((select id from acd), 'approve');
select tests.login(tests.id('member'));
select tests.eq((public.local_shop_page((select id from acd)))->>'verified', 'true', 'the badge is back once an admin approves the change');

-- Lists and pages never say who owns a shop: not even inside the logo's address.
select tests.login(null);
select tests.ok(not exists (select 1 from public.local_shops_list() x(j), jsonb_array_elements(j) e
                             where e->>'name' = 'Any Car Detail' and e->>'logo_url' like '%' || tests.id('other') || '%'),
  'a shop''s logo address doesn''t reveal the owner''s account id');
select tests.logout();

rollback;
