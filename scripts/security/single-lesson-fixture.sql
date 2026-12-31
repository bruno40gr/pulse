-- Isolated calendar dependencies. Use the real recurring reservation validator
-- with synthetic hours and admin settings in the financial rehearsal.
create table public.people(id uuid,tenant_id uuid,custom_fields jsonb);
create table public.instructors(person_id uuid,tenant_id uuid);
create function public.validate_operational_admin(uuid) returns void language plpgsql as $$begin end$$;
create function public.operational_calendar_unique_instant(timestamp,text) returns timestamptz language sql as $$select $1 at time zone $2$$;
create function public.validate_recurring_calendar_hours(p_tenant uuid,p_series uuid)
returns void language plpgsql as $$
declare o public.operational_calendar_occurrences;
begin
 FOR o IN SELECT * FROM public.operational_calendar_occurrences WHERE series_id=p_series AND tenant_id=p_tenant AND status='confirmed' LOOP
   if o.wall_start::date < '2026-12-08' or o.wall_start::date > '2027-06-30' then raise exception 'Outside coverage'; end if;
 END LOOP;
end $$;
create function public.correct_operational_calendar(p_tenant uuid,p_actor uuid,p_auth_source text,p_series uuid,p_revision bigint,p_reason text,p_scope text,p_patch jsonb)
returns void language plpgsql as $$
begin
 PERFORM public.validate_operational_reservations(p_tenant,p_series);
end $$;
