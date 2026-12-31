-- Caffeine & Octane ATL, Jan 3, 2027 edition: two more details from Muse's
-- Dec 31 morning check. DDATL Exotics brings its Classic Supercar Collection
-- (Ferrari F40, Lamborghini Countach), and Butler Tire has a vendor booth.
-- A detail update on the existing meet, not a second event. The meet already
-- shows two flyers (Classic JDM, Chevy Trucks); the DDATL flyer is kept at
-- /flyers/ddatl-classic-supercars-caffeine-octane-jan3.jpg. Runs once: it won't
-- add the line twice, and it does nothing where the meet isn't there.
update public.events
   set description = description || E'\n\nAlso on Jan 3: DDATL Exotics'' Classic Supercar Collection (Ferrari F40, Lamborghini Countach and dozens of exotics), and a Butler Tire vendor booth.'
 where id = 'ab580236-c177-4e51-b2a8-c926363bf1e6'
   and description is not null
   and position('Classic Supercar Collection' in description) = 0;
