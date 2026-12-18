-- A meet's picture and flyer (events.photo_url, events.flyer_url) show on
-- public meet cards, share previews and meet pages, to everyone, signed-out
-- visitors included. Nothing checked them, so a host could point them at any
-- website: an unmoderated picture, or a tracking pixel that logs viewers' IP
-- addresses. Same idea as car photos (172) and listings (104): a picture has
-- to be stored on TUNR, either uploaded to this project's event-photos
-- bucket (uploadEventPhoto, the Instagram import) or one of TUNR's own
-- saved flyers (public/flyers, 173). Server-side writes (no signed-in
-- member) are left alone, and an unchanged value can be kept on edit.

create or replace function public.event_photo_ok(p_url text)
returns boolean
language sql
immutable
as $$
  -- (http://localhost or 127.0.0.1 is allowed for a local `supabase start`.)
  select char_length(p_url) <= 500
     and p_url !~ '\.\.'
     and (p_url ~ '^(https://[a-z0-9]{20}\.supabase\.co|http://(127\.0\.0\.1|localhost):[0-9]+)/storage/v1/object/public/event-photos/[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$'
          or p_url ~ '^https://tunr-gules\.vercel\.app/flyers/[a-z0-9-]+\.jpg$');
$$;

-- Pictures that already point somewhere else are cleared (the app only ever
-- wrote TUNR uploads, so this only catches hand-made ones).
update public.events set photo_url = null where photo_url is not null and not public.event_photo_ok(photo_url);
update public.events set flyer_url = null where flyer_url is not null and not public.event_photo_ok(flyer_url);

create or replace function public.events_photo_check()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if new.photo_url is not null and not public.event_photo_ok(new.photo_url)
     and (tg_op = 'INSERT' or new.photo_url is distinct from old.photo_url) then
    raise exception 'event_photo_not_ours' using hint = 'A meet''s picture has to be one uploaded to TUNR.';
  end if;
  if new.flyer_url is not null and not public.event_photo_ok(new.flyer_url)
     and (tg_op = 'INSERT' or new.flyer_url is distinct from old.flyer_url) then
    raise exception 'event_photo_not_ours' using hint = 'A meet''s flyer has to be one uploaded to TUNR.';
  end if;
  return new;
end;
$$;

drop trigger if exists events_photo_check on public.events;
create trigger events_photo_check
  before insert or update of photo_url, flyer_url on public.events
  for each row execute function public.events_photo_check();
