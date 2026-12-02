-- Schedule purge-ended-plan-data at 04:15 UTC.
-- 20261126145138_plan_end_data_hold.sql creates the extension inside a
-- nested block and unschedules by job id. On a fresh database that block
-- can return before the job exists, and a missing unschedule(bigint)
-- signature can fail the statement. This migration does not edit that
-- file, so the live job that already ran is left as it is.
--
-- create extension runs only when it can. A job that already has this
-- schedule and command is not unscheduled. Any other failure is noticed
-- and rolled back, so a live job is not dropped.

do $cron$
begin
  begin
    create extension if not exists pg_cron with schema pg_catalog;
  exception when others then
    raise notice 'pg_cron create skipped: %', sqlerrm;
  end;

  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (
      select 1
      from cron.job
      where jobname = 'purge-ended-plan-data'
        and schedule = '15 4 * * *'
        and btrim(command) = 'select private.purge_ended_plan_data()'
    ) then
      if exists (
        select 1 from cron.job where jobname = 'purge-ended-plan-data'
      ) then
        perform cron.unschedule('purge-ended-plan-data');
      end if;
      perform cron.schedule(
        'purge-ended-plan-data',
        '15 4 * * *',
        'select private.purge_ended_plan_data()'
      );
    end if;
  end if;
exception when others then
  raise notice 'purge-ended-plan-data pg_cron schedule skipped: %', sqlerrm;
end
$cron$;
