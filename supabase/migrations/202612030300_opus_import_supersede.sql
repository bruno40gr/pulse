BEGIN;

-- A newer export replaces an older one, so the queue never becomes a list to pick
-- through. Constraint names are resolved from the catalog because the staged table
-- predates this migration and its CHECK names are not guaranteed.
DO $$
DECLARE constraint_name text;
BEGIN
  FOR constraint_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY (con.conkey)
    WHERE con.conrelid = 'public.opus_import_batches'::regclass
      AND con.contype = 'c'
      AND att.attname = 'status'
  LOOP
    EXECUTE format('ALTER TABLE public.opus_import_batches DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;

ALTER TABLE public.opus_import_batches ADD CONSTRAINT opus_import_batches_status_check
  CHECK (status IN ('staging', 'awaiting_review', 'committing', 'committed', 'committed_with_errors', 'failed', 'superseded'));

-- The owner reviews the latest file only; this finds it without a table scan.
CREATE INDEX IF NOT EXISTS opus_import_batches_latest_pending
  ON public.opus_import_batches (tenant_id, report_type, created_at DESC)
  WHERE status = 'awaiting_review';

-- A silent runner must reach a person, so notifications gain an import reason.
-- The table comes from scripts/migration-016, which is not in this migration chain,
-- so its absence must not fail the batch-status change.
DO $$
DECLARE constraint_name text;
BEGIN
  IF to_regclass('public.notifications') IS NULL THEN
    RAISE NOTICE 'public.notifications is absent; skipping the import.missed_run reason.';
    RETURN;
  END IF;
  FOR constraint_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY (con.conkey)
    WHERE con.conrelid = 'public.notifications'::regclass
      AND con.contype = 'c'
      AND att.attname = 'reason'
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', constraint_name);
  END LOOP;
  ALTER TABLE public.notifications ADD CONSTRAINT notifications_reason_check
    CHECK (reason IN ('mention.created', 'note.reply', 'import.missed_run'));
END $$;

COMMENT ON COLUMN public.opus_import_batches.status
  IS 'superseded: a newer export of the same report replaced this one; it can never be approved.';

COMMIT;