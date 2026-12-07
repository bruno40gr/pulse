-- Owner-reviewed shared class memberships. Existing enrollment rows are linked,
-- never synthesized, ended or reassigned here. No population or enablement.
BEGIN;
CREATE OR REPLACE FUNCTION public.validate_band_classes(p_tenant uuid,p_setup jsonb)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE policy jsonb; rule jsonb; member jsonb; other jsonb; b jsonb; room jsonb; teacher jsonb;
  service jsonb; blocks jsonb; d date; first_min int; last_min int; headcount int; overrides int;
BEGIN
  policy := (p_setup#>>'{calendarPolicy,0,values,policy}')::jsonb;
  FOR rule IN SELECT * FROM jsonb_array_elements(coalesce(policy->'weekly_commitments','[]')) LOOP
    IF rule ? 'cancelled_dates' THEN
      IF jsonb_typeof(rule->'cancelled_dates') IS DISTINCT FROM 'array' OR jsonb_array_length(rule->'cancelled_dates')>1000
        OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(rule->'cancelled_dates') x GROUP BY x HAVING count(*)>1)
        THEN RAISE EXCEPTION 'Invalid cancelled class dates'; END IF;
      FOR b IN SELECT * FROM jsonb_array_elements(rule->'cancelled_dates') LOOP
        IF trim(b::text,'"') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR (b#>>'{}')::date<(rule->>'starts_on')::date
          OR (rule->>'ends_on' IS NOT NULL AND (b#>>'{}')::date>(rule->>'ends_on')::date)
          OR extract(dow FROM (b#>>'{}')::date)::int<>(rule->>'weekday')::int THEN RAISE EXCEPTION 'Choose actual class dates to cancel'; END IF;
      END LOOP;
    END IF;
    IF NOT rule ? 'members' THEN CONTINUE; END IF;
    IF jsonb_typeof(rule->'members') IS DISTINCT FROM 'array' OR jsonb_array_length(rule->'members')>500
      OR EXISTS(SELECT 1 FROM jsonb_array_elements(rule->'members') m GROUP BY m->>'enrollment_id' HAVING count(*)>1)
      THEN RAISE EXCEPTION 'Invalid class memberships'; END IF;
    SELECT s INTO service FROM jsonb_array_elements(p_setup->'services') s WHERE s->>'id'=rule->>'service_id';
    IF service IS NULL OR NOT coalesce(nullif(service#>>'{values,formats}',''),'[]')::jsonb ?| ARRAY['group','semi']
      OR NOT EXISTS(SELECT 1 FROM regexp_split_to_table(coalesce(service#>>'{values,durations}',''),',\s*') x WHERE trim(x)=(rule->>'duration_minutes'))
      THEN RAISE EXCEPTION 'Choose a configured shared service and duration'; END IF;
    SELECT t INTO teacher FROM jsonb_array_elements(p_setup->'teachers') t WHERE t->>'id'=rule->>'teacher_person_id';
    IF NOT coalesce(nullif(teacher#>>'{values,serviceIds}',''),'[]')::jsonb ? (rule->>'service_id') THEN RAISE EXCEPTION 'Class teacher service qualification required'; END IF;
    SELECT r INTO room FROM jsonb_array_elements(p_setup->'locations') l CROSS JOIN LATERAL jsonb_array_elements(l->'rooms') r WHERE l->>'id'=rule->>'location_id' AND r->>'id'=rule->>'room_id';
    IF coalesce(room->>'capacity','')='' OR (room->'allServices' IS DISTINCT FROM 'true' AND NOT (room->'serviceIds') ? (rule->>'service_id')) THEN RAISE EXCEPTION 'Exact suitable class room capacity required'; END IF;
    FOR member IN SELECT * FROM jsonb_array_elements(rule->'members') LOOP
      IF coalesce(member->>'from','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR NOT member ? 'through'
        OR (member->>'from')::date<(rule->>'starts_on')::date
        OR (member->>'through' IS NOT NULL AND (member->>'through' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR (member->>'through')::date<(member->>'from')::date))
        THEN RAISE EXCEPTION 'Invalid class membership dates'; END IF;
      -- Ensemble identity must be explicit on the existing enrollment. Instrument
      -- tracks, subscription teacher names and recovered suggestions are not links.
      IF (SELECT count(*) FROM public.enrollments e JOIN public.students s ON s.id=e.student_id AND s.tenant_id=e.tenant_id
        JOIN public.people p ON p.id=s.person_id AND p.tenant_id=s.tenant_id
        WHERE e.tenant_id=p_tenant AND e.id::text=member->>'enrollment_id' AND p.id::text=member->>'person_id'
          AND ((e.status IN ('active','pending') AND lower(coalesce(e.custom_fields->>'status',''))<>'ended')
            OR least(coalesce((member->>'through')::date,'infinity'::date),coalesce((rule->>'ends_on')::date,'infinity'::date))<current_date)
          AND (e.service_type='band' OR concat_ws(' ',e.instrument,e.plan_name) ~* '\m(guitar|drums|voice|bass)\s+101\M')
          AND (e.custom_fields->>'band_name'=rule->>'ensemble' OR to_jsonb(e)->>'session_name'=rule->>'ensemble'))<>1
        THEN RAISE EXCEPTION 'Choose the current native Band enrollment for this ensemble'; END IF;
    END LOOP;
    FOR b IN SELECT x FROM jsonb_array_elements(policy->'blocks') x WHERE left(x->>'id',length('weekly:'||(rule->>'id')||':'))='weekly:'||(rule->>'id')||':' LOOP
      d := (b->>'start')::timestamp::date;
      SELECT count(*)+1 INTO headcount FROM jsonb_array_elements(rule->'members') m WHERE (m->>'from')::date<=d AND (m->>'through' IS NULL OR (m->>'through')::date>=d);
      IF headcount>(room->>'capacity')::int THEN RAISE EXCEPTION 'Band room capacity exceeded including teacher'; END IF;
      IF EXISTS(SELECT 1 FROM jsonb_array_elements(rule->'members') m WHERE (m->>'from')::date<=d AND (m->>'through' IS NULL OR (m->>'through')::date>=d) GROUP BY m->>'person_id' HAVING count(*)>1) THEN RAISE EXCEPTION 'Student counted twice in class'; END IF;
      first_min:=extract(hour FROM (b->>'start')::timestamp)::int*60+extract(minute FROM (b->>'start')::timestamp)::int;
      last_min:=first_min+(rule->>'duration_minutes')::int;
      blocks:=coalesce(nullif(teacher#>>'{values,availability}',''),'[]')::jsonb;
      SELECT count(*) INTO overrides FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,availabilityWeeks}',''),'[]')::jsonb) w WHERE (w->>'week')::date=(SELECT max((x->>'week')::date) FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,availabilityWeeks}',''),'[]')::jsonb) x WHERE (x->>'week')::date<=d);
      IF overrides>1 THEN RAISE EXCEPTION 'Ambiguous class teacher week'; END IF;
      IF overrides=1 THEN SELECT w->'blocks' INTO blocks FROM jsonb_array_elements((teacher#>>'{values,availabilityWeeks}')::jsonb) w WHERE (w->>'week')::date<=d ORDER BY w->>'week' DESC LIMIT 1; END IF;
      SELECT count(*) INTO overrides FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,availabilityOverrides}',''),'[]')::jsonb) w WHERE w->>'date'=d::text;
      IF overrides>1 THEN RAISE EXCEPTION 'Ambiguous class teacher date'; END IF;
      IF overrides=1 THEN SELECT w->'blocks' INTO blocks FROM jsonb_array_elements((teacher#>>'{values,availabilityOverrides}')::jsonb) w WHERE w->>'date'=d::text; END IF;
      IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(blocks) x WHERE coalesce((x->>'day')::int,extract(isodow FROM d)::int-1)=extract(isodow FROM d)::int-1 AND (x->>'from')::int<=first_min AND (x->>'to')::int>=last_min) THEN RAISE EXCEPTION 'Class outside teacher availability'; END IF;
      IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(nullif(teacher#>>'{values,timeOff}',''),'[]')::jsonb) x WHERE d BETWEEN (x->>'start')::date AND (x->>'end')::date AND (x->'allDay'='true' OR int4range(first_min,last_min,'[)') && int4range((x->>'from')::int,(x->>'to')::int,'[)'))) THEN RAISE EXCEPTION 'Class teacher time off'; END IF;
      IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_setup->'policies') p WHERE (nullif(p#>>'{values,start}','') IS NOT NULL AND d BETWEEN (p#>>'{values,start}')::date AND (p#>>'{values,end}')::date)
        OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(nullif(p#>>'{values,closures}',''),'[]')::jsonb) c WHERE d BETWEEN (c->>'start')::date AND (c->>'end')::date AND c->>'location' IN ('all',rule->>'location_id'))) THEN RAISE EXCEPTION 'Class during school closure'; END IF;
      IF EXISTS(SELECT 1 FROM public.operational_calendar_occurrences o JOIN public.operational_calendar_series s ON s.id=o.series_id AND s.tenant_id=o.tenant_id
        JOIN public.students st ON st.id=s.student_id AND st.tenant_id=s.tenant_id
        LEFT JOIN public.operational_resource_bindings rb ON rb.tenant_id=o.tenant_id AND rb.calendar_location=o.location AND rb.calendar_room=o.room
        WHERE o.tenant_id=p_tenant AND o.status='confirmed'
          AND (o.teacher_person_id::text=rule->>'teacher_person_id' OR (rb.location_id=rule->>'location_id' AND rb.room_id=rule->>'room_id')
            OR EXISTS(SELECT 1 FROM jsonb_array_elements(rule->'members') m WHERE m->>'person_id'=st.person_id::text AND (m->>'from')::date<=d AND (m->>'through' IS NULL OR (m->>'through')::date>=d)))
          AND (s.timezone IS DISTINCT FROM p_setup#>>'{school,0,values,timezone}' OR tsrange(o.wall_start,o.wall_start+o.duration_minutes*interval '1 minute','[)') && tsrange((b->>'start')::timestamp,(b->>'end')::timestamp,'[)')))
        THEN RAISE EXCEPTION 'Band class conflicts with a student, teacher or room booking'; END IF;
      FOR other IN SELECT * FROM jsonb_array_elements(coalesce(policy->'weekly_commitments','[]')) r WHERE r->>'id'<>rule->>'id' AND r ? 'members' LOOP
        IF EXISTS(SELECT 1 FROM jsonb_array_elements(policy->'blocks') x WHERE left(x->>'id',length('weekly:'||(other->>'id')||':'))='weekly:'||(other->>'id')||':'
          AND tsrange((x->>'start')::timestamp,(x->>'end')::timestamp,'[)') && tsrange((b->>'start')::timestamp,(b->>'end')::timestamp,'[)')
          AND EXISTS(SELECT 1 FROM jsonb_array_elements(rule->'members') m JOIN jsonb_array_elements(other->'members') n ON m->>'person_id'=n->>'person_id'
            WHERE (m->>'from')::date<=d AND (m->>'through' IS NULL OR (m->>'through')::date>=d) AND (n->>'from')::date<=(x->>'start')::timestamp::date AND (n->>'through' IS NULL OR (n->>'through')::date>=(x->>'start')::timestamp::date)))
          THEN RAISE EXCEPTION 'Student has overlapping Band classes'; END IF;
      END LOOP;
    END LOOP;
  END LOOP;
END;
$$;

DO $rename$ BEGIN IF to_regprocedure('public.validate_operational_setup(uuid,jsonb)') IS NOT NULL AND to_regprocedure('public.validate_operational_setup_before_band_classes(uuid,jsonb)') IS NULL THEN ALTER FUNCTION public.validate_operational_setup(uuid,jsonb) RENAME TO validate_operational_setup_before_band_classes; END IF; END $rename$;
CREATE OR REPLACE FUNCTION public.validate_operational_setup(p_tenant uuid,p_setup jsonb)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE previous jsonb; old_rule jsonb; new_rule jsonb; old_member jsonb;
BEGIN
  PERFORM public.validate_operational_setup_before_band_classes(p_tenant,p_setup);
  SELECT (state#>>'{setup,calendarPolicy,0,values,policy}')::jsonb INTO previous FROM public.academy_workspaces WHERE tenant_id=p_tenant;
  FOR old_rule IN SELECT * FROM jsonb_array_elements(coalesce(previous->'weekly_commitments','[]')) r WHERE r ? 'members' LOOP
    SELECT r INTO new_rule FROM jsonb_array_elements(((p_setup#>>'{calendarPolicy,0,values,policy}')::jsonb)->'weekly_commitments') r WHERE r->>'id'=old_rule->>'id';
    IF new_rule IS NULL OR NOT new_rule ? 'members' OR (new_rule-ARRAY['members','cancelled_dates','ends_on','service_id']) IS DISTINCT FROM (old_rule-ARRAY['members','cancelled_dates','ends_on','service_id'])
      THEN RAISE EXCEPTION 'Keep class history; end this class and review a future class separately'; END IF;
    FOR old_member IN SELECT * FROM jsonb_array_elements(old_rule->'members') LOOP
      IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(new_rule->'members') m WHERE m->>'enrollment_id'=old_member->>'enrollment_id' AND m->>'person_id'=old_member->>'person_id' AND m->>'from'=old_member->>'from')
        THEN RAISE EXCEPTION 'Keep membership history; choose a last class date'; END IF;
    END LOOP;
  END LOOP;
  PERFORM public.validate_band_classes(p_tenant,p_setup);
END;
$$;

-- Both private preview/apply and recurrence/correction writers already call this
-- authority under calendar/workspace locks. Protect students in both directions.
DO $rename$ BEGIN IF to_regprocedure('public.validate_operational_reservations(uuid,uuid)') IS NOT NULL AND to_regprocedure('public.validate_operational_reservations_before_band_classes(uuid,uuid)') IS NULL THEN ALTER FUNCTION public.validate_operational_reservations(uuid,uuid) RENAME TO validate_operational_reservations_before_band_classes; END IF; END $rename$;
CREATE OR REPLACE FUNCTION public.validate_operational_reservations(p_tenant uuid,p_series uuid)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE setup jsonb;
BEGIN
  PERFORM public.validate_operational_reservations_before_band_classes(p_tenant,p_series);
  SELECT state->'setup' INTO setup FROM public.academy_workspaces WHERE tenant_id=p_tenant;
  PERFORM public.validate_band_classes(p_tenant,setup);
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_band_class_enrollment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE setup jsonb; target uuid;
BEGIN
  target:=coalesce(NEW.tenant_id,OLD.tenant_id);
  -- Same calendar-before-workspace lock order as every scheduling writer.
  LOCK TABLE public.operational_calendar_series,public.operational_calendar_segments,public.operational_calendar_occurrences,public.operational_calendar_changes IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.academy_workspaces IN SHARE MODE;
  SELECT state->'setup' INTO setup FROM public.academy_workspaces WHERE tenant_id=target;
  IF setup IS NOT NULL THEN PERFORM public.validate_band_classes(target,setup); END IF;
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER protect_band_class_enrollment AFTER UPDATE OR DELETE ON public.enrollments FOR EACH ROW EXECUTE FUNCTION public.guard_band_class_enrollment();
CREATE OR REPLACE TRIGGER protect_band_class_student AFTER UPDATE OR DELETE ON public.students FOR EACH ROW EXECUTE FUNCTION public.guard_band_class_enrollment();
-- Future recurrence generation takes a separate authority path in migration 022.
-- Wrap it when present; the bounded predecessor rehearsal does not install it.
DO $$
BEGIN
  IF to_regprocedure('public.validate_recurring_calendar_reservations(uuid,uuid)') IS NOT NULL THEN
    DO $rename$ BEGIN IF to_regprocedure('public.validate_recurring_calendar_reservations(uuid,uuid)') IS NOT NULL AND to_regprocedure('public.validate_recurring_calendar_reservations_before_band_classes(uuid,uuid)') IS NULL THEN ALTER FUNCTION public.validate_recurring_calendar_reservations(uuid,uuid) RENAME TO validate_recurring_calendar_reservations_before_band_classes; END IF; END $rename$;
    EXECUTE $fn$CREATE OR REPLACE FUNCTION public.validate_recurring_calendar_reservations(p_tenant uuid,p_series uuid)
      RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $body$
      DECLARE setup jsonb;
      BEGIN
        PERFORM public.validate_recurring_calendar_reservations_before_band_classes(p_tenant,p_series);
        SELECT state->'setup' INTO setup FROM public.academy_workspaces WHERE tenant_id=p_tenant;
        PERFORM public.validate_band_classes(p_tenant,setup);
      END;
      $body$ $fn$;
    REVOKE ALL ON FUNCTION public.validate_recurring_calendar_reservations(uuid,uuid),public.validate_recurring_calendar_reservations_before_band_classes(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.validate_band_classes(uuid,jsonb),public.validate_operational_setup_before_band_classes(uuid,jsonb),public.validate_operational_setup(uuid,jsonb),public.validate_operational_reservations_before_band_classes(uuid,uuid),public.validate_operational_reservations(uuid,uuid),public.guard_band_class_enrollment() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;