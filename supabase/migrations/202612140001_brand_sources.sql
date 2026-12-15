-- Prepared for review. Not applied to any environment.
-- Persistent brand sources: many documents per scope, GitHub App installations,
-- reviewed versions. No credentials are stored in these tables.
BEGIN;

CREATE TABLE public.tenant_brand_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('writing', 'visual')),
  provider text NOT NULL CHECK (provider IN ('github', 'upload', 'paste', 'website')),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  url text CHECK (url IS NULL OR char_length(url) <= 2048),
  github_owner text CHECK (github_owner IS NULL OR char_length(github_owner) <= 100),
  github_repo text CHECK (github_repo IS NULL OR char_length(github_repo) <= 100),
  github_ref text CHECK (github_ref IS NULL OR char_length(github_ref) <= 200),
  github_path text CHECK (github_path IS NULL OR char_length(github_path) <= 400),
  content_sha256 text CHECK (content_sha256 IS NULL OR char_length(content_sha256) = 64),
  state text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'pending-review', 'error', 'archived')),
  error text NOT NULL DEFAULT '' CHECK (char_length(error) <= 400),
  position integer NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 100),
  checked_at timestamptz,
  applied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, scope, url)
);
CREATE INDEX tenant_brand_sources_order ON public.tenant_brand_sources (tenant_id, scope, position, created_at);

CREATE TABLE public.tenant_brand_source_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  source_id uuid NOT NULL,
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 50000),
  content_sha256 text NOT NULL CHECK (char_length(content_sha256) = 64),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'applied', 'discarded')),
  fetched_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  applied_at timestamptz,
  FOREIGN KEY (tenant_id, source_id) REFERENCES public.tenant_brand_sources (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX tenant_brand_source_versions_queue ON public.tenant_brand_source_versions (tenant_id, source_id, status, fetched_at DESC);

-- One GitHub App installation per tenant; the app mints short-lived tokens from
-- its private key held in the server environment. No token is stored here.
CREATE TABLE public.tenant_brand_source_installations (
  tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  installation_id bigint NOT NULL CHECK (installation_id > 0),
  account_login text NOT NULL CHECK (char_length(account_login) BETWEEN 1 AND 100),
  repository_selection text NOT NULL CHECK (repository_selection IN ('all', 'selected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (installation_id)
);

ALTER TABLE public.tenant_brand_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_brand_source_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_brand_source_installations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tenant_brand_sources, public.tenant_brand_source_versions, public.tenant_brand_source_installations
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tenant_brand_sources, public.tenant_brand_source_versions
  TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tenant_brand_source_installations TO service_role;

COMMIT;
