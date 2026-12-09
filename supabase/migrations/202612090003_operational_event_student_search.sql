BEGIN;

CREATE FUNCTION public.search_operational_event_students(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_event uuid, p_query text
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_query text := lower(btrim(p_query));
BEGIN
  PERFORM public.operational_enrollment_member(p_tenant, p_actor, p_auth_source);
  IF NOT EXISTS (SELECT 1 FROM public.operational_events WHERE tenant_id = p_tenant AND id = p_event) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Event unavailable';
  END IF;
  IF v_query IS NULL OR length(v_query) NOT BETWEEN 2 AND 100 THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN coalesce((
    SELECT jsonb_agg(to_jsonb(candidate) ORDER BY candidate.last_name, candidate.first_name, candidate.student_id)
    FROM (
      SELECT s.id AS student_id, p.first_name, p.last_name,
        r.student_id IS NOT NULL AS enrolled
      FROM public.students s
      JOIN public.people p ON p.tenant_id = s.tenant_id AND p.id = s.person_id
      LEFT JOIN public.operational_event_students r
        ON r.tenant_id = s.tenant_id AND r.event_id = p_event AND r.student_id = s.id
      WHERE s.tenant_id = p_tenant
        AND strpos(lower(concat_ws(' ', p.first_name, p.last_name)), v_query) > 0
      ORDER BY p.last_name, p.first_name, s.id
      LIMIT 25
    ) candidate
  ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.search_operational_event_students(uuid, uuid, text, uuid, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_operational_event_students(uuid, uuid, text, uuid, text) TO service_role;

COMMIT;