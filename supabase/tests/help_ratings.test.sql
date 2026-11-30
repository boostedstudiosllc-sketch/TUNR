-- 140: 👍/👎 on Help answers: topics and counts only.
begin;

select tests.user('asker');
select tests.user('boss', true, true);
select tests.logout();

select tests.login(tests.id('asker'));
select tests.eq((public.rate_help_answer('parts', false))->>'status', 'ok', 'a member rates an answer');
select tests.eq((public.rate_help_answer('parts', true))->>'status', 'ok', 'and another');
select public.rate_help_answer('parts', false);
select tests.eq((public.rate_help_answer('my car is a 2019 540i at 12 Elm St', true))->>'status', 'bad_topic', 'only topics from the list, never free text');
select tests.eq((public.rate_help_answer('parts', null))->>'status', 'bad_topic', 'up or down');
select tests.fails($$ select * from public.help_ratings $$, 'permission denied', 'members can''t read the counts');
select tests.fails($$ insert into public.help_ratings (day, topic, up) values (current_date, 'parts', 999) $$, 'permission denied', 'or write them');
select tests.fails($$ select public.admin_help_ratings(30) $$, 'admins_only', 'counts are for admins');
select public.rate_help_answer('meets', true) from generate_series(1, 37);
select tests.eq((public.rate_help_answer('meets', true))->>'status', 'rate_limit', '40 a day per member');
select tests.login(null);
select tests.eq((public.rate_help_answer('account', false))->>'status', 'ok', 'signed-out visitors can rate');
select tests.logout();

select tests.eq((select down from public.help_ratings where topic = 'parts'), 2, 'counts per topic: down');
select tests.eq((select up from public.help_ratings where topic = 'parts'), 1, 'and up');
select tests.ok(not exists (select 1 from information_schema.columns where table_name = 'help_ratings' and column_name not in ('day', 'topic', 'up', 'down')), 'nothing else is stored');

select tests.login(tests.id('boss'));
create temp table r as select public.admin_help_ratings(30) as j;
select tests.logout();
select tests.eq((select j->'topics'->0->>'topic' from r), 'parts', 'weakest topic first (most 👎)');
select tests.ok((select jsonb_array_length(j->'topics') >= 3 from r), 'every rated topic');

rollback;
