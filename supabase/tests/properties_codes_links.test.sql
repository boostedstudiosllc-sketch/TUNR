-- Randomized checks for the database's pure rules: secret codes (178), web
-- links (176), backup email addresses (164), meet pictures (175), host
-- handles (154) and analytics names (178). Each loops over many random
-- inputs (setseed makes the random() ones the same every run; codes come from
-- gen_random_uuid, which no seed controls) and reports the first few that
-- break the rule. docs/BUG_INVENTORY.md lists the bugs these guard.
begin;

select setseed(0.20261220);

-- A random string from pieces that tend to break rules.
create function pg_temp.pieces(p_list text[], p_max int) returns text language sql volatile as $$
  select coalesce(string_agg(p_list[1 + floor(random() * array_length(p_list, 1))::int], ''), '')
  from generate_series(1, floor(random() * (p_max + 1))::int);
$$;

-- ============ 178: secret codes ============
-- Any length 1-64: exactly that long, only from the alphabet (no 0/O, 1/I/L).
create temp table codes as
  select len, public.random_code(len) as c
  from (select 1 + floor(random() * 64)::int as len from generate_series(1, 2000)) s;
select tests.eq((select string_agg(len || ':' || c, ', ') from (select * from codes where length(c) <> len or c !~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]+$' limit 3) x),
  null, '2,000 random codes: the asked-for length, no look-alike letters');
select tests.eq((select count(*)::int from codes where len >= 8 group by c having count(*) > 1 limit 1), null, 'no code of 8+ characters came out twice');

-- Any alphabet of 2-256 characters: only its characters.
create temp table alpha as
  select g, (select string_agg(ch, '') from (select distinct chr(33 + floor(random() * 400)::int) as ch from generate_series(1, 2 + floor(random() * 120)::int)) d) as a
  from generate_series(1, 200) g;
create temp table alpha_codes as select a, public.random_code(1 + floor(random() * 64)::int, a) as c from alpha where length(a) >= 2;
select tests.eq((select string_agg(a || ' → ' || c, ', ') from (select * from alpha_codes where translate(c, a, '') <> '' limit 3) x),
  null, '200 random alphabets: every code uses only its own alphabet');

-- No letter likelier than another: with 200 letters, 256 % 200 = 56 would be
-- twice as likely without rejection sampling.
create temp table wide as select (select string_agg(chr(256 + g), '' order by g) from generate_series(0, 199) g) as a;
create temp table wide_chars as
  select ch, count(*)::numeric as n
  from (select regexp_split_to_table(public.random_code(64, (select a from wide)), '') as ch from generate_series(1, 400)) s group by ch;
select tests.eq((select count(*)::int from wide_chars), 200, 'every one of 200 letters turns up');
select tests.ok((select avg(n) filter (where ascii(ch) - 256 < 56) / avg(n) filter (where ascii(ch) - 256 >= 56) from wide_chars) between 0.85 and 1.15,
  'the first 56 letters of a 200-letter alphabet are no likelier than the rest (rejection sampling)');
-- The default alphabet: 25,600 letters, each within 20% of its share.
create temp table default_chars as
  select ch, count(*) as n from (select regexp_split_to_table(public.random_code(64), '') as ch from generate_series(1, 400)) s group by ch;
select tests.eq((select count(*)::int from default_chars), 31, 'all 31 letters of the default alphabet turn up');
select tests.ok((select bool_and(abs(n - 25600 / 31.0) < 0.2 * 25600 / 31.0) from default_chars), 'each default letter within 20% of its fair share');

-- Bad requests always refused, never a short or empty code.
create temp table bad_req as
  select case when random() < 0.5 then (array[0, -1, 65, 1000, null])[1 + floor(random() * 5)::int] else 6 end as len,
         case when random() < 0.5 then (array['', 'A', repeat('x', 257)])[1 + floor(random() * 3)::int] else 'ABC' end as a
  from generate_series(1, 60);
create function pg_temp.code_or_error(p_len int, p_a text) returns text language plpgsql as $$
begin
  return public.random_code(p_len, p_a);
exception when others then return 'ERR:' || sqlerrm;
end $$;
select tests.eq((select string_agg(coalesce(len::text, 'null') || '/' || length(a) || ' → ' || r, ', ') from (
    select len, a, pg_temp.code_or_error(len, a) as r from bad_req
    where len is null or len < 1 or len > 64 or length(a) < 2 or length(a) > 256) x
  where r <> 'ERR:bad_code_request'), null, 'a bad length or alphabet is always bad_code_request');

-- Each kind of code has its shape.
select tests.ok((select bool_and(public.gen_event_passcode() ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$'
                             and public.gen_invite_code() ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$'
                             and public.gen_verification_code() ~ '^TUNR-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$')
                 from generate_series(1, 300)), 'passcodes, invite codes and verification codes always have their shape');

-- ============ 176: web links ============
create temp table links as
  select pg_temp.pieces(array['javascript:', 'JaVaScRiPt:', ' javascript:', 'data:', 'vbscript:', 'mailto:', 'http://', 'https://', 'HTTPS://', '//',
                              'evil.example', 'www.instagram.com', 'localhost', 'x', ':8080', '/', '/p/abc', '?a=1', '#x', ' ', e'\t', e'\n',
                              '<', '>', '"', '''', '\', 'alert(1)', '%0a', '&colon;', 'é', chr(160)], 7) as u
  from generate_series(1, 3000);
select tests.eq((select string_agg(to_json(u)::text, ', ') from (select u from links where public.web_link_ok(u)
    and not (u ~* '^https?://[^/?#]' and u !~ '[\s<>"]' and char_length(u) <= 1000) limit 3) x),
  null, '3,000 random strings: a web link it accepts is http(s) with a host and nothing that breaks out of an attribute');
select tests.eq((select string_agg(to_json(u)::text, ', ') from (select u from links where public.web_link_ok(u) and u !~* '^https?://' limit 3) x),
  null, 'never a javascript:, data: or other non-web scheme, in any case');
select tests.ok((select count(*) from links where public.web_link_ok(u)) > 20, 'and plenty of real links did pass (the check isn''t just refusing everything)');

-- ============ 164: backup email addresses ============
-- (backup_email_shape_ok is server-only; the test runs as the owner.)
create temp table addrs as
  select case when random() < 0.5 then (array['ana', 'Ana.B', 'x+tag', 'o''neil', 'a_b-c%d'])[1 + floor(random() * 5)::int]
              else pg_temp.pieces(array['ana', 'x+tag', '<', '"', ' ', ',', '(', 'é', 'а', ';', ':', e'\n'], 3) end
      || (array['@', '@', '@', '', '@@', ' <@'])[1 + floor(random() * 6)::int]
      || case when random() < 0.5 then (array['gmail.com', 'evil.co', 'mail.example.org', 'x-y.io'])[1 + floor(random() * 4)::int]
              else pg_temp.pieces(array['gmail', '.com', '-', '>', ';', ' ', ':', 'é', '..', e'\n', 'x', '"'], 4) end as e
  from generate_series(1, 3000);
select tests.eq((select string_agg(to_json(e)::text, ', ') from (select e from addrs where public.backup_email_shape_ok(e)
    and not (e ~ '^[A-Za-z0-9._%+''-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$' and e !~ '[<>,;"() :\n]' and e ~ '^[\x21-\x7e]+$') limit 3) x),
  null, '3,000 random addresses: only a plain address (one @, a dotted domain, no display name, list, quote or look-alike letter) is accepted');
select tests.ok((select count(*) from addrs where public.backup_email_shape_ok(e)) > 200, 'and plain addresses did pass');

-- ============ 175: meet pictures stored on TUNR ============
create temp table pics as
  select (array['https://abcdefghijklmnopqrst.supabase.co', 'https://evil.example', 'http://localhost:54321', 'http://127.0.0.1:54321', 'https://short.supabase.co',
                'https://abcdefghijklmnopqrst.supabase.co.evil.example', 'http://abcdefghijklmnopqrst.supabase.co', 'https://tunr-gules.vercel.app'])[1 + floor(random() * 8)::int] as origin,
         (array['/storage/v1/object/public/event-photos/', '/storage/v1/object/public/avatars/', '/storage/v1/object/public/event-photos-x/', '/flyers/', '/storage/v1/object/sign/event-photos/'])[1 + floor(random() * 5)::int] as path,
         (array['u1/a.jpg', 'u1/b_c-1.webp', 'a.jpg', '../x.jpg', 'u1/a.jpg?track=1', 'u1/a b.jpg', 'some-flyer.jpg', 'Some_Flyer.jpg', 'u1/', 'x.png#f'])[1 + floor(random() * 10)::int] as file
  from generate_series(1, 2000);
create temp table pic_want as select origin || path || file as url,
  ((origin ~ '^(https://[a-z0-9]{20}\.supabase\.co|http://(127\.0\.0\.1|localhost):[0-9]+)$' and path = '/storage/v1/object/public/event-photos/' and file ~ '^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$' and file !~ '\.\.')
   or (origin = 'https://tunr-gules.vercel.app' and path = '/flyers/' and file ~ '^[a-z0-9-]+\.jpg$')) as want
  from pics;
select tests.eq((select string_agg(url || ' (expected ' || want || ')', ', ') from (select * from pic_want where public.event_photo_ok(url) is distinct from want limit 3) x),
  null, '2,000 random addresses: a meet picture is accepted exactly when it''s an event-photos upload or one of TUNR''s saved flyers');

-- ============ 154: host handles ============
create temp table handles as
  select h, (array['', ' ', '  ', '@', ' @', '@ '])[1 + floor(random() * 6)::int] || (select string_agg(case when random() < 0.5 then upper(ch) else lower(ch) end, '') from regexp_split_to_table(h, '') ch)
            || (array['', ' ', '   '])[1 + floor(random() * 3)::int] as typed
  from (select (array['some.crew', 'locals_and_legends', 'torq', 'ga.meets', 'a'])[1 + floor(random() * 5)::int] as h from generate_series(1, 1000)) s;
select tests.eq((select string_agg(to_json(typed)::text || ' → ' || public.meet_host_key(typed), ', ') from (select * from handles where public.meet_host_key(typed) <> h limit 3) x),
  null, '1,000 ways of writing a handle ("@Some.Crew ", "SOME.CREW"): all the same key');
select tests.ok((select bool_and(public.meet_host_key(public.meet_host_key(typed)) = public.meet_host_key(typed)) from handles), 'the key of a key is itself');

-- ============ 178: analytics names ============
select tests.user('counter');
select tests.login(tests.id('counter'));
create temp table names (n text, ok boolean);
grant all on names to authenticated;
do $$
declare v text;
begin
  for i in 1..150 loop
    v := pg_temp.pieces(array['meet_open', 'tap', '_', 'A', '-', ' ', '1', 'é', '<', repeat('x', 30), ';'], 4);
    begin
      insert into public.analytics_events (name, props) values (v, '{}');
      insert into names values (v, true);
    exception when others then
      insert into names values (v, false);
    end;
  end loop;
end $$;
select tests.eq((select string_agg(to_json(n)::text, ', ') from (select n from names where ok and n !~ '^[a-z0-9_]{1,60}$' limit 3) x),
  null, '150 random event names: only short snake_case names are stored');
select tests.ok((select count(*) from names where ok) > 5 and (select count(*) from names where not ok) > 5, 'both good and bad names were tried');
select tests.eq((select count(*)::int from public.analytics_events where user_id is distinct from tests.id('counter')), 0, 'and every one is pinned on the caller');
select tests.logout();

rollback;
