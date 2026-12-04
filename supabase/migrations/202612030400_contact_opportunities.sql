BEGIN;

-- Staff-initiated opportunity for selected contacts, beyond Band only. The link
-- table predates general use: it maps one person to one lead opportunity and is
-- shared with the Band path, so dedupe stays consistent across both.
-- Apply to the ODEON database (the only live database). Person IDs are verified
-- by the authorized API.
-- The link table arrives with the Band migrations; create it here only if this
-- database never received them, so the function cannot fail on a missing relation.
DO $$ BEGIN
  IF to_regclass('public.contact_band_opportunity_links') IS NULL THEN
    CREATE TABLE public.contact_band_opportunity_links (
      tenant_id uuid NOT NULL,
      person_id uuid NOT NULL,
      lead_id uuid NOT NULL REFERENCES public.lead_intakes(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (tenant_id, person_id, lead_id),
      UNIQUE (tenant_id, lead_id)
    );
    ALTER TABLE public.contact_band_opportunity_links ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public.contact_band_opportunity_links FROM PUBLIC, anon, authenticated;
    GRANT ALL ON public.contact_band_opportunity_links TO service_role;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.create_contact_opportunities(p_tenant uuid, p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE item jsonb; person uuid; student_name text; intake text; program text; service text;
  contact uuid; lead uuid; output jsonb := '[]'::jsonb; existing_ids uuid[];
BEGIN
  IF p_tenant IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Invalid selection';
  END IF;
  -- Same tenant lock as the Band path: both write the shared link table, so two
  -- concurrent staff submissions cannot create duplicate open opportunities.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant::text || ':band-opportunity', 0));
  IF (SELECT count(*) FROM jsonb_array_elements(p_items)) <> (SELECT count(DISTINCT x->>'person_id') FROM jsonb_array_elements(p_items) x) THEN
    RAISE EXCEPTION 'Duplicate selection';
  END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    person := (item->>'person_id')::uuid;
    student_name := trim(coalesce(item->>'name', ''));
    intake := item->>'intake_type';
    program := nullif(trim(coalesce(item->>'program_label', '')), '');
    service := nullif(trim(coalesce(item->>'service_label', '')), '');
    IF person IS NULL OR student_name IS NULL OR student_name = '' OR length(student_name) > 250 THEN
      RAISE EXCEPTION 'Invalid student';
    END IF;
    IF intake IS NULL OR intake NOT IN ('lesson_inquiry', 'service_inquiry') OR (program IS NULL AND service IS NULL) THEN
      RAISE EXCEPTION 'Invalid opportunity';
    END IF;
    IF program IS NOT NULL AND length(program) > 200 OR service IS NOT NULL AND length(service) > 200 THEN
      RAISE EXCEPTION 'Invalid opportunity';
    END IF;
    -- One open opportunity per person and chosen programme/service.
    SELECT array_agg(l.id) INTO existing_ids FROM public.contact_band_opportunity_links link
      JOIN public.lead_intakes l ON l.id = link.lead_id AND l.tenant_id = link.tenant_id
      WHERE link.tenant_id = p_tenant AND link.person_id = person
        AND l.status NOT IN ('won', 'lost', 'ghosted_us', 'ghosted', 'spam')
        AND l.intake_type = intake
        AND coalesce(l.program_label, '') = coalesce(program, '')
        AND coalesce(l.service_label, '') = coalesce(service, '');
    IF coalesce(array_length(existing_ids, 1), 0) > 0 THEN
      output := output || jsonb_build_array(jsonb_build_object('person_id', person, 'result', 'existing', 'lead_ids', to_jsonb(existing_ids)));
      CONTINUE;
    END IF;
    -- Legacy lead UI requires a CRM contact; this is a name-only display shell,
    -- not a new Contacts person or a copy of phone, email, status or enrollment.
    INSERT INTO public.crm_contacts (tenant_id, full_name, contact_kind, lifecycle_stage)
      VALUES (p_tenant, student_name, 'lead', 'new') RETURNING id INTO contact;
    INSERT INTO public.lead_intakes (tenant_id, contact_id, intake_type, source_system, source_form, program_label, service_label, payload)
      VALUES (p_tenant, contact, intake, 'pulse-manual', 'contact-opportunity', program, service,
        jsonb_build_object('student_name', student_name, 'opportunity_origin', 'staff_initiated')
          || CASE WHEN lower(coalesce(program, '')) = 'band' THEN jsonb_build_object('service_type', 'band') ELSE '{}'::jsonb END)
      RETURNING id INTO lead;
    INSERT INTO public.contact_band_opportunity_links (tenant_id, person_id, lead_id) VALUES (p_tenant, person, lead);
    output := output || jsonb_build_array(jsonb_build_object('person_id', person, 'result', 'created', 'lead_ids', jsonb_build_array(lead)));
  END LOOP;
  RETURN output;
END;
$$;
REVOKE ALL ON FUNCTION public.create_contact_opportunities(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_contact_opportunities(uuid, jsonb) TO service_role;

COMMIT;
