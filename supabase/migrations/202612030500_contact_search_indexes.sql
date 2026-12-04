BEGIN;

-- Contact search and ordered lists stay fast as the school grows. Apply to ODEON.
-- Plain CREATE INDEX (not CONCURRENTLY) keeps this runnable inside the migration
-- transaction; it takes a brief write lock on people, so run it off-hours.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS people_tenant_last_name_id ON public.people (tenant_id, last_name, first_name, id);
CREATE INDEX IF NOT EXISTS people_first_name_trgm ON public.people USING gin (first_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS people_last_name_trgm ON public.people USING gin (last_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS people_email_trgm ON public.people USING gin (email gin_trgm_ops);
CREATE INDEX IF NOT EXISTS people_phone_trgm ON public.people USING gin (phone gin_trgm_ops);

COMMIT;
