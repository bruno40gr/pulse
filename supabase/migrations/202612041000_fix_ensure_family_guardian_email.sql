-- ensure_family_guardian declared a plpgsql variable named `email`, which collides
-- with people.email inside its own queries. Every call that passed an email failed
-- with: column reference "email" is ambiguous. Rename the variable and qualify the
-- column, so a manager's address can be matched and stored in one call.
--
-- Behaviour is otherwise unchanged: exact email first, else exact normalised name,
-- never fuzzy; it only creates and links, and never updates or repoints an existing
-- person. The first holder on an account becomes primary.
create or replace function public.ensure_family_guardian(
  p_tenant uuid,
  p_account uuid,
  p_name text,
  p_relationship text default 'Account holder',
  p_slot integer default 1,
  p_email text default null,
  p_source text default 'opus-manager'
) returns jsonb
language plpgsql
set search_path to 'public'
as $function$
DECLARE
  target uuid;
  matched integer := 0;
  matched_by text := NULL;
  created boolean := false;
  linked boolean := false;
  v_email text := nullif(btrim(coalesce(p_email, '')), '');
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
  IF v_email IS NULL AND name_key = '' THEN
    RAISE EXCEPTION 'A manager needs a name or an email';
  END IF;

  IF v_email IS NOT NULL THEN
    SELECT count(*), (array_agg(p.id))[1] INTO matched, target
      FROM public.people p
     WHERE p.tenant_id = p_tenant AND lower(btrim(coalesce(p.email, ''))) = lower(v_email);
    IF matched > 1 THEN RAISE EXCEPTION 'More than one person has this email';
    ELSIF matched = 1 THEN matched_by := 'email';
    ELSE target := NULL;
    END IF;
  ELSIF name_key <> '' THEN
    SELECT count(*), (array_agg(p.id))[1] INTO matched, target
      FROM public.people p
     WHERE p.tenant_id = p_tenant
       AND public.person_name_key(p.first_name || ' ' || coalesce(p.last_name, '')) = name_key;
    IF matched > 1 THEN RAISE EXCEPTION 'More than one person has this name';
    ELSIF matched = 1 THEN matched_by := 'name';
    ELSE target := NULL;
    END IF;
  END IF;

  IF target IS NULL THEN
    first_raw := split_part(raw_name, ' ', 1);
    last_raw := nullif(btrim(substr(raw_name, length(first_raw) + 1)), '');
    INSERT INTO public.people (tenant_id, first_name, last_name, email, phone, custom_fields)
      VALUES (p_tenant, first_raw, coalesce(last_raw, ''), v_email, NULL,
              jsonb_build_object('source', coalesce(nullif(p_source, ''), 'opus-manager'), 'slot', p_slot))
      RETURNING id INTO target;
    created := true;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.account_holders h
                  WHERE h.tenant_id = p_tenant AND h.account_id = p_account AND h.person_id = target) THEN
    INSERT INTO public.account_holders (tenant_id, account_id, person_id, relationship, is_primary)
      VALUES (p_tenant, p_account, target,
              coalesce(nullif(btrim(coalesce(p_relationship, '')), ''), 'Account holder'),
              NOT EXISTS (SELECT 1 FROM public.account_holders h
                           WHERE h.tenant_id = p_tenant AND h.account_id = p_account));
    linked := true;
  END IF;

  RETURN jsonb_build_object('person_id', target, 'created', created, 'linked', linked, 'matched_by', matched_by);
END;
$function$;
