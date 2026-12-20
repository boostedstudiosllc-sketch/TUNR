-- Meets nobody owns (imported series like Caffeine & Octane) had no way to
-- get a flyer: only the host can edit a meet, and admins aren't hosts. Their
-- cards showed the drawn car instead. Admins can now set (or clear) the
-- flyer picture on any meet. The picture still has to be stored on TUNR
-- (event_photo_ok, 175): an upload to event-photos or one of TUNR's saved
-- flyers in public/flyers.

create or replace function public.admin_set_event_flyer(p_event uuid, p_url text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admins_only';
  end if;
  if p_url is not null and not public.event_photo_ok(p_url) then
    raise exception 'event_photo_not_ours';
  end if;
  update public.events set flyer_url = p_url where id = p_event;
  if not found then
    raise exception 'event_not_found';
  end if;
end;
$$;

revoke execute on function public.admin_set_event_flyer(uuid, text) from public, anon;
grant execute on function public.admin_set_event_flyer(uuid, text) to authenticated;

-- Pictures for series that had none:
--   * Caffeine & Octane ATL: its two flyers for the next one (Jan 3, Town
--     Center at Cobb): the Classic JDM display on the card, the Chevy Trucks
--     display as the flyer on the meet page.
--   * Tin Cup Cruise-In: the series' artwork from Cumming City Center's site.
update public.events
   set photo_url = coalesce(photo_url, 'https://tunr-gules.vercel.app/flyers/caffeine-octane-jdm-jan3.jpg'),
       flyer_url = coalesce(flyer_url, 'https://tunr-gules.vercel.app/flyers/caffeine-octane-chevy-trucks-jan3.jpg')
 where id = 'ab580236-c177-4e51-b2a8-c926363bf1e6';
update public.events set flyer_url = 'https://tunr-gules.vercel.app/flyers/tin-cup-cruise-in-series.jpg'
 where id = 'f9467061-50c7-4d80-89c9-337fb45d3752' and flyer_url is null;
--   * The Varsity's Tuesday cruise-in poster ("Cruise in to the V!"),
--     Gateway's Caffeine & Chrome banner and the Cruzin the Depot banner,
--     from their public event listings.
update public.events set flyer_url = 'https://tunr-gules.vercel.app/flyers/varsity-cruise-in-series.jpg'
 where id = '8974b578-5f26-4c59-a3a6-75c82f641efd' and flyer_url is null;
update public.events set flyer_url = 'https://tunr-gules.vercel.app/flyers/gateway-caffeine-chrome-series.jpg'
 where id = 'f5b69911-d174-4135-ada7-4fd0548f63f6' and flyer_url is null;
update public.events set flyer_url = 'https://tunr-gules.vercel.app/flyers/cruzin-the-depot-series.jpg'
 where id = '19095778-6886-4314-84c4-10592952e183' and flyer_url is null;
