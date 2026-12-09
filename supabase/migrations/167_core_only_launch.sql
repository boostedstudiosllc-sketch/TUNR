-- 167: launch with the meets core. TUNR starts focused on car meets, so
-- every feature switch (166) is set to "core only": linkups, tickets,
-- promote and parked car stay on; the rest are switched off for everyone.
-- Nothing is deleted. Admins turn anything back on from
-- Settings → Admin → Features (TURN ALL ON puts everything back).
--
-- The list matches src/lib/featureRules.js (test/features.test.js checks it).

insert into public.feature_flags (id, enabled) values
  ('linkups', true),
  ('forums', false),
  ('clubs', false),
  ('parts', false),
  ('flicks', false),
  ('notes', false),
  ('messages', false),
  ('convoy', false),
  ('photo_spots', false),
  ('parked_car', true),
  ('tickets', true),
  ('promote', true),
  ('checklist', false),
  ('pit_stop', false),
  ('arcade', false),
  ('seasons', false),
  ('tunr_tuesdays', false),
  ('membership', false),
  ('merch', false),
  ('local_shops', false),
  ('drives', false),
  ('wrapped', false),
  ('home_slides', false),
  ('car_spotter', false),
  ('help_chat', false)
on conflict (id) do update set enabled = excluded.enabled;
