-- Optional maintenance after private-attendance-credits.sql. Register paused.
begin;
do $install$
declare school uuid; job_id bigint;
begin
 select id into strict school from public.tenants where name='Headliner Music Academy' and is_demo=false;
 if to_regprocedure('public.expire_private_makeups(uuid)') is null then raise exception 'Install private credit expiry first'; end if;
 if exists(select from cron.job where jobname='headliner-private-makeup-expiry') then raise exception 'Expiry job exists'; end if;
 job_id:=cron.schedule('headliner-private-makeup-expiry','15 * * * *',
   format('select public.expire_private_makeups(%L::uuid)',school));
 perform cron.alter_job(job_id,active=>false);
 if not exists(select from cron.job where jobid=job_id and not active) then raise exception 'Expiry job must start paused'; end if;
end $install$;
commit;
