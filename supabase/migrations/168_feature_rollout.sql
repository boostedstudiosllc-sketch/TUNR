-- 168: roll features out slowly. On top of on/off (166), a switched-on
-- feature can go to just the admins (to try it first), to a share of
-- signed-in members, or to everyone. Each member lands in the same spot for
-- a feature every time, so going 10% → 25% → 50% only adds people.
--
-- enabled = false: off for everyone (audience is ignored).
-- audience 'everyone': on for all. 'admins': only admins see it.
-- 'some': admins plus `percent` of signed-in members.
-- Like 166, this only hides parts of the app; it isn't a lock on the data.

alter table public.feature_flags
  add column if not exists audience text not null default 'everyone',
  add column if not exists percent smallint not null default 100;

alter table public.feature_flags drop constraint if exists feature_flags_audience_check;
alter table public.feature_flags add constraint feature_flags_audience_check check (audience in ('everyone', 'admins', 'some'));
alter table public.feature_flags drop constraint if exists feature_flags_percent_check;
alter table public.feature_flags add constraint feature_flags_percent_check check (percent between 1 and 100);
