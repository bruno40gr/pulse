-- Disposable fixture for the pg_cron registration contract only.
create schema cron;
create table cron.job(jobid bigint generated always as identity,jobname text unique,schedule text,command text,active boolean default true);
create function cron.schedule(text,text,text) returns bigint language sql as $$
 insert into cron.job(jobname,schedule,command) values($1,$2,$3) returning jobid
$$;
create function cron.alter_job(id bigint,active boolean) returns void language sql as $$
 update cron.job set active=$2 where jobid=$1
$$;
alter table tenants add column name text,add column is_demo boolean default false;
insert into tenants(id,name) values('00000000-0000-4000-8000-000000000012','Headliner Music Academy');
