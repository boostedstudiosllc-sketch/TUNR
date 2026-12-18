-- 174: meets read from other Instagram accounts (instagram_sources, through
-- Business Discovery) no longer go straight onto TUNR. They wait in Found
-- meets (125, 173) as unverified with the flyer, for an admin to check and
-- add. Only @tunr.app's own posts still list themselves.
--
--   * instagram_posts gets a 'queued' status: sent to Found meets.
--   * The import (api/_lib/instagram.js, service role) may call
--     import_found_meets; members and visitors still can't.
--   * Known Georgia meet hosts are added to instagram_sources so the import
--     watches them. It checks a few per run, the least recently checked
--     first. Admins can switch any of them off on the Instagram import page.

alter table public.instagram_posts drop constraint if exists instagram_posts_status_check;
alter table public.instagram_posts add constraint instagram_posts_status_check
  check (status in ('imported', 'queued', 'not_a_meet', 'needs_review', 'duplicate', 'past', 'failed'));

grant execute on function public.import_found_meets(jsonb, text) to service_role;

insert into public.instagram_sources (username, added_by) values
  ('georgia.carmeets', null), ('full_throttle_eventz', null), ('throttlesociety96', null), ('bimmercoffee', null),
  ('limitless.tm_', null), ('apex.atl', null), ('nameless.tm_', null), ('nawfside.tm_', null),
  ('m_addicts', null), ('loud_culture_', null), ('theinvtl', null), ('atl.legends_', null),
  ('locals_and_legends', null), ('sgccc1984', null), ('precisiondrivenatl', null), ('northgeorgiasociety', null),
  ('pintsandpistonsatl', null), ('osmcrew.co', null), ('thetorqevents', null), ('smokeandmirrorscars', null),
  ('carsandcoffeeatlanta', null), ('caffeineandoctane', null), ('atlanta_car_meets', null), ('afterdark_atl', null),
  ('ynwa.tm_', null), ('moonlightsocietyatl', null), ('metroatlantacarmeets', null), ('hugo.revolutions', null),
  ('lgndgeorgia', null), ('kaidoatl', null), ('vixenz.carshows', null), ('underground_euro', null),
  ('supplyboundcc', null), ('quattroc_atl', null), ('cxtyroll__usa', null), ('cobbcarmeets', null),
  ('atl_motor_society', null), ('tunedladies', null), ('theridelounge', null), ('gearboxpaddockclub', null),
  ('hpcollectiveatl', null), ('southside_meets_club', null), ('b.a.society', null), ('fourringssquadga', null),
  ('rightlanesociety', null), ('atl.jdm', null), ('expeditiongeorgia', null), ('ugon_hemi_', null),
  ('whereis_kb', null), ('yo.jace', null)
on conflict (username) do nothing;
