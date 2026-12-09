BEGIN;

ALTER TABLE public.operational_admin_assignments
  DROP CONSTRAINT operational_admin_assignments_duration_minutes_check,
  DROP CONSTRAINT operational_admin_assignments_starts_at_check,
  ADD CONSTRAINT operational_admin_assignments_duration_minutes_check CHECK (
    duration_minutes BETWEEN 10 AND 960 AND duration_minutes % 10 = 0
    AND (duration_minutes >= 30 OR responsibility_id = 'duty-cover-break')
  ),
  ADD CONSTRAINT operational_admin_assignments_starts_at_check CHECK (
    extract(second FROM starts_at) = 0 AND extract(minute FROM starts_at)::int % 10 = 0
  );

-- Widen only the writer's wall-clock input grammar. Keep the current writer's
-- authorization, privileges, auditing and conflict checks intact.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.write_operational_admin(uuid,uuid,text,jsonb)'::regprocedure);
  old_clock text := '^([01][0-9]|2[0-3]):(00|30):00$';
  new_clock text := '^([01][0-9]|2[0-3]):[0-5]0:00$';
BEGIN
  IF strpos(definition, new_clock) = 0 THEN
    IF length(definition) - length(replace(definition, old_clock, '')) <> length(old_clock) THEN
      RAISE EXCEPTION 'Unexpected Admin duty writer clock validation; review before applying';
    END IF;
    EXECUTE replace(definition, old_clock, new_clock);
  END IF;
END;
$migration$;

COMMIT;