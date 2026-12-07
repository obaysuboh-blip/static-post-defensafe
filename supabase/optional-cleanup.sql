-- OPTIONAL but recommended before guards start checking in.
-- Selfies are stored inside the database. Each one is about 15-25 KB, so 600 posts with 2 shifts a day
-- add roughly 20-30 MB per day. The free plan holds 500 MB, so keep photos for 30 days only:
-- the check-in row (time, place, on-time result) is kept forever, only the picture is cleared.
--
-- 1. Supabase dashboard > Database > Extensions > turn on "pg_cron".
-- 2. Run this file once in the SQL Editor.
create or replace function purge_old_selfies() returns void language sql security definer set search_path = public as $$
  update checkins set photo = null where photo is not null and ts < now() - interval '30 days';
$$;
revoke all on function purge_old_selfies() from public, anon, authenticated;
select cron.schedule('purge-old-selfies', '30 3 * * *', 'select purge_old_selfies()');
-- Check it is scheduled:  select * from cron.job;
-- Check database size:    select pg_size_pretty(pg_database_size(current_database()));
