-- Caffeine & Octane ATL (imported monthly series, nobody owns it): its host
-- posted the Jan 3, 2027 edition's two special displays, Classic JDM and
-- Chevy Trucks. Both flyers went on the meet in 179; this adds the detail to
-- its description so members see what's on that morning, not only the flyers.
-- A detail update on the existing meet, not a second event. Runs once: it
-- won't add the line twice, and it does nothing where the meet isn't there.
update public.events
   set description = description || E'\n\nSun Jan 3, 2027: special displays of Classic JDM and Chevy Trucks (flyers above).'
 where id = 'ab580236-c177-4e51-b2a8-c926363bf1e6'
   and description is not null
   and position('Classic JDM and Chevy Trucks' in description) = 0;
