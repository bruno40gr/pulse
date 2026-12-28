-- Register paused. No draft runs until the job is explicitly enabled.
begin;
do $install$
declare
  school uuid;
  job_id bigint;
  job_name constant text := 'headliner-reviewed-drafts';
begin
  select id into strict school from public.tenants where name='Headliner Music Academy' and is_demo=false;
  if to_regprocedure('public.run_contact_drafts(uuid)') is null then
    raise exception 'Install the draft worker first';
  end if;
  if exists(select from cron.job where jobname=job_name) then
    raise exception 'Job already exists';
  end if;
  job_id:=cron.schedule(job_name,'*/15 * * * *',
    format('select * from public.run_contact_drafts(%L::uuid)',school));
  perform cron.alter_job(job_id,active=>false);
  if not exists(select from cron.job where jobid=job_id and not active) then
    raise exception 'Could not confirm paused state';
  end if;
end $install$;
commit;
