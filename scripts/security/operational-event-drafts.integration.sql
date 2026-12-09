-- Run only in a disposable database after migrations 007 and 008.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO public.tenants(id,name) VALUES ('ed780000-0000-0000-0000-000000000001','Draft school'),('ed780000-0000-0000-0000-000000000002','Other draft school');
INSERT INTO public.people(id,tenant_id,first_name,last_name) VALUES ('ed780000-0000-0000-0000-000000000010','ed780000-0000-0000-0000-000000000001','Draft','Owner');
INSERT INTO public.roles(id,tenant_id,key,name) VALUES ('ed780000-0000-0000-0000-000000000020','ed780000-0000-0000-0000-000000000001','owner','Owner');
INSERT INTO public.tenant_memberships(id,tenant_id,person_id,role_id,status) VALUES ('ed780000-0000-0000-0000-000000000030','ed780000-0000-0000-0000-000000000001','ed780000-0000-0000-0000-000000000010','ed780000-0000-0000-0000-000000000020','active');
SET LOCAL ROLE service_role;
DO $$
DECLARE tenant uuid:='ed780000-0000-0000-0000-000000000001'; actor uuid:='ed780000-0000-0000-0000-000000000030';
  id uuid:='ed780000-0000-0000-0000-000000000050'; state jsonb; result jsonb;
BEGIN
  ASSERT NOT has_table_privilege('service_role','public.operational_event_drafts','SELECT');
  ASSERT NOT has_function_privilege('authenticated','public.manage_operational_event_draft(uuid,uuid,text,uuid,jsonb,bigint)','EXECUTE');
  state:=jsonb_build_object('id',id,'published',false,'name','Winter Camp','image','data:image/png;base64,fixture',
    'activities','[{"id":"session","rooms":["studio","hall"],"capacity":12}]'::jsonb,
    'dailySchedule','{"days":["Monday","Wednesday"],"from":"09:00","to":"12:00"}'::jsonb,
    'price','200','waiver','School agreement');
  result:=public.manage_operational_event_draft(tenant,actor,'supabase',id,state,0);
  ASSERT result->>'revision'='1' AND result->'state'=state;
  ASSERT NOT result ? 'tenant_id';
  ASSERT public.manage_operational_event_draft(tenant,actor,'supabase',id)->'state'=state;
  ASSERT jsonb_array_length(public.manage_operational_event_draft(tenant,actor,'supabase')->'drafts')=1;
  BEGIN
    PERFORM public.manage_operational_event_draft(tenant,actor,'supabase',id,state,0);
    RAISE EXCEPTION 'Stale draft accepted';
  EXCEPTION WHEN SQLSTATE 'P0003' THEN NULL; END;
  BEGIN
    PERFORM public.manage_operational_event_draft(tenant,actor,'supabase',id,state||'{"published":true}'::jsonb,1);
    RAISE EXCEPTION 'Publishing accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  BEGIN
    PERFORM public.manage_operational_event_draft('ed780000-0000-0000-0000-000000000002',actor,'supabase',id);
    RAISE EXCEPTION 'Cross-school access accepted';
  EXCEPTION WHEN OTHERS THEN ASSERT SQLERRM<>'Cross-school access accepted'; END;
  result:=public.manage_operational_event_draft(tenant,actor,'supabase',id,state||'{"name":"Updated camp"}'::jsonb,1);
  ASSERT result->>'revision'='2' AND result#>>'{state,name}'='Updated camp';
END;
$$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.operational_event_draft_changes WHERE tenant_id='ed780000-0000-0000-0000-000000000001')=2;
  ASSERT NOT EXISTS (SELECT 1 FROM public.operational_events WHERE tenant_id='ed780000-0000-0000-0000-000000000001');
END $$;
ROLLBACK;