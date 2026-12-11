-- 171: the owner's call on 170's effects. The meet heat map and the
-- dashboard zoom intro go to everyone; "headlights that follow you" is
-- dropped from the app, so its switch goes too.

update public.feature_flags set enabled = true, audience = 'everyone', percent = 100
 where id in ('meet_heatmap', 'dash_intro');
delete from public.feature_flags where id = 'headlights';
