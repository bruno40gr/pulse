BEGIN;

CREATE FUNCTION public.list_operational_events(
  p_tenant uuid, p_actor uuid, p_auth_source text, p_offset integer DEFAULT 0
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM public.operational_enrollment_member(p_tenant, p_actor, p_auth_source);
  RETURN coalesce((
    SELECT jsonb_agg(to_jsonb(e) - 'tenant_id' ORDER BY e.starts_on DESC, e.starts_at DESC, e.id)
    FROM (
      SELECT * FROM public.operational_events
      WHERE tenant_id = p_tenant
      ORDER BY starts_on DESC, starts_at DESC, id
      LIMIT 51 OFFSET greatest(p_offset, 0)
    ) e
  ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.list_operational_events(uuid, uuid, text, integer)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_operational_events(uuid, uuid, text, integer) TO service_role;

COMMIT;