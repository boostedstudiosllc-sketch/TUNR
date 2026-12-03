-- Corrections to meets already waiting in the found-meets queue (125), for
-- when a later sweep fixes an earlier one (a confirmed address, a time
-- conflict, a repeat). The loader only adds new meets; this changes ones
-- that haven't been decided yet (new or marked duplicate). Database owner
-- only, like the loader: run from a migration or the SQL editor.
--
--   correct_found_meet(title, starts_local, fields) → rows changed
--     fields: location, city, ends_local ("" clears it), note (added to the
--     details as an update), dismiss (true: a repeat of another queued meet)

create or replace function public.correct_found_meet(p_title text, p_starts text, p jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  update public.found_meets f set
    location = coalesce(nullif(left(btrim(p ->> 'location'), 200), ''), f.location),
    city = coalesce(nullif(left(btrim(p ->> 'city'), 80), ''), f.city),
    ends_local = case when p ? 'ends_local' then nullif(p ->> 'ends_local', '') else f.ends_local end,
    details = case when nullif(btrim(p ->> 'note'), '') is null then f.details
                   else left(concat_ws(E'\n\n', f.details, 'Update: ' || btrim(p ->> 'note')), 600) end,
    status = case when coalesce((p ->> 'dismiss')::boolean, false) then 'dismissed' else f.status end
   where lower(f.title) = lower(p_title) and f.starts_local = p_starts and f.status in ('new', 'duplicate');
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.correct_found_meet(text, text, jsonb) from public, anon, authenticated;

-- The Muse December supplement's corrections (Dec 3, 2026).
select public.correct_found_meet('Barrow County Cruisers – Martin Strong Benefit', '2026-12-19T11:00', jsonb_build_object(
  'ends_local', '2026-12-19T15:00',
  'note', '11 AM-3 PM; $20 registration plus a new unwrapped toy. One listing gives 1598 Carl-Bethlehem Rd, Auburn, GA 30011; ShiftAtlanta says First Baptist Carl. Check the address.'));
select public.correct_found_meet('Locals & Legends', d, jsonb_build_object(
  'location', 'Sake Japanese Steak & Sushi, 1155 Woodstock Rd, Roswell, GA 30075',
  'note', 'Venue confirmed by a second sweep (Dec 3).'))
  from unnest(array['2026-12-03T19:00', '2026-12-10T19:00', '2026-12-17T19:00']) d;
select public.correct_found_meet('Gathering of G''s', '2026-12-05T08:00', jsonb_build_object(
  'note', 'Venue confirmed: The Shipyard at Trilith (Mercedes-Benz Club of America). Times conflict: 8-11 AM vs 8-10:30 AM.'));
select public.correct_found_meet('Cars & Coffee Atlanta', '2026-12-27T08:00', jsonb_build_object(
  'location', 'PERC Coffee East Lake, 2380 Hosea L Williams Dr NE, Atlanta, GA 30317',
  'ends_local', '2026-12-27T11:00',
  'note', '8-11 AM at PERC Coffee East Lake. One source says this edition is projected, not yet posted.'));
select public.correct_found_meet(t, d, jsonb_build_object('note', 'Instagram only: no web calendar lists this date (Dec 3).'))
  from (values ('Wicked Wednesdays (Apex x Nameless)', '2026-12-09T19:00'), ('Wicked Wednesdays (Apex x Nameless)', '2026-12-16T19:00'),
               ('Bike Night Atlanta', '2026-12-10T21:30'), ('Bike Night Atlanta', '2026-12-17T21:30'),
               ('Warm the Homeless: Clothing Drive & Ride Out', '2026-12-19T09:00')) v(t, d);
-- Caffeine & Octane: the earlier web sweep's "Caffeine and Octane ATL" rows
-- are the same meets as the Muse rows, so the Muse repeats are set aside.
select public.correct_found_meet('Caffeine & Octane', d, '{"dismiss": true, "note": "Same meet as Caffeine and Octane ATL in the queue."}')
  from unnest(array['2026-12-06T09:00', '2027-01-03T09:00']) d
 where exists (select 1 from public.found_meets o where lower(o.title) = 'caffeine and octane atl' and o.starts_local = d);
