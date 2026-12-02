BEGIN;

-- Supervised Opus1 imports. These tables are staging and audit only; the commit
-- path writes enrollments and students.last_attended after rechecking the preview.
CREATE TABLE public.opus_import_runner_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 120),
  token_hash text NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);

CREATE TABLE public.opus_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  report_type text NOT NULL CHECK (report_type IN ('attendance', 'subscriptions')),
  status text NOT NULL DEFAULT 'staging' CHECK (status IN (
    'staging', 'awaiting_review', 'committing', 'committed', 'committed_with_errors', 'failed'
  )),
  file_name text NOT NULL CHECK (length(trim(file_name)) BETWEEN 1 AND 255),
  file_sha256 text NOT NULL CHECK (length(file_sha256) = 64),
  row_count integer NOT NULL DEFAULT 0 CHECK (row_count >= 0),
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  uploaded_by_token_id uuid REFERENCES public.opus_import_runner_tokens(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  committed_at timestamptz
);

CREATE TABLE public.opus_import_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  batch_id uuid NOT NULL REFERENCES public.opus_import_batches(id) ON DELETE CASCADE,
  row_number integer NOT NULL CHECK (row_number >= 2),
  source_key text NOT NULL,
  source_client_id text NOT NULL,
  source_subscription_id text,
  action text NOT NULL CHECK (action IN (
    'no_change', 'update_attendance', 'update_subscription', 'create_subscription', 'review'
  )),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'review', 'applied', 'skipped', 'failed')),
  issues jsonb NOT NULL DEFAULT '[]'::jsonb,
  target_person_id uuid,
  target_student_id uuid,
  target_enrollment_id uuid,
  current_value jsonb,
  proposed_value jsonb,
  source_values jsonb NOT NULL DEFAULT '{}'::jsonb,
  applied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, source_key)
);

CREATE INDEX opus_import_batches_tenant_created
  ON public.opus_import_batches (tenant_id, created_at DESC);
CREATE INDEX opus_import_rows_batch_number
  ON public.opus_import_rows (tenant_id, batch_id, row_number);
CREATE INDEX opus_import_rows_target_enrollment
  ON public.opus_import_rows (tenant_id, target_enrollment_id);

ALTER TABLE public.opus_import_runner_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opus_import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opus_import_rows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.opus_import_runner_tokens FROM anon, authenticated;
REVOKE ALL ON public.opus_import_batches FROM anon, authenticated;
REVOKE ALL ON public.opus_import_rows FROM anon, authenticated;
GRANT ALL ON public.opus_import_runner_tokens TO service_role;
GRANT ALL ON public.opus_import_batches TO service_role;
GRANT ALL ON public.opus_import_rows TO service_role;

COMMIT;
