BEGIN;

-- Keep the approval dependency even if the original crop is removed.
ALTER TABLE public.website_content_assets ADD COLUMN source_photo_crop_id uuid;

CREATE OR REPLACE FUNCTION public.website_content_photo_crop_ids(p_item jsonb, p_tenant uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SET search_path = public AS $$
  WITH paths AS (
    SELECT p_item->>'image' AS value
    UNION ALL SELECT p_item->>'artworkImage'
    UNION ALL SELECT image->>'src'
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_item->'bodyImages') = 'array'
        THEN p_item->'bodyImages' ELSE '[]'::jsonb END) image
  ), identifiers AS (
    SELECT substring(value FROM char_length(prefix) + 1)::uuid AS id, kind
    FROM paths
    CROSS JOIN LATERAL (VALUES
      ('/api/website-content/assets?tenant=' || p_tenant::text || '&crop=', 'crop'),
      ('/api/website-content/assets?tenant=' || p_tenant::text || '&id=', 'asset')
    ) account(prefix, kind)
    WHERE starts_with(value, prefix)
      AND substring(value FROM char_length(prefix) + 1) ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
  )
  SELECT id FROM identifiers WHERE kind = 'crop'
  UNION
  SELECT asset.source_photo_crop_id
    FROM identifiers
    JOIN website_content_assets asset ON asset.id = identifiers.id AND asset.tenant_id = p_tenant
    WHERE identifiers.kind = 'asset' AND asset.source_photo_crop_id IS NOT NULL;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
