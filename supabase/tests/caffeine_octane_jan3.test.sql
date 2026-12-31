-- 182 and 183: the Jan 3 special displays land on the existing Caffeine & Octane meet,
-- once, and nothing else changes. The live row only exists in production, so
-- this runs the same statement against a stand-in with that id.
begin;

select tests.logout();
delete from public.events where id = 'ab580236-c177-4e51-b2a8-c926363bf1e6';
insert into public.events (id, title, created_by, start_at, description, flyer_url)
values ('ab580236-c177-4e51-b2a8-c926363bf1e6', 'Caffeine & Octane ATL', null, now() + interval '4 days',
        'America''s largest monthly car show.', 'https://tunr-gules.vercel.app/flyers/caffeine-octane-chevy-trucks-jan3.jpg');
insert into public.events (id, title, created_by, start_at, description)
values ('00000000-0000-0000-0000-0000000000b2', 'Some Other Meet', null, now() + interval '4 days', 'Untouched.');

create temp table before_count as select count(*)::int as n from public.events;

-- The migration's statement, twice: the second run must not repeat the line.
do $$ begin
  for i in 1..2 loop
    update public.events
       set description = description || E'\n\nSun Jan 3, 2027: special displays of Classic JDM and Chevy Trucks (flyers above).'
     where id = 'ab580236-c177-4e51-b2a8-c926363bf1e6'
       and description is not null
       and position('Classic JDM and Chevy Trucks' in description) = 0;
    -- 183
    update public.events
       set description = description || E'\n\nAlso on Jan 3: DDATL Exotics'' Classic Supercar Collection (Ferrari F40, Lamborghini Countach and dozens of exotics), and a Butler Tire vendor booth.'
     where id = 'ab580236-c177-4e51-b2a8-c926363bf1e6'
       and description is not null
       and position('Classic Supercar Collection' in description) = 0;
  end loop;
end $$;

select tests.eq((select description from public.events where id = 'ab580236-c177-4e51-b2a8-c926363bf1e6'),
  E'America''s largest monthly car show.\n\nSun Jan 3, 2027: special displays of Classic JDM and Chevy Trucks (flyers above).'
  || E'\n\nAlso on Jan 3: DDATL Exotics'' Classic Supercar Collection (Ferrari F40, Lamborghini Countach and dozens of exotics), and a Butler Tire vendor booth.',
  'both detail updates are added to the existing meet''s description, once each, in order');
select tests.eq((select flyer_url from public.events where id = 'ab580236-c177-4e51-b2a8-c926363bf1e6'),
  'https://tunr-gules.vercel.app/flyers/caffeine-octane-chevy-trucks-jan3.jpg', 'its flyer stays');
select tests.eq((select count(*)::int from public.events), (select n from before_count), 'no second event is made');
select tests.eq((select description from public.events where id = '00000000-0000-0000-0000-0000000000b2'), 'Untouched.', 'other meets are left alone');

-- Members still can't change it themselves.
select tests.user('member');
select tests.login(tests.id('member'));
update public.events set description = 'hijacked' where id = 'ab580236-c177-4e51-b2a8-c926363bf1e6';
select tests.logout();
select tests.ok((select description <> 'hijacked' from public.events where id = 'ab580236-c177-4e51-b2a8-c926363bf1e6'),
  'a member can''t rewrite a meet they don''t host');

rollback;
