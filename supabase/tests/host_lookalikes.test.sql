-- 180: a verified host's name can't be borrowed with invisible characters.
-- 012 already refused "TORQ" and " torq " for anyone but the verified host;
-- this checks every look-alike: any mix of case, any kind of space (tab,
-- non-breaking, ideographic, line break) and invisible characters (zero-width
-- space, soft hyphen, word joiner) around or inside the name. Names that read
-- differently ("torq2", "torqcrew") stay free.
begin;

select setseed(0.180);
select tests.user('torqhost');
select tests.user('copycat');
select tests.logout();
insert into public.verified_hosts (host, user_id) values ('Torq Crew', tests.id('torqhost'));

-- The key: what a reader sees, lower-cased.
select tests.eq(public.host_lookalike_key(e'  Torq\u00a0\u200bCrew\t\n'), 'torq crew', 'invisible characters dropped, every kind of space read as one space');
select tests.eq(public.host_lookalike_key(null), '', 'nothing is an empty key');
select tests.eq(public.host_lookalike_key('torqcrew'), 'torqcrew', 'a name without the space is a different name');

-- 300 random look-alikes of "Torq Crew".
create function pg_temp.pick(p text[]) returns text language sql volatile as $$ select p[1 + floor(random() * array_length(p, 1))::int] $$;
create temp table looks as
  select g,
    pg_temp.pick(array['', ' ', e'\t', e'\u00a0', e'\u3000', e'\n', e'\u200b', e'\ufeff', e'\u2007 '])
    || (select string_agg(case when random() < 0.5 then upper(ch) else lower(ch) end
                          || case when random() < 0.15 then pg_temp.pick(array[e'\u200b', e'\u00ad', e'\u2060', e'\u200d']) else '' end, '')
        from regexp_split_to_table('Torq', '') ch)
    || pg_temp.pick(array[' ', '  ', e'\u00a0', e'\t', e'\u2009', e'\u3000', e'\u202f'])
    || (select string_agg(case when random() < 0.5 then upper(ch) else lower(ch) end, '') from regexp_split_to_table('Crew', '') ch)
    || pg_temp.pick(array['', ' ', e'\t', e'\u00a0', e'\n', e'\u200b', e'\u3000'])
    as host
  from generate_series(1, 300) g;
grant select on looks to authenticated;

create temp table tried (host text, result text);
grant all on tried to authenticated;
create function pg_temp.post_as(p_host text) returns text language plpgsql as $$
begin
  insert into public.events (title, created_by, start_at, host, location) values ('Meet', auth.uid(), now() + interval '2 days', p_host, 'Lot');
  return 'posted';
exception when others then return sqlerrm;
end $$;

select tests.login(tests.id('copycat'));
insert into tried select host, pg_temp.post_as(host) from looks;
select tests.eq((select string_agg(to_json(host)::text || ' → ' || result, ', ') from (select * from tried where result <> 'host_reserved' limit 3) x),
  null, '300 random look-alikes of a verified host''s name: every one is refused (host_reserved)');
select tests.eq(pg_temp.post_as('Torq Crew 2'), 'posted', 'a different name is free');
select tests.eq(pg_temp.post_as('TorqCrew'), 'posted', 'so is one that reads differently');
select tests.logout();

-- The verified host can still post under any of them.
select tests.login(tests.id('torqhost'));
-- (Five of them: a member can only post a few meets an hour.)
select tests.eq((select string_agg(r, ', ') from (select pg_temp.post_as(host) as r from (select host from looks order by g limit 5) l) x where r <> 'posted'), null, 'the verified host posts under their own name however it''s typed');
select tests.ok((select verified from public.events where created_by = tests.id('torqhost') and host = 'Torq Crew' limit 1) is not false, 'and plainly typed, it''s still marked verified');
select tests.logout();

rollback;
