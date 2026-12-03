BEGIN;

-- Unattended apply: the routine import finishes without a human, so the tenant
-- setting lives with the schedule that drives it.
ALTER TABLE public.opus_import_schedules
  ADD COLUMN IF NOT EXISTS auto_apply boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.opus_import_schedules.auto_apply
  IS 'Apply safe rows without a human. Rows the planner marks for review are never applied.';

-- Every unattended run reports itself: applied, held, or silent.
DO $$
DECLARE constraint_name text;
BEGIN
  IF to_regclass('public.notifications') IS NULL THEN
    RAISE NOTICE 'public.notifications is absent; skipping the import reasons.';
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
    CHECK (reason IN ('mention.created', 'note.reply', 'import.missed_run', 'import.applied', 'import.held'));
END $$;

COMMIT;
