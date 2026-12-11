-- 170: three new effects: the meet heat map on the Map, headlights that
-- follow your finger on the welcome screen, and the dashboard zoom intro. A feature with no row is on for
-- everyone (166), so these start at "just admins" to be tried first; roll
-- them out from Settings → Admin → Features (168).

insert into public.feature_flags (id, enabled, audience, percent) values
  ('meet_heatmap', true, 'admins', 100),
  ('headlights', true, 'admins', 100),
  ('dash_intro', true, 'admins', 100)
on conflict (id) do nothing;
