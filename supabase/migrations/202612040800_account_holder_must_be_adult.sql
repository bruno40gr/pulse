BEGIN;

-- Only an adult may act for a family. Three accounts currently have a child as their
-- primary holder because the Opus export's payer column can name the student, and the
-- importer trusts it. A function-level rule would only cover the paths that call it,
-- so the rule lives on the table: connector, picker, UI and hand-written SQL all pass
-- through here.
--
-- Existing bad rows must remain repairable, so the guard rejects:
--   * any insert of a minor as a holder;
--   * an update that swaps a minor in;
--   * an update that promotes a minor to primary.
-- It deliberately allows demoting or replacing an existing minor, which is how those
-- three accounts get fixed.
CREATE OR REPLACE FUNCTION public.reject_minor_account_holder()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog', 'public' AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.students s
     WHERE s.person_id = NEW.person_id AND s.is_minor IS TRUE
  ) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'Only an adult can be an account holder';
  END IF;

  IF NEW.person_id IS DISTINCT FROM OLD.person_id THEN
    RAISE EXCEPTION 'Only an adult can be an account holder';
  END IF;

  IF NEW.is_primary IS TRUE AND OLD.is_primary IS NOT TRUE THEN
    RAISE EXCEPTION 'Only an adult can be an account holder';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS account_holder_must_be_adult ON public.account_holders;
CREATE TRIGGER account_holder_must_be_adult
  BEFORE INSERT OR UPDATE ON public.account_holders
  FOR EACH ROW EXECUTE FUNCTION public.reject_minor_account_holder();

REVOKE ALL ON FUNCTION public.reject_minor_account_holder() FROM PUBLIC;

COMMENT ON FUNCTION public.reject_minor_account_holder()
  IS 'A student marked as a minor can never hold an account. Existing rows stay repairable.';

COMMIT;
