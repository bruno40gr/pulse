BEGIN;

CREATE TABLE public.tenant_student_photos (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  tags text[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 12),
  approved_uses text[] NOT NULL DEFAULT '{}' CHECK (approved_uses <@ ARRAY['website', 'print']::text[]),
  approval_note text NOT NULL DEFAULT '' CHECK (char_length(approval_note) <= 2000),
  image_base64 text NOT NULL CHECK (char_length(image_base64) BETWEEN 1 AND 5592408),
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE public.tenant_student_photo_crops (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  photo_id uuid NOT NULL,
  image_base64 text NOT NULL CHECK (char_length(image_base64) BETWEEN 1 AND 5592408),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, photo_id) REFERENCES public.tenant_student_photos(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX tenant_student_photo_crops_photo ON public.tenant_student_photo_crops(tenant_id, photo_id);
CREATE INDEX tenant_student_photos_order ON public.tenant_student_photos(tenant_id, updated_at DESC, id);
ALTER TABLE public.tenant_student_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_student_photo_crops ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tenant_student_photos, public.tenant_student_photo_crops FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.tenant_student_photos TO service_role;
GRANT SELECT, INSERT ON public.tenant_student_photo_crops TO service_role;

CREATE FUNCTION public.store_student_photo_crop(p_tenant uuid, p_photo uuid, p_image text, p_use text) RETURNS uuid
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE crop_id uuid;
BEGIN
  PERFORM 1 FROM tenant_student_photos
   WHERE tenant_id = p_tenant AND id = p_photo AND p_use IN ('website', 'print') AND approved_uses @> ARRAY[p_use] FOR SHARE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO tenant_student_photo_crops(tenant_id, photo_id, image_base64)
  VALUES (p_tenant, p_photo, p_image) RETURNING id INTO crop_id;
  RETURN crop_id;
END;
$$;

CREATE FUNCTION public.read_student_photo_crop(p_tenant uuid, p_crop uuid, p_use text DEFAULT NULL) RETURNS text
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT c.image_base64 FROM tenant_student_photo_crops c
   JOIN tenant_student_photos p ON p.tenant_id = c.tenant_id AND p.id = c.photo_id
   WHERE c.tenant_id = p_tenant AND c.id = p_crop AND
     (CASE WHEN p_use IS NULL THEN cardinality(p.approved_uses) > 0 ELSE p.approved_uses @> ARRAY[p_use] END);
$$;

CREATE FUNCTION public.website_content_photo_crop_ids(p_item jsonb, p_tenant uuid) RETURNS SETOF uuid
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT DISTINCT substring(value FROM char_length(prefix) + 1)::uuid
  FROM (
    SELECT p_item->>'image' AS value
    UNION ALL SELECT p_item->>'artworkImage'
    UNION ALL SELECT image->>'src'
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_item->'bodyImages') = 'array'
        THEN p_item->'bodyImages' ELSE '[]'::jsonb END) image
  ) paths
  CROSS JOIN LATERAL (SELECT '/api/website-content/assets?tenant=' || p_tenant::text || '&crop=' AS prefix) account
  WHERE starts_with(value, prefix)
    AND substring(value FROM char_length(prefix) + 1) ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$';
$$;

CREATE FUNCTION public.student_photo_usage(p_tenant uuid, p_photo uuid)
RETURNS TABLE(id uuid, title text, kind text, in_draft boolean, published boolean)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT w.id, COALESCE(NULLIF(w.draft->>'title', ''), NULLIF(w.published->>'title', ''), 'Untitled draft'),
         COALESCE(w.draft->>'kind', w.published->>'kind'),
         COALESCE(bool_or(c.id = ANY(ARRAY(SELECT website_content_photo_crop_ids(w.draft, p_tenant)))), false),
         COALESCE(bool_or(c.id = ANY(ARRAY(SELECT website_content_photo_crop_ids(w.published, p_tenant)))), false)
  FROM website_content w
  JOIN tenant_student_photo_crops c ON c.tenant_id = w.tenant_id AND c.photo_id = p_photo AND
    (c.id = ANY(ARRAY(SELECT website_content_photo_crop_ids(w.draft, p_tenant))) OR
     c.id = ANY(ARRAY(SELECT website_content_photo_crop_ids(w.published, p_tenant))))
  WHERE w.tenant_id = p_tenant
  GROUP BY w.id, w.draft, w.published, w.updated_at
  ORDER BY w.updated_at DESC, w.id;
$$;

CREATE FUNCTION public.check_student_photo_website_approval() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE selected uuid;
BEGIN
  IF NEW.published IS NULL OR NEW.draft->>'status' IS DISTINCT FROM 'published' THEN RETURN NEW; END IF;
  FOR selected IN SELECT website_content_photo_crop_ids(NEW.published, NEW.tenant_id) ORDER BY 1 LOOP
    PERFORM 1 FROM tenant_student_photo_crops c
     JOIN tenant_student_photos p ON p.tenant_id = c.tenant_id AND p.id = c.photo_id
     WHERE c.tenant_id = NEW.tenant_id AND c.id = selected AND p.approved_uses @> ARRAY['website'] FOR SHARE OF p;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'A student photo is unavailable or is no longer approved for website use.' USING ERRCODE = 'P0787';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER website_content_check_student_photos
BEFORE INSERT OR UPDATE ON public.website_content
FOR EACH ROW EXECUTE FUNCTION public.check_student_photo_website_approval();

REVOKE ALL ON FUNCTION public.store_student_photo_crop(uuid, uuid, text, text),
  public.read_student_photo_crop(uuid, uuid, text), public.website_content_photo_crop_ids(jsonb, uuid),
  public.student_photo_usage(uuid, uuid), public.check_student_photo_website_approval() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.store_student_photo_crop(uuid, uuid, text, text),
  public.read_student_photo_crop(uuid, uuid, text), public.website_content_photo_crop_ids(jsonb, uuid),
  public.student_photo_usage(uuid, uuid), public.check_student_photo_website_approval() TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
