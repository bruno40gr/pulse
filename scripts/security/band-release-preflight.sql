-- READ ONLY. Run only through an enforced read-only production connection.
-- No customer rows, function bodies, settings contents or credentials returned.
-- Results are evidence to review, NOT a boolean deployment authorization.
-- Submit EACH semicolon-delimited SELECT independently when the query transport
-- returns only its final result set. A successful batch is not complete evidence.
SELECT current_user AS database_role,
  current_setting('transaction_read_only') AS transaction_read_only,
  current_setting('server_version') AS server_version;

WITH expected(signature,needle) AS (VALUES
  ('public.provision_operational_calendar(uuid,uuid,text,uuid,jsonb)',
    'INSERT INTO public.operational_calendar_segments VALUES(series,start_date,'),
  ('public.validate_operational_reservations_before_admin(uuid,uuid)',
    'THEN RAISE EXCEPTION ''Outside teacher availability''; END IF;'),
  ('public.validate_operational_reservations_before_admin(uuid,uuid)',
    'IF jsonb_typeof(blocks) IS DISTINCT FROM ''array'' OR NOT EXISTS(')
)
SELECT signature,needle,
  CASE WHEN pg_catalog.to_regprocedure(signature) IS NULL THEN NULL
    ELSE (length(pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure(signature)))
      -length(replace(pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure(signature)),needle,'')))/length(needle)
  END AS exact_matches_expected_one
FROM expected;

WITH expected(signature) AS (VALUES
  ('public.remove_band_member_with_calendar(uuid,uuid,text,uuid,text,text,text,uuid[])'),
  ('public.validate_band_classes(uuid,jsonb)'),
  ('public.guard_band_class_enrollment()'),
  ('public.guard_scheduled_band_roster()'),
  ('public.validate_operational_setup_before_weekly(uuid,jsonb)'),
  ('public.validate_operational_setup_before_band_classes(uuid,jsonb)')
)
SELECT signature,pg_catalog.to_regprocedure(signature) IS NOT NULL AS installed
FROM expected;

WITH expected(needle) AS (VALUES
  ('FROM public.operational_calendar_segments seg WHERE seg.series_id=s.id'),
  ('FROM public.operational_calendar_occurrences o WHERE o.series_id=s.id')
), installed AS (
  SELECT pg_catalog.regexp_replace(pg_catalog.pg_get_functiondef(
    pg_catalog.to_regprocedure('public.read_operational_calendar_series(uuid,uuid,text,uuid,boolean)')),
    '[[:space:]]+', '', 'g') AS definition
)
SELECT needle,coalesce(position(pg_catalog.regexp_replace(needle,'[[:space:]]+','','g')
  IN definition)>0,false) AS hosted_reader_alias_alignment_present
FROM expected CROSS JOIN installed;

SELECT p.proname,pg_catalog.pg_get_function_identity_arguments(p.oid) AS arguments,
  pg_catalog.md5(pg_catalog.pg_get_functiondef(p.oid)) AS definition_md5,
  p.prosecdef AS security_definer,p.proconfig AS function_configuration,
  pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
  pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
  pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE') AS service_execute
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN (
  'operational_onboarding_gateway','validate_operational_setup',
  'validate_operational_reservations','validate_operational_reservations_before_admin',
  'native_enrollment_gateway','remove_band_member_with_calendar',
  'validate_band_classes','guard_band_class_enrollment','guard_scheduled_band_roster')
ORDER BY p.proname,arguments;

SELECT c.relname AS table_name,c.relrowsecurity AS rls_enabled,
  pg_catalog.has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE') AS authenticated_any_write,
  pg_catalog.has_table_privilege('service_role',c.oid,'INSERT,UPDATE,DELETE') AS service_any_write
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind='r' AND c.relname IN (
  'academy_workspaces','operational_resource_bindings',
  'operational_calendar_series','operational_calendar_occurrences',
  'operational_calendar_recurrences','operational_enrollment_lifecycles',
  'operational_subscription_freezes')
ORDER BY c.relname;

SELECT
  (SELECT count(*) FROM public.operational_resource_bindings WHERE tenant_id='00000000-0000-0000-0000-000000000001') AS saved_bindings,
  (SELECT count(*) FROM public.operational_calendar_series WHERE tenant_id='00000000-0000-0000-0000-000000000001') AS calendar_series,
  (SELECT count(*) FROM public.operational_calendar_occurrences WHERE tenant_id='00000000-0000-0000-0000-000000000001') AS calendar_occurrences,
  count(*) FILTER (WHERE status='active' AND nullif(custom_fields->>'subscription_id','') IS NULL) AS preserve_active_without_subscription,
  count(*) FILTER (WHERE status='active' AND nullif(custom_fields->>'subscription_id','') IS NULL
    AND lower(coalesce(custom_fields->>'status','')) IN ('ended','inactive','archived','cancelled','canceled')) AS preserve_ended_markers
FROM public.enrollments WHERE tenant_id='00000000-0000-0000-0000-000000000001';