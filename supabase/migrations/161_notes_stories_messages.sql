-- 161: Instagram-style notes, stories and direct messages.
--
--   social_settings   who sees your note and stories (everyone | followers |
--                     mutuals), and where messages land (IG's message controls:
--                     followers → chats or requests; everyone else → requests
--                     or not at all). People you follow always reach your chats.
--   profile_notes     one short note (60 characters) on your profile, 24 hours.
--   stories           photos for 24 hours (private 'stories' bucket), with
--                     who saw them (story_views, only the poster sees the list).
--   dm_threads        one chat per pair of people; a request until accepted.
--   dm_messages       the chat. Written only through send_dm().
--
-- Blocks hide everything both ways. Reports: notes, stories and messages join
-- community_reports; a message can only be reported by the person it was sent
-- to (report_dm), so nobody (admins included) can pull up other people's DMs.

-- ============ SETTINGS ============
create table if not exists public.social_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  audience text not null default 'everyone' check (audience in ('everyone', 'followers', 'mutuals')),
  dm_followers text not null default 'requests' check (dm_followers in ('chats', 'requests')),
  dm_others text not null default 'requests' check (dm_others in ('requests', 'none')),
  updated_at timestamptz not null default now()
);
alter table public.social_settings enable row level security;

drop policy if exists "people read their own social settings" on public.social_settings;
create policy "people read their own social settings" on public.social_settings for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "people create their own social settings" on public.social_settings;
create policy "people create their own social settings" on public.social_settings for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "people change their own social settings" on public.social_settings;
create policy "people change their own social settings" on public.social_settings for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Can the signed-in person see this person's note and stories?
create or replace function public.can_see_social(p_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_owner is null or auth.uid() is null then false
    when p_owner = auth.uid() then true
    when public.blocked_between(p_owner, auth.uid()) then false
    else case coalesce((select s.audience from public.social_settings s where s.user_id = p_owner), 'everyone')
      when 'everyone' then true
      when 'followers' then exists (select 1 from public.user_follows f where f.follower_id = auth.uid() and f.followee_id = p_owner)
      else exists (select 1 from public.user_follows f where f.follower_id = auth.uid() and f.followee_id = p_owner)
       and exists (select 1 from public.user_follows f where f.follower_id = p_owner and f.followee_id = auth.uid())
    end
  end;
$$;
revoke execute on function public.can_see_social(uuid) from public, anon;
grant execute on function public.can_see_social(uuid) to authenticated;

-- ============ NOTES ============
create table if not exists public.profile_notes (
  user_id uuid primary key references auth.users (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 60),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours'
);
alter table public.profile_notes enable row level security;

drop policy if exists "notes follow their owner's audience" on public.profile_notes;
create policy "notes follow their owner's audience" on public.profile_notes for select to authenticated
  using (user_id = auth.uid() or (expires_at > now() and public.can_see_social(user_id)));
drop policy if exists "people take down their own note" on public.profile_notes;
create policy "people take down their own note" on public.profile_notes for delete to authenticated
  using (user_id = auth.uid());

-- Set (or replace) your note for the next 24 hours. → ok | not_signed_in |
-- unconfirmed | bad_note
create or replace function public.set_profile_note(p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
begin
  if auth.uid() is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  if not public.email_confirmed(auth.uid()) then
    return jsonb_build_object('status', 'unconfirmed');
  end if;
  if char_length(v_body) not between 1 and 60 then
    return jsonb_build_object('status', 'bad_note');
  end if;
  insert into public.profile_notes (user_id, body, created_at, expires_at)
  values (auth.uid(), v_body, now(), now() + interval '24 hours')
  on conflict (user_id) do update set body = excluded.body, created_at = excluded.created_at, expires_at = excluded.expires_at;
  return jsonb_build_object('status', 'ok', 'note', (select to_jsonb(n) from public.profile_notes n where n.user_id = auth.uid()));
end;
$$;
revoke execute on function public.set_profile_note(text) from public, anon;
grant execute on function public.set_profile_note(text) to authenticated;

-- ============ STORIES ============
create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  photo_path text not null check (char_length(photo_path) <= 200),
  caption text check (caption is null or char_length(caption) <= 120),
  event_id uuid references public.events (id) on delete set null,
  hidden boolean not null default false, -- taken down after a report
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours'
);
create index if not exists stories_user_idx on public.stories (user_id, created_at);
create index if not exists stories_expires_idx on public.stories (expires_at);
alter table public.stories enable row level security;

drop policy if exists "stories follow their owner's audience" on public.stories;
create policy "stories follow their owner's audience" on public.stories for select to authenticated
  using (user_id = auth.uid() or (expires_at > now() and not hidden and public.can_see_social(user_id)));
drop policy if exists "people delete their own stories" on public.stories;
create policy "people delete their own stories" on public.stories for delete to authenticated
  using (user_id = auth.uid());

create table if not exists public.story_views (
  story_id uuid not null references public.stories (id) on delete cascade,
  viewer_id uuid not null references auth.users (id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (story_id, viewer_id)
);
alter table public.story_views enable row level security;
drop policy if exists "viewers see their own views, posters see who looked" on public.story_views;
create policy "viewers see their own views, posters see who looked" on public.story_views for select to authenticated
  using (viewer_id = auth.uid() or exists (select 1 from public.stories s where s.id = story_id and s.user_id = auth.uid()));

-- Photos live in a private bucket; a photo can be opened only by someone who
-- can see its story (signed links), or by the person who posted it.
do $$
begin
  if to_regclass('storage.buckets') is null then
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('stories', 'stories', false, 4194304, array['image/jpeg', 'image/webp'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  drop policy if exists "people upload their story photos" on storage.objects;
  create policy "people upload their story photos" on storage.objects for insert to authenticated
    with check (bucket_id = 'stories' and (storage.foldername(name))[1] = auth.uid()::text);
  drop policy if exists "story photos follow the story" on storage.objects;
  create policy "story photos follow the story" on storage.objects for select to authenticated
    using (bucket_id = 'stories' and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (select 1 from public.stories s where s.photo_path = name and s.expires_at > now() and not s.hidden and public.can_see_social(s.user_id))
    ));
  drop policy if exists "people delete their story photos" on storage.objects;
  create policy "people delete their story photos" on storage.objects for delete to authenticated
    using (bucket_id = 'stories' and (storage.foldername(name))[1] = auth.uid()::text);
end;
$$;

-- Post a story from a photo already uploaded to stories/<you>/<name>.
-- → ok | not_signed_in | unconfirmed | bad_photo | bad_caption | bad_meet | rate_limited
create or replace function public.post_story(p_path text, p_caption text default null, p_event uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caption text := nullif(btrim(coalesce(p_caption, '')), '');
  v_id uuid;
begin
  if auth.uid() is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  if not public.email_confirmed(auth.uid()) then
    return jsonb_build_object('status', 'unconfirmed');
  end if;
  if p_path is null or p_path !~ ('^' || auth.uid()::text || '/[A-Za-z0-9_-]{8,64}\.(jpg|webp)$') then
    return jsonb_build_object('status', 'bad_photo');
  end if;
  if to_regclass('storage.objects') is not null
     and not exists (select 1 from storage.objects o where o.bucket_id = 'stories' and o.name = p_path) then
    return jsonb_build_object('status', 'bad_photo');
  end if;
  if exists (select 1 from public.stories s where s.photo_path = p_path) then
    return jsonb_build_object('status', 'bad_photo');
  end if;
  if v_caption is not null and char_length(v_caption) > 120 then
    return jsonb_build_object('status', 'bad_caption');
  end if;
  if p_event is not null and not exists (select 1 from public.events e where e.id = p_event) then
    return jsonb_build_object('status', 'bad_meet');
  end if;
  if (select count(*) from public.stories s where s.user_id = auth.uid() and s.created_at > now() - interval '24 hours') >= 15 then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  insert into public.stories (user_id, photo_path, caption, event_id)
  values (auth.uid(), p_path, v_caption, p_event)
  returning id into v_id;
  return jsonb_build_object('status', 'ok', 'id', v_id);
end;
$$;
revoke execute on function public.post_story(text, text, uuid) from public, anon;
grant execute on function public.post_story(text, text, uuid) to authenticated;

-- Someone's live stories, oldest first, with whether you've seen each.
create or replace function public.user_stories(p_user uuid)
returns table (id uuid, photo_path text, caption text, event_id uuid, event_title text, created_at timestamptz, expires_at timestamptz, seen boolean, views int)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.photo_path, s.caption, s.event_id, e.title, s.created_at, s.expires_at,
         exists (select 1 from public.story_views v where v.story_id = s.id and v.viewer_id = auth.uid()),
         case when s.user_id = auth.uid() then (select count(*)::int from public.story_views v where v.story_id = s.id) end
  from public.stories s
  left join public.events e on e.id = s.event_id
  where s.user_id = p_user and s.expires_at > now() and not s.hidden and public.can_see_social(s.user_id)
  order by s.created_at;
$$;
revoke execute on function public.user_stories(uuid) from public, anon;
grant execute on function public.user_stories(uuid) to authenticated;

-- Mark a story seen (not your own). Quietly does nothing if you can't see it.
create or replace function public.mark_story_seen(p_story uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return;
  end if;
  insert into public.story_views (story_id, viewer_id)
  select s.id, auth.uid() from public.stories s
   where s.id = p_story and s.user_id <> auth.uid() and s.expires_at > now() and not s.hidden and public.can_see_social(s.user_id)
  on conflict do nothing;
end;
$$;
revoke execute on function public.mark_story_seen(uuid) from public, anon;
grant execute on function public.mark_story_seen(uuid) to authenticated;

-- Who saw your story (yours only), newest first.
create or replace function public.story_viewers(p_story uuid)
returns table (user_id uuid, username text, avatar_url text, viewed_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select v.viewer_id, p.username, p.avatar_url, v.viewed_at
  from public.story_views v
  join public.stories s on s.id = v.story_id and s.user_id = auth.uid()
  left join public.profiles p on p.id = v.viewer_id
  where v.story_id = p_story
  order by v.viewed_at desc
  limit 500;
$$;
revoke execute on function public.story_viewers(uuid) from public, anon;
grant execute on function public.story_viewers(uuid) to authenticated;

-- The row of circles: you first, then people you follow with a live story or
-- note (unseen stories first). If that's thin, public stories from others fill
-- it so a new member's row isn't empty.
create or replace function public.social_tray()
returns table (user_id uuid, username text, avatar_url text, note text, stories int, unseen int, latest_at timestamptz, is_me boolean, following boolean)
language sql
stable
security definer
set search_path = public
as $$
  with people as (
    select auth.uid() as uid, true as following
    union
    select f.followee_id, true from public.user_follows f where f.follower_id = auth.uid()
    union
    select s.user_id, false from public.stories s
     where s.expires_at > now() and not s.hidden and s.user_id <> auth.uid()
       and not exists (select 1 from public.user_follows f where f.follower_id = auth.uid() and f.followee_id = s.user_id)
       and coalesce((select ss.audience from public.social_settings ss where ss.user_id = s.user_id), 'everyone') = 'everyone'
  ),
  rows as (
    select p.uid,
           bool_or(p.following) as following,
           (select n.body from public.profile_notes n where n.user_id = p.uid and n.expires_at > now()) as note,
           (select count(*)::int from public.stories s where s.user_id = p.uid and s.expires_at > now() and not s.hidden) as stories,
           (select count(*)::int from public.stories s where s.user_id = p.uid and s.expires_at > now() and not s.hidden
              and not exists (select 1 from public.story_views v where v.story_id = s.id and v.viewer_id = auth.uid())) as unseen,
           greatest((select max(s.created_at) from public.stories s where s.user_id = p.uid and s.expires_at > now() and not s.hidden),
                    (select n.created_at from public.profile_notes n where n.user_id = p.uid and n.expires_at > now())) as latest_at
    from people p
    where p.uid is not null and public.can_see_social(p.uid)
    group by p.uid
  )
  select r.uid, pr.username, pr.avatar_url, r.note, r.stories, case when r.uid = auth.uid() then 0 else r.unseen end, r.latest_at, r.uid = auth.uid(), r.following
  from rows r
  left join public.profiles pr on pr.id = r.uid
  where r.uid = auth.uid() or r.stories > 0 or (r.note is not null and r.following)
  order by r.uid = auth.uid() desc, (r.unseen > 0) desc, r.following desc, r.latest_at desc nulls last
  limit 40;
$$;
revoke execute on function public.social_tray() from public, anon;
grant execute on function public.social_tray() to authenticated;

-- ============ DIRECT MESSAGES ============
create table if not exists public.dm_threads (
  id uuid primary key default gen_random_uuid(),
  a uuid not null references auth.users (id) on delete cascade, -- the two people, a < b
  b uuid not null references auth.users (id) on delete cascade,
  started_by uuid not null references auth.users (id) on delete cascade,
  accepted boolean not null default false, -- false: a request waiting on the other person
  declined_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  a_read_at timestamptz,
  b_read_at timestamptz,
  a_cleared_at timestamptz, -- "delete chat": hides what came before, for that person only
  b_cleared_at timestamptz,
  constraint dm_threads_pair check (a < b),
  constraint dm_threads_starter check (started_by in (a, b)),
  unique (a, b)
);
create index if not exists dm_threads_a_idx on public.dm_threads (a, last_at desc);
create index if not exists dm_threads_b_idx on public.dm_threads (b, last_at desc);
alter table public.dm_threads enable row level security;
drop policy if exists "people see their own chats" on public.dm_threads;
create policy "people see their own chats" on public.dm_threads for select to authenticated
  using (auth.uid() in (a, b));

create table if not exists public.dm_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.dm_threads (id) on delete cascade,
  sender_id uuid not null references auth.users (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  story_id uuid references public.stories (id) on delete set null, -- a reply to this story
  removed boolean not null default false, -- taken down after a report
  created_at timestamptz not null default now()
);
create index if not exists dm_messages_thread_idx on public.dm_messages (thread_id, created_at desc);
create index if not exists dm_messages_sender_idx on public.dm_messages (sender_id, created_at desc);
alter table public.dm_messages enable row level security;
drop policy if exists "people read messages in their chats" on public.dm_messages;
create policy "people read messages in their chats" on public.dm_messages for select to authenticated
  using (exists (select 1 from public.dm_threads t where t.id = thread_id and auth.uid() in (t.a, t.b)));

-- Swear words starred out, as everywhere else people type.
do $$
begin
  if to_regprocedure('public.clean_columns()') is not null then
    drop trigger if exists clean_text on public.dm_messages;
    create trigger clean_text before insert or update of body on public.dm_messages
      for each row execute function public.clean_columns('body');
    drop trigger if exists clean_text on public.profile_notes;
    create trigger clean_text before insert or update of body on public.profile_notes
      for each row execute function public.clean_columns('body');
    drop trigger if exists clean_text on public.stories;
    create trigger clean_text before insert or update of caption on public.stories
      for each row execute function public.clean_columns('caption');
  end if;
end;
$$;

-- New chats arrive live.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'dm_messages') then
    alter publication supabase_realtime add table public.dm_messages;
  end if;
end;
$$;

-- Could you message this person, and where would it land?
-- → chat | request | not_accepting | self | not_signed_in
create or replace function public.dm_can_message(p_user uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  t public.dm_threads;
  s public.social_settings;
begin
  if auth.uid() is null then
    return 'not_signed_in';
  end if;
  if p_user = auth.uid() then
    return 'self';
  end if;
  if p_user is null or public.blocked_between(p_user, auth.uid()) then
    return 'not_accepting';
  end if;
  select * into t from public.dm_threads where a = least(p_user, auth.uid()) and b = greatest(p_user, auth.uid());
  if t.id is not null then
    if t.declined_by = p_user then
      return 'not_accepting';
    end if;
    return case when t.accepted or t.started_by = p_user then 'chat' else 'request' end;
  end if;
  -- People they follow always reach their chats.
  if exists (select 1 from public.user_follows f where f.follower_id = p_user and f.followee_id = auth.uid()) then
    return 'chat';
  end if;
  select * into s from public.social_settings where user_id = p_user;
  if exists (select 1 from public.user_follows f where f.follower_id = auth.uid() and f.followee_id = p_user) then
    return case when coalesce(s.dm_followers, 'requests') = 'chats' then 'chat' else 'request' end;
  end if;
  return case when coalesce(s.dm_others, 'requests') = 'none' then 'not_accepting' else 'request' end;
end;
$$;
revoke execute on function public.dm_can_message(uuid) from public, anon;
grant execute on function public.dm_can_message(uuid) to authenticated;
-- A note for one person (profile pages): null when there's none you can see.
create or replace function public.person_social(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'note', (select n.body from public.profile_notes n where n.user_id = p_user and n.expires_at > now() and public.can_see_social(p_user)),
    'stories', (select count(*)::int from public.stories s where s.user_id = p_user and s.expires_at > now() and not s.hidden and public.can_see_social(p_user)),
    'unseen', (select count(*)::int from public.stories s where s.user_id = p_user and s.expires_at > now() and not s.hidden and public.can_see_social(p_user)
                and s.user_id <> auth.uid()
                and not exists (select 1 from public.story_views v where v.story_id = s.id and v.viewer_id = auth.uid())),
    'message', public.dm_can_message(p_user)
  );
$$;
revoke execute on function public.person_social(uuid) from public, anon;
grant execute on function public.person_social(uuid) to authenticated;

-- Send a message (and start the chat if it's the first).
-- → ok | not_signed_in | unconfirmed | bad_request | not_found | not_accepting
--   | wait_for_accept (3 messages in an unanswered request) | bad_story | rate_limited
create or replace function public.send_dm(p_to uuid, p_body text, p_story uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''));
  v_where text;
  t public.dm_threads;
  m public.dm_messages;
  v_name text;
begin
  if v_me is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;
  if not public.email_confirmed(v_me) then
    return jsonb_build_object('status', 'unconfirmed');
  end if;
  if p_to is null or p_to = v_me or char_length(v_body) not between 1 and 1000 then
    return jsonb_build_object('status', 'bad_request');
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_to) then
    return jsonb_build_object('status', 'not_found');
  end if;
  if (select count(*) from public.dm_messages x where x.sender_id = v_me and x.created_at > now() - interval '1 minute') >= 20 then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  if p_story is not null and not exists (
    select 1 from public.stories s where s.id = p_story and s.user_id = p_to and s.expires_at > now() and not s.hidden and public.can_see_social(p_to)
  ) then
    return jsonb_build_object('status', 'bad_story');
  end if;

  v_where := public.dm_can_message(p_to);
  if v_where = 'not_accepting' then
    return jsonb_build_object('status', 'not_accepting');
  end if;

  select * into t from public.dm_threads where a = least(p_to, v_me) and b = greatest(p_to, v_me) for update;
  if t.id is null then
    if (select count(*) from public.dm_threads x where x.started_by = v_me and x.created_at > now() - interval '24 hours') >= 20 then
      return jsonb_build_object('status', 'rate_limited');
    end if;
    insert into public.dm_threads (a, b, started_by, accepted)
    values (least(p_to, v_me), greatest(p_to, v_me), v_me, v_where = 'chat')
    returning * into t;
  elsif not t.accepted then
    if t.started_by = v_me then
      if (select count(*) from public.dm_messages x where x.thread_id = t.id) >= 3 then
        return jsonb_build_object('status', 'wait_for_accept');
      end if;
    else
      -- Answering a request accepts it.
      update public.dm_threads set accepted = true, declined_by = null where id = t.id returning * into t;
    end if;
  end if;

  insert into public.dm_messages (thread_id, sender_id, body, story_id)
  values (t.id, v_me, v_body, p_story)
  returning * into m;
  update public.dm_threads
     set last_at = m.created_at,
         a_read_at = case when a = v_me then m.created_at else a_read_at end,
         b_read_at = case when b = v_me then m.created_at else b_read_at end
   where id = t.id
  returning * into t;

  select coalesce(nullif(username, ''), 'someone') into v_name from public.profiles where id = v_me;
  if t.accepted then
    perform public.notify(p_to, 'dm', '💬 @' || v_name, left(m.body, 140), 'dm:' || t.id,
      'dm:' || t.id || ':' || floor(extract(epoch from now()) / 300)::bigint);
  else
    perform public.notify(p_to, 'dm_request', '📩 Message request from @' || v_name, 'Open Messages → Requests to read it.', 'dm:requests', 'dmreq:' || t.id);
  end if;
  return jsonb_build_object('status', 'ok', 'thread', t.id, 'accepted', t.accepted, 'message', to_jsonb(m));
end;
$$;
revoke execute on function public.send_dm(uuid, text, uuid) from public, anon;
grant execute on function public.send_dm(uuid, text, uuid) to authenticated;

-- Your chats and requests, newest first.
create or replace function public.dm_inbox()
returns table (thread_id uuid, other_id uuid, other_username text, other_avatar text, last_body text, last_from_me boolean,
               last_at timestamptz, unread boolean, is_request boolean, pending boolean)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, o.id, o.username, o.avatar_url,
         case when lm.removed then 'Message removed' else left(lm.body, 120) end,
         lm.sender_id = auth.uid(), t.last_at,
         lm.sender_id <> auth.uid() and t.last_at > coalesce(case when t.a = auth.uid() then t.a_read_at else t.b_read_at end, '-infinity'),
         not t.accepted and t.started_by <> auth.uid(),
         not t.accepted and t.started_by = auth.uid()
  from public.dm_threads t
  join public.profiles o on o.id = case when t.a = auth.uid() then t.b else t.a end
  left join lateral (
    select x.body, x.sender_id, x.removed from public.dm_messages x where x.thread_id = t.id order by x.created_at desc limit 1
  ) lm on true
  where auth.uid() in (t.a, t.b)
    and lm.body is not null
    and coalesce(t.declined_by, '00000000-0000-0000-0000-000000000000') <> auth.uid()
    and not public.blocked_between(t.a, t.b)
    and t.last_at > coalesce(case when t.a = auth.uid() then t.a_cleared_at else t.b_cleared_at end, '-infinity')
  order by t.last_at desc
  limit 200;
$$;
revoke execute on function public.dm_inbox() from public, anon;
grant execute on function public.dm_inbox() to authenticated;

-- One chat: the other person, whether it's a request, when they last read it,
-- and the latest messages (before p_before, for scrolling back).
create or replace function public.dm_thread(p_thread uuid, p_before timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  t public.dm_threads;
  v_other uuid;
  v_cleared timestamptz;
begin
  select * into t from public.dm_threads where id = p_thread and auth.uid() in (a, b);
  if t.id is null then
    return jsonb_build_object('status', 'not_found');
  end if;
  v_other := case when t.a = auth.uid() then t.b else t.a end;
  v_cleared := case when t.a = auth.uid() then t.a_cleared_at else t.b_cleared_at end;
  return jsonb_build_object(
    'status', 'ok',
    'thread', t.id,
    'other', (select jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url) from public.profiles p where p.id = v_other),
    'is_request', not t.accepted and t.started_by <> auth.uid(),
    'pending', not t.accepted and t.started_by = auth.uid(),
    'blocked', public.blocked_between(t.a, t.b),
    'other_read_at', case when t.a = auth.uid() then t.b_read_at else t.a_read_at end,
    'messages', coalesce((
      select jsonb_agg(m order by m.created_at) from (
        select x.id, x.sender_id, case when x.removed then 'Message removed' else x.body end as body, x.removed, x.story_id, x.created_at,
               (select s.photo_path from public.stories s where s.id = x.story_id and s.expires_at > now() and not s.hidden) as story_photo
        from public.dm_messages x
        where x.thread_id = t.id
          and x.created_at > coalesce(v_cleared, '-infinity')
          and (p_before is null or x.created_at < p_before)
        order by x.created_at desc
        limit 50
      ) m
    ), '[]'::jsonb)
  );
end;
$$;
revoke execute on function public.dm_thread(uuid, timestamptz) from public, anon;
grant execute on function public.dm_thread(uuid, timestamptz) to authenticated;

-- The chat you'd open from someone's profile (null if you've never talked).
create or replace function public.dm_thread_with(p_user uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select t.id from public.dm_threads t
  where t.a = least(p_user, auth.uid()) and t.b = greatest(p_user, auth.uid());
$$;
revoke execute on function public.dm_thread_with(uuid) from public, anon;
grant execute on function public.dm_thread_with(uuid) to authenticated;

-- Read, accept, decline, clear. p_action: read | accept | decline | clear → ok | not_found | bad_request
create or replace function public.dm_update(p_thread uuid, p_action text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.dm_threads;
  v_a boolean;
begin
  select * into t from public.dm_threads where id = p_thread and auth.uid() in (a, b) for update;
  if t.id is null then
    return jsonb_build_object('status', 'not_found');
  end if;
  v_a := t.a = auth.uid();
  if p_action = 'read' then
    update public.dm_threads set a_read_at = case when v_a then now() else a_read_at end,
                                 b_read_at = case when v_a then b_read_at else now() end where id = t.id;
  elsif p_action = 'accept' and not t.accepted and t.started_by <> auth.uid() then
    update public.dm_threads set accepted = true, declined_by = null where id = t.id;
  elsif p_action = 'decline' and not t.accepted and t.started_by <> auth.uid() then
    update public.dm_threads set declined_by = auth.uid() where id = t.id;
  elsif p_action = 'clear' then
    update public.dm_threads set a_cleared_at = case when v_a then now() else a_cleared_at end,
                                 b_cleared_at = case when v_a then b_cleared_at else now() end where id = t.id;
  else
    return jsonb_build_object('status', 'bad_request');
  end if;
  return jsonb_build_object('status', 'ok');
end;
$$;
revoke execute on function public.dm_update(uuid, text) from public, anon;
grant execute on function public.dm_update(uuid, text) to authenticated;

-- Unsend one of your own messages.
create or replace function public.dm_unsend(p_message uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.dm_messages where id = p_message and sender_id = auth.uid();
  return jsonb_build_object('status', case when found then 'ok' else 'not_found' end);
end;
$$;
revoke execute on function public.dm_unsend(uuid) from public, anon;
grant execute on function public.dm_unsend(uuid) to authenticated;

-- Unread chats and waiting requests, for the badge.
create or replace function public.dm_unread()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'chats', count(*) filter (where unread and not is_request),
    'requests', count(*) filter (where is_request)
  ) from public.dm_inbox();
$$;
revoke execute on function public.dm_unread() from public, anon;
grant execute on function public.dm_unread() to authenticated;

-- ============ REPORTS ============
alter table public.community_reports drop constraint if exists community_reports_target_type_check;
alter table public.community_reports add constraint community_reports_target_type_check
  check (target_type in ('forum', 'post', 'comment', 'club', 'profile', 'listing', 'story', 'note', 'message'));

-- Messages are reported through report_dm only (the person it was sent to).
drop policy if exists "users report" on public.community_reports;
create policy "users report" on public.community_reports for insert to authenticated
  with check (user_id = auth.uid() and target_type <> 'message');

-- → ok | not_found | already
create or replace function public.report_dm(p_message uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if char_length(btrim(coalesce(p_reason, ''))) not between 2 and 300 then
    return jsonb_build_object('status', 'bad_request');
  end if;
  if not exists (
    select 1 from public.dm_messages m join public.dm_threads t on t.id = m.thread_id
     where m.id = p_message and m.sender_id <> auth.uid() and auth.uid() in (t.a, t.b)
  ) then
    return jsonb_build_object('status', 'not_found');
  end if;
  insert into public.community_reports (target_type, target_id, user_id, reason)
  values ('message', p_message::text, auth.uid(), btrim(p_reason))
  on conflict do nothing;
  return jsonb_build_object('status', case when found then 'ok' else 'already' end);
end;
$$;
revoke execute on function public.report_dm(uuid, text) from public, anon;
grant execute on function public.report_dm(uuid, text) to authenticated;

create or replace function public.community_report_queue()
returns table (id bigint, target_type text, target_id text, reason text, created_at timestamptz, reporter text, reports int, preview text, link text)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, r.target_type, r.target_id, r.reason, r.created_at,
         coalesce(p.username, 'someone'),
         (select count(*)::int from public.community_reports r2
           where r2.target_type = r.target_type and r2.target_id = r.target_id and r2.resolved_at is null),
         case r.target_type
           when 'post' then (select left(fp.title, 120) from public.forum_posts fp where fp.id::text = r.target_id)
           when 'comment' then (select left(fc.body, 120) from public.forum_comments fc where fc.id::text = r.target_id)
           when 'forum' then (select f.name from public.forums f where f.id::text = r.target_id)
           when 'club' then (select c.name from public.clubs c where c.id::text = r.target_id)
           when 'profile' then (select '@' || coalesce(pp.username, 'someone') || coalesce(' — ' || left(pp.bio, 100), '')
                                from public.profiles pp where pp.id::text = r.target_id)
           when 'listing' then (select left(l.title, 120) from public.listings l where l.id::text = r.target_id)
           when 'story' then (select '@' || coalesce(pp.username, 'someone') || ' story' || coalesce(': ' || left(s.caption, 100), ' (photo)')
                              from public.stories s left join public.profiles pp on pp.id = s.user_id where s.id::text = r.target_id)
           when 'note' then (select '@' || coalesce(pp.username, 'someone') || ' note: ' || n.body
                             from public.profile_notes n left join public.profiles pp on pp.id = n.user_id where n.user_id::text = r.target_id)
           when 'message' then (select '@' || coalesce(pp.username, 'someone') || ' messaged: ' || left(m.body, 200)
                                from public.dm_messages m left join public.profiles pp on pp.id = m.sender_id where m.id::text = r.target_id)
         end,
         case r.target_type
           when 'post' then 'post:' || r.target_id
           when 'comment' then 'post:' || (select fc.post_id::text from public.forum_comments fc where fc.id::text = r.target_id)
           when 'forum' then 'forum:' || r.target_id
           when 'club' then 'club:' || r.target_id
           when 'profile' then 'person:' || r.target_id
           when 'story' then 'person:' || (select s.user_id::text from public.stories s where s.id::text = r.target_id)
           when 'note' then 'person:' || r.target_id
           when 'message' then 'person:' || (select m.sender_id::text from public.dm_messages m where m.id::text = r.target_id)
         end
  from public.community_reports r
  left join public.profiles p on p.id = r.user_id
  where r.resolved_at is null and public.is_admin()
  order by r.created_at desc
  limit 100;
$$;
revoke execute on function public.community_report_queue() from public, anon;
grant execute on function public.community_report_queue() to authenticated;

create or replace function public.resolve_community_report(p_type text, p_target text, p_action text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admins_only';
  end if;
  if p_action = 'remove' then
    if p_type = 'post' then update public.forum_posts set removed = true where id::text = p_target;
    elsif p_type = 'comment' then update public.forum_comments set removed = true where id::text = p_target;
    elsif p_type = 'forum' then update public.forums set hidden = true where id::text = p_target;
    elsif p_type = 'club' then update public.clubs set hidden = true where id::text = p_target;
    elsif p_type = 'profile' then update public.profiles set avatar_url = null, bio = null where id::text = p_target;
    elsif p_type = 'listing' then update public.listings set status = 'removed' where id::text = p_target;
    elsif p_type = 'story' then update public.stories set hidden = true where id::text = p_target;
    elsif p_type = 'note' then delete from public.profile_notes where user_id::text = p_target;
    elsif p_type = 'message' then update public.dm_messages set removed = true where id::text = p_target;
    end if;
  end if;
  update public.community_reports set resolved_at = now()
  where target_type = p_type and target_id = p_target and resolved_at is null;
end;
$$;
revoke execute on function public.resolve_community_report(text, text, text) from public, anon;
grant execute on function public.resolve_community_report(text, text, text) to authenticated;

-- ============ CLEANUP ============
-- For the daily job: stories past their 24 hours (it deletes the photos, then
-- the rows). Server only.
create or replace function public.expired_stories(p_limit int default 500)
returns table (id uuid, photo_path text)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.photo_path from public.stories s
  where s.expires_at < now() - interval '1 hour'
  order by s.expires_at
  limit least(greatest(coalesce(p_limit, 500), 1), 1000);
$$;
revoke execute on function public.expired_stories(int) from public, anon, authenticated;
grant execute on function public.expired_stories(int) to service_role;

