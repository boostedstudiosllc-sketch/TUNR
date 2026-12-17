-- A car's cover photo (vehicles.photo_url) shows on public profiles, car
-- pages and Guess the Car, and the car scanner hands one to the garage form.
-- Until now nothing checked it, so a member could point it at any website
-- (an unmoderated picture, or a tracking pixel that logs viewers' IPs).
-- Same rule as the gallery (111): this project's vehicle-photos bucket, the
-- owner's own folder. Server-side writes (no signed-in member) are left alone.

-- Covers that already point somewhere else are cleared (the app only ever
-- wrote the owner's own uploads, so this only catches hand-made ones).
update public.vehicles
   set photo_url = null
 where photo_url is not null
   and not public.vehicle_photo_ok(photo_url, owner_id);

create or replace function public.vehicles_cover_check()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.photo_url is not null and auth.uid() is not null
     and not public.vehicle_photo_ok(new.photo_url, new.owner_id) then
    raise exception 'car_photo_not_ours' using hint = 'A car''s photo has to be one you uploaded to TUNR.';
  end if;
  return new;
end;
$$;

drop trigger if exists vehicles_cover_check on public.vehicles;
create trigger vehicles_cover_check
  before insert or update of photo_url on public.vehicles
  for each row execute function public.vehicles_cover_check();
