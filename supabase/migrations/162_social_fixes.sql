-- 162: fixes to 161's notes, stories and messages (security audit).
--
--   Limits that unsending reset: "unsend" deletes the message, and send_dm
--   counted messages, so unsending made room for more. A request now keeps
--   its own count (dm_threads.request_sent, 3 until they answer) and every
--   send is counted in dm_sends (20 a minute) whatever happens to it after.
--   Reported messages: report_dm keeps a copy of the message (who sent it and
--   what it said) on the report, so unsending it doesn't wipe the evidence.
--   Only report_dm writes that copy; the reporter received the message anyway.
--   Blocks: a chat says "blocked" only to the person who blocked; the blocked
--   person just can't send (as with someone not taking messages).
--   Private meets: a story can only tag a meet you can open, and a tagged meet
--   shows only to viewers who can open it, so stories never leak its name.
--   Note and story reports: only from someone who can see the note or story,
--   so nobody (admins included) can read one out of the report queue that
--   they're blocked from or outside the audience of.

-- ============ SEND LIMITS ============
create table if not exists public.dm_sends (
  sender_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists dm_sends_sender_idx on public.dm_sends (sender_id, created_at);
alter table public.dm_sends enable row level security;
-- No policies: only send_dm reads and writes it.
revoke all on public.dm_sends from public, anon, authenticated;

alter table public.dm_threads add column if not exists request_sent int not null default 0;
update public.dm_threads t
   set request_sent = (select count(*) from public.dm_messages m where m.thread_id = t.id and m.sender_id = t.started_by)
 where not t.accepted;

-- 161's send_dm, counting sends in dm_sends and request messages on the chat.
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
  delete from public.dm_sends where sender_id = v_me and created_at < now() - interval '1 minute';
  if (select count(*) from public.dm_sends x where x.sender_id = v_me and x.created_at > now() - interval '1 minute') >= 20 then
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
      if t.request_sent >= 3 then
        return jsonb_build_object('status', 'wait_for_accept');
      end if;
    else
      -- Answering a request accepts it.
      update public.dm_threads set accepted = true, declined_by = null where id = t.id returning * into t;
    end if;
  end if;

  insert into public.dm_sends (sender_id) values (v_me);
  insert into public.dm_messages (thread_id, sender_id, body, story_id)
  values (t.id, v_me, v_body, p_story)
  returning * into m;
  update public.dm_threads
     set last_at = m.created_at,
         a_read_at = case when a = v_me then m.created_at else a_read_at end,
         b_read_at = case when b = v_me then m.created_at else b_read_at end,
         request_sent = case when not accepted and started_by = v_me then request_sent + 1 else request_sent end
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

-- ============ REPORTED MESSAGES KEEP A COPY ============
alter table public.community_reports add column if not exists snapshot jsonb;

-- 161's policy, plus: no copies written by hand, and notes and stories only
-- by someone who can see them (their own policies decide what's visible).
drop policy if exists "users report" on public.community_reports;
create policy "users report" on public.community_reports for insert to authenticated
  with check (
    user_id = auth.uid()
    and snapshot is null
    and target_type <> 'message'
    and (target_type <> 'note' or exists (select 1 from public.profile_notes n where n.user_id::text = target_id))
    and (target_type <> 'story' or exists (select 1 from public.stories s where s.id::text = target_id))
  );

-- → ok | not_found | already | bad_request
create or replace function public.report_dm(p_message uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  m public.dm_messages;
begin
  if char_length(btrim(coalesce(p_reason, ''))) not between 2 and 300 then
    return jsonb_build_object('status', 'bad_request');
  end if;
  select x.* into m from public.dm_messages x join public.dm_threads t on t.id = x.thread_id
   where x.id = p_message and x.sender_id <> auth.uid() and auth.uid() in (t.a, t.b);
  if m.id is null then
    return jsonb_build_object('status', 'not_found');
  end if;
  insert into public.community_reports (target_type, target_id, user_id, reason, snapshot)
  values ('message', p_message::text, auth.uid(), btrim(p_reason),
          jsonb_build_object('sender', m.sender_id, 'body', left(m.body, 1000), 'sent_at', m.created_at))
  on conflict do nothing;
  return jsonb_build_object('status', case when found then 'ok' else 'already' end);
end;
$$;
revoke execute on function public.report_dm(uuid, text) from public, anon;
grant execute on function public.report_dm(uuid, text) to authenticated;

-- 161's queue; a message falls back to the copy kept on the report.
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
           when 'message' then coalesce(
             (select '@' || coalesce(pp.username, 'someone') || ' messaged: ' || left(m.body, 200)
                from public.dm_messages m left join public.profiles pp on pp.id = m.sender_id where m.id::text = r.target_id),
             (select '@' || coalesce(pp.username, 'someone') || ' messaged: ' || left(r.snapshot ->> 'body', 200) || ' (since unsent)'
                from (select 1) one left join public.profiles pp on pp.id::text = r.snapshot ->> 'sender'
               where r.snapshot ->> 'body' is not null))
         end,
         case r.target_type
           when 'post' then 'post:' || r.target_id
           when 'comment' then 'post:' || (select fc.post_id::text from public.forum_comments fc where fc.id::text = r.target_id)
           when 'forum' then 'forum:' || r.target_id
           when 'club' then 'club:' || r.target_id
           when 'profile' then 'person:' || r.target_id
           when 'story' then 'person:' || (select s.user_id::text from public.stories s where s.id::text = r.target_id)
           when 'note' then 'person:' || r.target_id
           when 'message' then 'person:' || coalesce((select m.sender_id::text from public.dm_messages m where m.id::text = r.target_id), r.snapshot ->> 'sender')
         end
  from public.community_reports r
  left join public.profiles p on p.id = r.user_id
  where r.resolved_at is null and public.is_admin()
  order by r.created_at desc
  limit 100;
$$;
revoke execute on function public.community_report_queue() from public, anon;
grant execute on function public.community_report_queue() to authenticated;

-- ============ BLOCKS AREN'T ANNOUNCED ============
-- 161's dm_thread; 'blocked' is true only for the person who blocked.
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
    'blocked', public.has_blocked(v_other),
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

-- ============ PRIVATE MEETS IN STORIES ============
-- 161's post_story; the meet must be one you can open.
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
  if p_event is not null and not public.can_access_event(p_event) then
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

-- 161's user_stories; the tagged meet shows only to viewers who can open it.
create or replace function public.user_stories(p_user uuid)
returns table (id uuid, photo_path text, caption text, event_id uuid, event_title text, created_at timestamptz, expires_at timestamptz, seen boolean, views int)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.photo_path, s.caption, e.id, e.title, s.created_at, s.expires_at,
         exists (select 1 from public.story_views v where v.story_id = s.id and v.viewer_id = auth.uid()),
         case when s.user_id = auth.uid() then (select count(*)::int from public.story_views v where v.story_id = s.id) end
  from public.stories s
  left join public.events e on e.id = s.event_id and public.can_access_event(s.event_id)
  where s.user_id = p_user and s.expires_at > now() and not s.hidden and public.can_see_social(s.user_id)
  order by s.created_at;
$$;
revoke execute on function public.user_stories(uuid) from public, anon;
grant execute on function public.user_stories(uuid) to authenticated;
