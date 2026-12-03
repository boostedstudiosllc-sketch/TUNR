-- 156: correcting meets waiting in the found-meets queue.
begin;

select tests.user('member');
select tests.user('boss', true, true);
select tests.logout();
insert into public.found_meets (title, starts_local, location, details, source_url, status) values
  ('Corner Lot Meet', '2031-01-10T19:00', 'Old Lot, Atlanta, GA', 'Weekly meet.', 'https://example.com/a', 'new'),
  ('Corner Lot Meet', '2031-01-17T19:00', 'Old Lot, Atlanta, GA', 'Weekly meet.', 'https://example.com/a', 'added'),
  ('Repeat Meet', '2031-01-10T09:00', 'Lot', null, 'https://example.com/b', 'new');

select tests.eq(public.correct_found_meet('corner lot meet', '2031-01-10T19:00',
  '{"location": "New Lot, 1 Main St, Atlanta, GA", "ends_local": "2031-01-10T22:00", "note": "Venue confirmed."}'), 1, 'a waiting meet is corrected (title in any case)');
select tests.eq((select location from public.found_meets where starts_local = '2031-01-10T19:00'), 'New Lot, 1 Main St, Atlanta, GA', 'its place');
select tests.eq((select ends_local from public.found_meets where starts_local = '2031-01-10T19:00'), '2031-01-10T22:00', 'its end time');
select tests.eq((select details from public.found_meets where starts_local = '2031-01-10T19:00'), E'Weekly meet.\n\nUpdate: Venue confirmed.', 'and a note added to the details');
select tests.eq(public.correct_found_meet('Corner Lot Meet', '2031-01-17T19:00', '{"location": "Elsewhere"}'), 0, 'a meet already decided isn''t touched');
select tests.eq(public.correct_found_meet('Repeat Meet', '2031-01-10T09:00', '{"dismiss": true}'), 1, 'a repeat can be set aside');
select tests.eq((select status from public.found_meets where title = 'Repeat Meet'), 'dismissed', 'dismissed');
select tests.eq(public.correct_found_meet('Nope', '2031-01-10T09:00', '{"location": "x"}'), 0, 'nothing matched, nothing changed');

select tests.login(tests.id('boss'));
select tests.fails($$ select public.correct_found_meet('Corner Lot Meet', '2031-01-10T19:00', '{"dismiss": true}') $$, 'permission denied', 'not even admins from the app (database owner only)');
select tests.login(tests.id('member'));
select tests.fails($$ select public.correct_found_meet('Corner Lot Meet', '2031-01-10T19:00', '{"dismiss": true}') $$, 'permission denied', 'members can''t');
select tests.logout();

rollback;
