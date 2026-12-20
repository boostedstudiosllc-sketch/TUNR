-- Links other people tap have to be web links (http or https).
--
-- events.source_url is the "via Instagram" link on a meet. The member who
-- posts the meet types it (SubmitMeet's "Instagram post link"), nothing
-- checked it, and the meet page shows it as a link to everyone who opens the
-- meet. A javascript: link there runs inside TUNR for whoever taps it, with
-- their sign-in, so it could take over their account. 154 only covered the
-- admins' claim list. perks.url ("OPEN THE OFFER", shown to every member) had
-- no check either; only admins write it, but the same rule costs nothing.
--
-- The app also refuses anything but web links before it shows one
-- (src/lib/safeUrl.js), so old rows can't hurt anyone even before this runs.
--
-- Who can do what doesn't change: the existing policies still decide who
-- writes these columns; this only limits what the value can be, for every
-- writer (members, admins and the server).

create or replace function public.web_link_ok(p_url text)
returns boolean
language sql
immutable
set search_path = public
as $$
  -- A scheme of http or https, a host, and no spaces, quotes or angle
  -- brackets (nothing that could break out of an HTML attribute).
  select p_url is not null
     and char_length(p_url) <= 1000
     and p_url ~* '^https?://[^\s<>"/?#]+[^\s<>"]*$';
$$;

-- Old values: a bare "instagram.com/p/…" (which never worked as a link) gets
-- https:// in front; anything else that isn't a web link is cleared.
-- (auth.uid() is null here, so events_owner_guard leaves these writes alone.)
update public.events
   set source_url = 'https://' || btrim(source_url)
 where source_url is not null
   and not public.web_link_ok(source_url)
   and btrim(source_url) ~* '^[a-z0-9-]+(\.[a-z0-9-]+)+(/[^\s<>"]*)?$'
   and public.web_link_ok('https://' || btrim(source_url));
update public.events set source_url = btrim(source_url)
 where source_url is not null and not public.web_link_ok(source_url) and public.web_link_ok(btrim(source_url));
update public.events set source_url = null
 where source_url is not null and not public.web_link_ok(source_url);

update public.perks set url = btrim(url)
 where url is not null and not public.web_link_ok(url) and public.web_link_ok(btrim(url));
update public.perks set url = null
 where url is not null and not public.web_link_ok(url);

alter table public.events drop constraint if exists events_source_url_web_link;
alter table public.events
  add constraint events_source_url_web_link check (source_url is null or public.web_link_ok(source_url));

alter table public.perks drop constraint if exists perks_url_web_link;
alter table public.perks
  add constraint perks_url_web_link check (url is null or public.web_link_ok(url));
