-- Scheduling › ODE-35. Review only, after private-attendance-credits.sql.
-- Avoid applying current hours, room and commitment requirements to completed
-- history. Leave the ordinary recurrence validator and cross-series checks intact.
begin;
set local lock_timeout='5s';
do $install$
declare
 hours text:=pg_get_functiondef('public.validate_recurring_calendar_hours(uuid,uuid)'::regprocedure);
 reservations text:=pg_get_functiondef('public.validate_recurring_calendar_reservations(uuid,uuid)'::regprocedure);
 writer text:=pg_get_functiondef('public.change_private_makeup(uuid,uuid,text,uuid,uuid,uuid,timestamp,uuid)'::regprocedure);
 scan constant text:=$sql$WHERE series_id=p_series AND tenant_id=p_tenant AND status='confirmed' LOOP$sql$;
 call_hours constant text:='PERFORM public.validate_recurring_calendar_hours(p_tenant,p_series);';
 call_check constant text:='perform public.validate_recurring_calendar_reservations(p_tenant,s.id);';
begin
 if (length(hours)-length(replace(hours,scan,'')))<>length(scan)
   or (length(reservations)-length(replace(reservations,call_hours,'')))<>length(call_hours)
   or (length(writer)-length(replace(writer,call_check,'')))<>length(call_check)
   or position('public.is_private_absence' in writer)=0
   or position('public.validate_operational_admin' in reservations)=0
   or position('Calendar resource overlap' in reservations)=0
   then raise exception 'Review private booking validator predecessors'; end if;

 -- CREATE (without OR REPLACE) prevents overwriting an existing private helper.
 hours:=replace(hours,'CREATE OR REPLACE FUNCTION public.validate_recurring_calendar_hours(',
   'CREATE FUNCTION public.validate_private_makeup_hours(');
 reservations:=replace(reservations,'CREATE OR REPLACE FUNCTION public.validate_recurring_calendar_reservations(',
   'CREATE FUNCTION public.validate_private_makeup_reservations(');
 if position('CREATE FUNCTION public.validate_private_makeup_hours(' in hours)<>1
    or position('CREATE FUNCTION public.validate_private_makeup_reservations(' in reservations)<>1
    then raise exception 'Unexpected calendar signatures'; end if;
 execute replace(hours,scan,$sql$WHERE series_id=p_series AND tenant_id=p_tenant AND status='confirmed'
    AND wall_start+duration_minutes*interval '1 minute' > (statement_timestamp() at time zone s.timezone) LOOP$sql$);
 execute replace(reservations,call_hours,'PERFORM public.validate_private_makeup_hours(p_tenant,p_series);');
 execute replace(writer,call_check,'perform public.validate_private_makeup_reservations(p_tenant,s.id);');
end $install$;
revoke all on function public.validate_private_makeup_hours(uuid,uuid),
 public.validate_private_makeup_reservations(uuid,uuid) from public,anon,authenticated,service_role;
commit;
