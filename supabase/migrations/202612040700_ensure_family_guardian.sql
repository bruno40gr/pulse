BEGIN;

-- One way to attach an adult to a family account.
--
-- Import, the guardian picker and one-off data fixes all call this, so a family can
-- never be created twice and a new family never arrives without its parents.
--
-- Matching is EXACT and normalised: same trimmed lower-case letters and digits, with
-- punctuation and repeated spaces collapsed. "Steve Romero" must never resolve to
-- "Stevie Romero" -- a wrong link silently moves a parent into another household,
-- which is worse than creating a duplicate a person can merge. This function never
-- updates, repoints or deletes anything; it only creates what is missing and links.
CREATE OR REPLACE FUNCTION public.person_name_key(p_value text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public AS $fn$
  SELECT btrim(regexp_replace(lower(coalesce(p_value, '')), '[^a-z0-9]+', ' ', 'g'))
$fn$;

CREATE OR REPLACE FUNCTION public.ensure_family_guardian(
  p_tenant uuid,
  p_account uuid,
  p_name text,
  p_relationship text DEFAULT 'Account manager',
  p_slot integer DEFAULT 1,
  p_email text DEFAULT NULL,
  p_source text DEFAULT 'opus-manager'
) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $fn$
DECLARE
  target uuid;
  matched integer := 0;
  matched_by text := NULL;
  created boolean := false;
  linked boolean := false;
  email text := nullif(btrim(coalesce(p_email, '')), '');
  raw_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  name_key text := public.person_name_key(p_name);
  first_raw text;
  last_raw text;
BEGIN
  IF p_tenant IS NULL OR p_account IS NULL THEN
    RAISE EXCEPTION 'Tenant and account are required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.accounts WHERE tenant_id = p_tenant AND id = p_account) THEN
    RAISE EXCEPTION 'Account unavailable';
  END IF;
  IF email IS NULL AND name_key = '' THEN
    RAISE EXCEPTION 'A manager needs a name or an email';
  END IF;

  -- With an email we trust only the email: a name is not an identity.
  IF email IS NOT NULL THEN
    SELECT count(*), (array_agg(id))[1] INTO matched, target
      FROM public.people
     WHERE tenant_id = p_tenant AND lower(btrim(coalesce(email, ''))) = lower(email);
    IF matched > 1 THEN RAISE EXCEPTION 'More than one person has this email';
    ELSIF matched = 1 THEN matched_by := 'email';
    ELSE target := NULL;
    END IF;
  ELSIF name_key <> '' THEN
    SELECT count(*), (array_agg(id))[1] INTO matched, target
      FROM public.people
     WHERE tenant_id = p_tenant
       AND public.person_name_key(first_name || ' ' || coalesce(last_name, '')) = name_key;
    IF matched > 1 THEN RAISE EXCEPTION 'More than one person has this name';
    ELSIF matched = 1 THEN matched_by := 'name';
    ELSE target := NULL;
    END IF;
  END IF;

  IF target IS NULL THEN
    first_raw := split_part(raw_name, ' ', 1);
    last_raw := nullif(btrim(substr(raw_name, length(first_raw) + 1)), '');
    INSERT INTO public.people (tenant_id, first_name, last_name, email, phone, custom_fields)
      VALUES (p_tenant, first_raw, coalesce(last_raw, ''), email, NULL,
              jsonb_build_object('source', coalesce(nullif(p_source, ''), 'opus-manager'), 'slot', p_slot))
      RETURNING id INTO target;
    created := true;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.account_holders
                  WHERE tenant_id = p_tenant AND account_id = p_account AND person_id = target) THEN
    INSERT INTO public.account_holders (tenant_id, account_id, person_id, relationship, is_primary)
      VALUES (p_tenant, p_account, target,
              coalesce(nullif(btrim(coalesce(p_relationship, '')), ''), 'Account manager'),
              NOT EXISTS (SELECT 1 FROM public.account_holders
                           WHERE tenant_id = p_tenant AND account_id = p_account));
    linked := true;
  END IF;

  RETURN jsonb_build_object('person_id', target, 'created', created, 'linked', linked, 'matched_by', matched_by);
END;
$fn$;

REVOKE ALL ON FUNCTION public.person_name_key(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ensure_family_guardian(uuid, uuid, text, text, integer, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.person_name_key(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.ensure_family_guardian(uuid, uuid, text, text, integer, text, text) TO service_role;

COMMIT;
