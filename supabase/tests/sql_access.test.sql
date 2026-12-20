-- SQL injection and database access (177_sql_access.sql): no function builds
-- SQL out of text, every security definer function pins its search_path,
-- every table has row-level security, the migration log can't be touched
-- through the API, and the helpers the rules use can't be called directly to
-- learn who blocked whom, who a host restricted, or who's in a private club.
begin;

-- ---------- the whole schema ----------
select tests.eq((select string_agg(c.relname, ', ') from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity), null::text,
  'every table in public has row-level security on');
select tests.eq((select string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname in ('public', 'tunr_private') and p.prosecdef
                    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')), null::text,
  'every security definer function pins its search_path');
select tests.eq((select string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname in ('public', 'tunr_private') and p.prolang = (select oid from pg_language where lanname = 'plpgsql')
                    and p.prosrc ~* '\mexecute\M'), null::text,
  'no function runs SQL built from text (EXECUTE), so caller input is never SQL');
select tests.eq((select string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.prosecdef
                    and p.proname in ('blocked_between', 'blocked_either_way', 'restricted_on_event', 'club_role')), null::text,
  'the API-facing block, restriction and club-role helpers are guarded wrappers, not open lookups');

-- ---------- the migration log ----------
select tests.user('sam');
select tests.login(null);
select tests.fails($$ select count(*) from public.schema_migrations $$, 'permission denied', 'a signed-out visitor can''t read the migration log');
select tests.fails($$ insert into public.schema_migrations (version) values ('999_skip_me.sql') $$, 'permission denied', 'a signed-out visitor can''t mark a migration as applied');
select tests.fails($$ delete from public.schema_migrations where true $$, 'permission denied', 'a signed-out visitor can''t wipe the migration log');
select tests.login(tests.id('sam'));
select tests.fails($$ insert into public.schema_migrations (version) values ('999_skip_me.sql') $$, 'permission denied', 'a member can''t mark a migration as applied');
select tests.logout();

-- ---------- blocks ----------
select tests.user('ana');
select tests.user('ben');
select tests.user('nosy');
insert into public.blocks (blocker_id, blocked_id) values (tests.id('ben'), tests.id('ana'));

select tests.login(null);
select tests.fails(format('select public.blocked_between(%L, %L)', tests.id('ana'), tests.id('ben')), 'not_allowed', 'a signed-out visitor can''t ask whether two people blocked each other');
select tests.fails(format('select public.blocked_either_way(%L, %L)', tests.id('ana'), tests.id('ben')), 'not_allowed', 'a signed-out visitor can''t ask it the other way either');
select tests.login(tests.id('nosy'));
select tests.fails(format('select public.blocked_between(%L, %L)', tests.id('ana'), tests.id('ben')), 'not_allowed', 'a member can''t ask about two other people''s blocks');
select tests.fails(format('select public.blocked_either_way(%L, %L)', tests.id('ana'), tests.id('ben')), 'not_allowed', 'nor with the other helper');
select tests.login(tests.id('ben'));
select tests.eq(public.blocked_either_way(tests.id('ben'), tests.id('ana')), true, 'the blocker still gets an answer about themselves');
select tests.blocked_by_rls(format('insert into public.user_follows (follower_id, followee_id) values (%L, %L)', tests.id('ben'), tests.id('ana')),
  'the follow rule still sees the block');
create temp table sqla_convoy as select public.start_convoy('Night run') as r;
grant select on sqla_convoy to authenticated, anon;
select tests.login(tests.id('nosy'));
select tests.eq((public.join_convoy((select r->>'code' from sqla_convoy)))->>'status', 'ok', 'nosy joins ben''s convoy');
select tests.eq((public.invite_to_convoy(tests.id('ana'), (select (r->>'id')::uuid from sqla_convoy)))->>'status', 'blocked',
  'functions that check a block between two other people (the leader and the invitee) still work');
select tests.logout();

-- ---------- restricted commenters ----------
select tests.user('host');
select tests.user('pest');
select tests.user('fan');
insert into public.events (id, title, host, start_at, created_by)
values ('17700000-0000-0000-0000-000000000001', 'Restrict test', 'host', now() + interval '2 days', tests.id('host'));
insert into public.restrictions (restricter_id, restricted_id) values (tests.id('host'), tests.id('pest'));
insert into public.comments (event_id, user_id, body) values ('17700000-0000-0000-0000-000000000001', tests.id('pest'), 'first');

select tests.login(tests.id('pest'));
select tests.fails(format('select public.restricted_on_event(%L, %L)', tests.id('pest'), '17700000-0000-0000-0000-000000000001'), 'not_allowed',
  'a restricted member can''t ask whether the host restricted them');
select tests.eq((select count(*) from public.comments where event_id = '17700000-0000-0000-0000-000000000001')::int, 1, 'they still see their own comment');
select tests.login(null);
select tests.fails(format('select public.restricted_on_event(%L, %L)', tests.id('pest'), '17700000-0000-0000-0000-000000000001'), 'not_allowed',
  'nor can a signed-out visitor');
select tests.login(tests.id('fan'));
select tests.eq((select count(*) from public.comments where event_id = '17700000-0000-0000-0000-000000000001')::int, 0, 'others still don''t see a restricted member''s comment');
select tests.login(tests.id('host'));
select tests.eq(public.restricted_on_event(tests.id('pest'), '17700000-0000-0000-0000-000000000001'), true, 'the host can still ask');
select tests.logout();

-- ---------- private clubs ----------
select tests.user('owner');
select tests.user('insider');
select tests.user('outsider');
insert into public.clubs (id, slug, name, visibility, created_by)
values ('17700000-0000-0000-0000-0000000000c1', 'quiet-club', 'Quiet Club', 'private', tests.id('owner')),
       ('17700000-0000-0000-0000-0000000000c2', 'open-club', 'Open Club', 'public', tests.id('owner'));
insert into public.club_members (club_id, user_id, role, status)
values ('17700000-0000-0000-0000-0000000000c1', tests.id('owner'), 'owner', 'member'),
       ('17700000-0000-0000-0000-0000000000c1', tests.id('insider'), 'member', 'member'),
       ('17700000-0000-0000-0000-0000000000c2', tests.id('owner'), 'owner', 'member'),
       ('17700000-0000-0000-0000-0000000000c2', tests.id('insider'), 'member', 'member')
on conflict (club_id, user_id) do update set role = excluded.role, status = excluded.status;

select tests.login(null);
select tests.eq(public.club_role('17700000-0000-0000-0000-0000000000c1', tests.id('insider')), null::text, 'a signed-out visitor can''t learn who''s in a private club');
select tests.login(tests.id('outsider'));
select tests.eq(public.club_role('17700000-0000-0000-0000-0000000000c1', tests.id('insider')), null::text, 'nor can a member who isn''t in it');
select tests.eq(public.club_role('17700000-0000-0000-0000-0000000000c2', tests.id('insider')), 'member', 'a public club''s members are public');
select tests.eq(public.club_role('17700000-0000-0000-0000-0000000000c1'), null::text, 'their own role (none) is theirs to see');
select tests.login(tests.id('insider'));
select tests.eq(public.club_role('17700000-0000-0000-0000-0000000000c1', tests.id('owner')), 'owner', 'club members see each other''s roles');
select tests.eq(public.club_role('17700000-0000-0000-0000-0000000000c1'), 'member', 'and their own');
select tests.ok((select count(*) > 0 and count(*) = count(role) from public.club_messages_with_author where club_id = '17700000-0000-0000-0000-0000000000c1'),
  'the club chat still shows each writer''s role');
select tests.login(tests.id('owner'));
select public.manage_club_member('17700000-0000-0000-0000-0000000000c1', tests.id('insider'), 'make_admin');
select tests.logout();
select tests.eq((select role from public.club_members where club_id = '17700000-0000-0000-0000-0000000000c1' and user_id = tests.id('insider')), 'admin',
  'club owners still manage members (the rules still read roles)');

rollback;
