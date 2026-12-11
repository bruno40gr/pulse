BEGIN;

ALTER TABLE public.tenant_student_photos DROP CONSTRAINT tenant_student_photos_approved_uses_check,
  ADD CONSTRAINT tenant_student_photos_approved_uses_check CHECK (approved_uses <@ ARRAY['website', 'print', 'social', 'advertising']),
  ADD COLUMN source_photo_id uuid;
ALTER TABLE public.tenant_student_photos ADD FOREIGN KEY (tenant_id, source_photo_id)
  REFERENCES public.tenant_student_photos(tenant_id, id) ON DELETE CASCADE;
CREATE INDEX tenant_student_photos_source ON public.tenant_student_photos(tenant_id, source_photo_id);

CREATE FUNCTION public.student_photo_sources(p_tenant uuid, p_photo uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SET search_path = public AS $$
  WITH RECURSIVE sources AS (
    SELECT id, source_photo_id FROM tenant_student_photos WHERE tenant_id = p_tenant AND id = p_photo
    UNION
    SELECT p.id, p.source_photo_id FROM tenant_student_photos p JOIN sources s ON p.id = s.source_photo_id
      WHERE p.tenant_id = p_tenant
  )
  SELECT id FROM sources;
$$;

CREATE FUNCTION public.student_photo_effective_uses(p_tenant uuid, p_photo uuid) RETURNS text[]
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT COALESCE(ARRAY(
    SELECT use FROM unnest(ARRAY['website','print','social','advertising']) AS allowed(use)
    WHERE EXISTS (SELECT 1 FROM tenant_student_photos WHERE tenant_id = p_tenant AND id = p_photo)
    AND NOT EXISTS (
      SELECT 1 FROM tenant_student_photos
      WHERE tenant_id = p_tenant AND id IN (SELECT student_photo_sources(p_tenant, p_photo))
      AND NOT approved_uses @> ARRAY[use]
    )
  ), '{}');
$$;

CREATE FUNCTION public.lock_student_photo_sources(p_tenant uuid, p_photo uuid) RETURNS void
LANGUAGE sql SET search_path = public AS $$
  SELECT FROM tenant_student_photos WHERE tenant_id = p_tenant AND id IN (SELECT student_photo_sources(p_tenant, p_photo))
  ORDER BY id FOR SHARE;
$$;

CREATE VIEW public.tenant_student_photos_eligible WITH (security_invoker = true) AS
 SELECT p.*, student_photo_effective_uses(p.tenant_id, p.id) AS effective_uses FROM tenant_student_photos p;
REVOKE ALL ON public.tenant_student_photos_eligible FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.tenant_student_photos_eligible TO service_role;

CREATE OR REPLACE FUNCTION public.store_student_photo_crop(p_tenant uuid, p_photo uuid, p_image text, p_use text) RETURNS uuid
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE crop_id uuid;
BEGIN
  PERFORM lock_student_photo_sources(p_tenant, p_photo);
  IF p_use IS NULL OR NOT student_photo_effective_uses(p_tenant, p_photo) @> ARRAY[p_use] THEN RETURN NULL; END IF;
  INSERT INTO tenant_student_photo_crops(tenant_id, photo_id, image_base64)
  VALUES (p_tenant, p_photo, p_image) RETURNING id INTO crop_id;
  RETURN crop_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.read_student_photo_crop(p_tenant uuid, p_crop uuid, p_use text DEFAULT NULL) RETURNS text
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT c.image_base64 FROM tenant_student_photo_crops c
    CROSS JOIN LATERAL (SELECT student_photo_effective_uses(c.tenant_id, c.photo_id) AS uses) eligibility
   WHERE c.tenant_id = p_tenant AND c.id = p_crop AND
     (CASE WHEN p_use IS NULL THEN cardinality(eligibility.uses) > 0 ELSE eligibility.uses @> ARRAY[p_use] END);
$$;

CREATE OR REPLACE FUNCTION public.check_student_photo_website_approval() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE selected uuid; selected_photo uuid;
BEGIN
  IF NEW.published IS NULL OR NEW.draft->>'status' IS DISTINCT FROM 'published' THEN RETURN NEW; END IF;
  FOR selected IN SELECT website_content_photo_crop_ids(NEW.published, NEW.tenant_id) ORDER BY 1 LOOP
    SELECT photo_id INTO selected_photo FROM tenant_student_photo_crops WHERE tenant_id = NEW.tenant_id AND id = selected;
    PERFORM lock_student_photo_sources(NEW.tenant_id, selected_photo);
    IF NOT student_photo_effective_uses(NEW.tenant_id, selected_photo) @> ARRAY['website'] THEN
      RAISE EXCEPTION 'A student photo is unavailable or is no longer approved for website use.' USING ERRCODE = 'P0787';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.student_photo_usage(p_tenant uuid, p_photo uuid)
RETURNS TABLE(id uuid, title text, kind text, in_draft boolean, published boolean)
LANGUAGE sql STABLE SET search_path = public AS $$
  WITH RECURSIVE versions AS (
    SELECT p_photo AS id
    UNION
    SELECT p.id FROM tenant_student_photos p JOIN versions v ON p.source_photo_id = v.id WHERE p.tenant_id = p_tenant
  )
  SELECT w.id, COALESCE(NULLIF(w.draft->>'title', ''), NULLIF(w.published->>'title', ''), 'Untitled draft'),
         COALESCE(w.draft->>'kind', w.published->>'kind'),
         COALESCE(bool_or(c.id = ANY(ARRAY(SELECT website_content_photo_crop_ids(w.draft, p_tenant)))), false),
         COALESCE(bool_or(c.id = ANY(ARRAY(SELECT website_content_photo_crop_ids(w.published, p_tenant)))), false)
  FROM website_content w
  JOIN tenant_student_photo_crops c ON c.tenant_id = w.tenant_id AND c.photo_id IN (SELECT versions.id FROM versions) AND
    (c.id = ANY(ARRAY(SELECT website_content_photo_crop_ids(w.draft, p_tenant))) OR
     c.id = ANY(ARRAY(SELECT website_content_photo_crop_ids(w.published, p_tenant))))
  WHERE w.tenant_id = p_tenant
  GROUP BY w.id, w.draft, w.published, w.updated_at
  ORDER BY w.updated_at DESC, w.id;
$$;

CREATE TABLE public.headliner_flyer_attempts (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES public.tenant_memberships(id),
  draft_id uuid NOT NULL,
  operation text NOT NULL CHECK (operation IN ('suggest', 'edit')),
  model text NOT NULL,
  source_photo_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  result text NOT NULL DEFAULT 'pending' CHECK (result IN ('pending','succeeded','failed')),
  usage jsonb,
  photo_preview text CHECK (char_length(photo_preview) BETWEEN 1 AND 1400000),
  saved_photo_id uuid,
  saved_crop_id uuid,
  PRIMARY KEY (tenant_id, id)
);
ALTER TABLE public.headliner_flyer_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.headliner_flyer_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.headliner_flyer_attempts TO service_role;
CREATE INDEX headliner_flyer_attempts_daily ON public.headliner_flyer_attempts(tenant_id, operation, created_at);
CREATE INDEX headliner_flyer_previews_expiry ON public.headliner_flyer_attempts(created_at) WHERE photo_preview IS NOT NULL;

CREATE FUNCTION public.reserve_headliner_flyer_attempt(
  p_tenant uuid, p_actor uuid, p_draft uuid, p_operation text, p_model text, p_source uuid
) RETURNS uuid
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE attempt_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('headliner-flyer-' || p_tenant::text, 0));
  IF (SELECT count(*) FROM headliner_flyer_attempts
    WHERE tenant_id = p_tenant AND operation = p_operation AND created_at >= date_trunc('day', now(), 'UTC')) >= 10
  THEN RETURN NULL; END IF;
  IF p_operation = 'edit' THEN
    PERFORM lock_student_photo_sources(p_tenant, p_source);
    IF cardinality(student_photo_effective_uses(p_tenant, p_source)) = 0 THEN
      RAISE EXCEPTION 'Student photo unavailable' USING ERRCODE = 'P0787';
    END IF;
  END IF;
  UPDATE headliner_flyer_attempts SET photo_preview = NULL
    WHERE tenant_id = p_tenant AND created_at < now() - interval '30 minutes' AND photo_preview IS NOT NULL;
  INSERT INTO headliner_flyer_attempts(tenant_id,actor_id,draft_id,operation,model,source_photo_id)
  VALUES (p_tenant,p_actor,p_draft,p_operation,p_model,p_source) RETURNING id INTO attempt_id;
  RETURN attempt_id;
