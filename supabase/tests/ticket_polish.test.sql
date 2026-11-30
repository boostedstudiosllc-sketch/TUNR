-- 152: meet timezones on tickets, wrong-meet at the gate, recap lookup.
begin;

select tests.user('host');
select tests.user('fan');
select tests.logout();
insert into public.events (id, title, created_by, start_at, end_at, location, timezone) values
  ('00000000-0000-0000-0000-0000000f5201', 'West Show', tests.id('host'), now() + interval '5 days', now() + interval '5 days 4 hours', 'Lot', 'America/Los_Angeles'),
  ('00000000-0000-0000-0000-0000000f5202', 'East Show', tests.id('host'), now() + interval '6 days', now() + interval '6 days 4 hours', 'Lot', 'America/New_York');
select tests.login(tests.id('host'));
create temp table tt as select (public.save_ticket_type('00000000-0000-0000-0000-0000000f5201', null, 'Spectator', 0))->>'id' as west,
                               (public.save_ticket_type('00000000-0000-0000-0000-0000000f5202', null, 'Spectator', 0))->>'id' as east;
grant select on tt to authenticated;
select tests.login(tests.id('fan'));
select public.start_ticket_order((select west::uuid from tt), 1);
select tests.eq((select x->>'timezone' from jsonb_array_elements(public.my_tickets()) x limit 1), 'America/Los_Angeles', 'tickets carry the meet''s timezone');
create temp table c as select x->>'code' as code from jsonb_array_elements(public.my_tickets()) x limit 1;
grant select on c to authenticated;
select tests.login(tests.id('host'));
select tests.eq((public.scan_ticket((select code from c), '00000000-0000-0000-0000-0000000f5202'))->>'status', 'wrong_meet', 'at another meet''s gate, it''s the wrong meet');
select tests.eq((public.scan_ticket((select code from c), '00000000-0000-0000-0000-0000000f5202'))->>'event_title', 'West Show', 'naming the meet it''s for');
select tests.eq((public.scan_ticket((select code from c), '00000000-0000-0000-0000-0000000f5201'))->>'status', 'ok', 'at its own gate it gets in (the wrong-meet scan didn''t use it up)');
select tests.eq((public.scan_ticket((select code from c)))->>'status', 'used', 'any of your meets, from a scanned link');
select tests.eq(public.meet_recap_day('00000000-0000-0000-0000-0000000f5201'), null, 'no recap yet');
select tests.login(null);
select tests.fails($$ select public.meet_recap_day('00000000-0000-0000-0000-0000000f5201') $$, 'permission denied', 'signed in only');
select tests.logout();

rollback;
