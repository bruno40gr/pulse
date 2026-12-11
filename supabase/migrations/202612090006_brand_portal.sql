BEGIN;

CREATE TABLE public.tenant_brand_design (
  tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  design jsonb NOT NULL CHECK (jsonb_typeof(design) = 'object'),
  revision uuid NOT NULL DEFAULT gen_random_uuid()
);

CREATE TABLE public.tenant_brand_references (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  formats text[] NOT NULL CHECK (cardinality(formats) BETWEEN 1 AND 3 AND formats <@ ARRAY['flyer', 'banner', 'article-cover']::text[]),
  notes text NOT NULL CHECK (char_length(notes) <= 4000),
  retired boolean NOT NULL DEFAULT false,
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  image_base64 text NOT NULL CHECK (char_length(image_base64) BETWEEN 1 AND 5592408),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX tenant_brand_references_order ON public.tenant_brand_references (tenant_id, retired, updated_at DESC, id);

ALTER TABLE public.tenant_brand_design ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_brand_references ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tenant_brand_design, public.tenant_brand_references FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.tenant_brand_design, public.tenant_brand_references TO service_role;

COMMIT;