END;
$$;

CREATE FUNCTION public.save_headliner_photo_edit(
  p_tenant uuid, p_actor uuid, p_draft uuid, p_attempt uuid, p_title text, p_uses text[], p_note text
) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE attempt headliner_flyer_attempts%ROWTYPE; photo_id uuid; crop_id uuid;
BEGIN
  SELECT * INTO attempt FROM headliner_flyer_attempts
    WHERE tenant_id=p_tenant AND actor_id=p_actor AND draft_id=p_draft AND id=p_attempt AND operation='edit' FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF attempt.saved_photo_id IS NOT NULL THEN
    RETURN jsonb_build_object('photoId',attempt.saved_photo_id,'cropId',attempt.saved_crop_id,'title',
      (SELECT title FROM tenant_student_photos WHERE tenant_id=p_tenant AND id=attempt.saved_photo_id));
  END IF;
  IF attempt.result <> 'succeeded' OR attempt.photo_preview IS NULL OR attempt.created_at < now() - interval '30 minutes'
  THEN RETURN NULL; END IF;
  PERFORM lock_student_photo_sources(p_tenant, attempt.source_photo_id);
  IF cardinality(student_photo_effective_uses(p_tenant, attempt.source_photo_id)) = 0
     OR NOT student_photo_effective_uses(p_tenant, attempt.source_photo_id) @> p_uses THEN
    RAISE EXCEPTION 'Student photo unavailable for chosen approval' USING ERRCODE = 'P0787';
  END IF;
  INSERT INTO tenant_student_photos(tenant_id,source_photo_id,title,tags,approved_uses,approval_note,image_base64,content_type)
    SELECT p_tenant,id,p_title,tags,p_uses,p_note,attempt.photo_preview,'image/jpeg'
    FROM tenant_student_photos WHERE tenant_id=p_tenant AND id=attempt.source_photo_id RETURNING id INTO photo_id;
  IF cardinality(p_uses) > 0 THEN
    INSERT INTO tenant_student_photo_crops(tenant_id,photo_id,image_base64)
    VALUES(p_tenant,photo_id,attempt.photo_preview) RETURNING id INTO crop_id;
  END IF;
  UPDATE headliner_flyer_attempts SET photo_preview=NULL,saved_photo_id=photo_id,saved_crop_id=crop_id
    WHERE tenant_id=p_tenant AND id=p_attempt;
  RETURN jsonb_build_object('photoId',photo_id,'cropId',crop_id,'title',p_title);
END;
$$;

REVOKE ALL ON FUNCTION public.student_photo_sources(uuid,uuid), public.student_photo_effective_uses(uuid,uuid),
 public.lock_student_photo_sources(uuid,uuid), public.reserve_headliner_flyer_attempt(uuid,uuid,uuid,text,text,uuid),
 public.save_headliner_photo_edit(uuid,uuid,uuid,uuid,text,text[],text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.student_photo_sources(uuid,uuid), public.student_photo_effective_uses(uuid,uuid),
 public.lock_student_photo_sources(uuid,uuid), public.reserve_headliner_flyer_attempt(uuid,uuid,uuid,text,text,uuid),
 public.save_headliner_photo_edit(uuid,uuid,uuid,uuid,text,text[],text) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
