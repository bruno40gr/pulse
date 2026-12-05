-- One relationship list for a student on a family account.
--
-- The panel offered Child/Spouse/Sibling/Other, leads offered Parent/Guardian/Self/Other,
-- the API gate and this function each had their own copy of a six-value list, and the
-- importer wrote 'Dependent'. Four of those were answering the same question.
--
-- The list is now Self, Child, Adopted child, Spouse, Sibling, Parent, Guardian, Other —
-- declared once in lib/family-relationships.ts and enforced here. Older spellings are
-- folded onto it, so nothing already saved becomes unsaveable. The body of the function is
-- unchanged apart from that block: it was copied from 202611210004 rather than retyped.
begin;

CREATE OR REPLACE FUNCTION public.change_contact_family(p_tenant uuid,p_actor uuid,p_operation uuid,p_change jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path=public AS $$
DECLARE previous contact_family_operations; account uuid := (p_change->>'account_id')::uuid;
  person uuid := (p_change->>'person_id')::uuid; manager uuid := (p_change->>'manager_account_id')::uuid;
  student students; fields jsonb := p_change->'fields'; action text := p_change->>'kind';
  relationship text := p_change->>'relationship'; answer jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant::text,210004));
  SELECT * INTO previous FROM contact_family_operations WHERE tenant_id=p_tenant AND operation_id=p_operation;
  IF FOUND THEN
    IF previous.actor_id<>p_actor OR previous.change<>p_change THEN RAISE EXCEPTION 'Operation changed'; END IF;
    RETURN previous.result;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM accounts WHERE tenant_id=p_tenant AND id=account) THEN RAISE EXCEPTION 'Account unavailable'; END IF;
  -- One list, the same one the panel and the API offer (lib/family-relationships.ts).
  -- Older spellings stay accepted and are folded onto it rather than kept as a second
  -- vocabulary; nothing a school has already saved stops being saveable.
  relationship := CASE lower(btrim(coalesce(relationship, '')))
    WHEN 'child' THEN 'Child'
    WHEN 'adopted child' THEN 'Adopted child'
    WHEN 'spouse' THEN 'Spouse'
    WHEN 'sibling' THEN 'Sibling'
    WHEN 'grandchild' THEN 'Grandchild'
    WHEN 'friend' THEN 'Friend'
    WHEN 'parent' THEN 'Parent'
    WHEN 'parent / guardian' THEN 'Guardian'
    WHEN 'guardian' THEN 'Guardian'
    WHEN 'other responsible adult' THEN 'Other'
    WHEN 'self' THEN 'Self'
    WHEN 'dependent' THEN 'Other'
    ELSE initcap(btrim(coalesce(relationship, ''))) END;
  -- Accepted: the list the panel offers, plus Parent and Guardian, which older records
  -- carry and which must stay saveable. The panel itself offers the eight below.
  IF action NOT IN ('child','link-child','link-account','create-manager','unlink-child','dependent-relationship')
    OR relationship IS NULL OR relationship NOT IN ('Self','Child','Adopted child','Spouse','Sibling','Grandchild','Friend','Parent','Guardian','Other') THEN
    RAISE EXCEPTION 'Invalid relationship operation';
  END IF;
  IF action='child' THEN
    IF nullif(btrim(fields->>'first_name'),'') IS NULL OR nullif(btrim(fields->>'last_name'),'') IS NULL THEN RAISE EXCEPTION 'Name required'; END IF;
    person := gen_random_uuid();
    INSERT INTO people(id,tenant_id,first_name,last_name,email,phone,date_of_birth,custom_fields)
      VALUES(person,p_tenant,fields->>'first_name',fields->>'last_name',fields->>'email',fields->>'phone',
        nullif(fields->>'date_of_birth','')::date,'{}');
    INSERT INTO students(tenant_id,person_id,account_id,client_status,is_minor,message_routing)
      VALUES(p_tenant,person,account,'prospect',
        CASE WHEN nullif(fields->>'date_of_birth','') IS NULL THEN NULL ELSE (fields->>'date_of_birth')::date > (current_date-interval '18 years')::date END,
        'account_holder') RETURNING * INTO student;
    INSERT INTO student_accounts(student_id,account_id,relationship,is_primary,communication_enabled)
      VALUES(student.id,account,relationship,true,true);
  ELSE
    IF NOT EXISTS(SELECT 1 FROM people WHERE tenant_id=p_tenant AND id=person) THEN RAISE EXCEPTION 'Person unavailable'; END IF;
    SELECT * INTO student FROM students WHERE tenant_id=p_tenant AND person_id=person FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Student unavailable'; END IF;
    IF (p_change->>'expected_revision') IS NULL OR student.family_revision<>(p_change->>'expected_revision')::bigint THEN
      RAISE EXCEPTION 'Relationships changed; refresh before saving';
    END IF;
    IF action IN ('link-account','create-manager') THEN
      IF student.account_id IS DISTINCT FROM account AND NOT EXISTS(SELECT 1 FROM student_accounts WHERE student_id=student.id AND account_id=account) THEN
        RAISE EXCEPTION 'Student not in account';
      END IF;
      IF action='create-manager' THEN
        IF nullif(btrim(fields->>'first_name'),'') IS NULL OR nullif(btrim(fields->>'last_name'),'') IS NULL THEN RAISE EXCEPTION 'Name required'; END IF;
        manager := gen_random_uuid();
        INSERT INTO accounts(id,tenant_id,name,email,phone) VALUES(manager,p_tenant,
          concat_ws(' ',fields->>'first_name',fields->>'last_name'),fields->>'email',fields->>'phone');
      END IF;
      IF manager=account OR NOT EXISTS(SELECT 1 FROM accounts WHERE tenant_id=p_tenant AND id=manager) THEN RAISE EXCEPTION 'Manager unavailable'; END IF;
      INSERT INTO student_accounts(student_id,account_id,relationship,is_primary,communication_enabled)
        VALUES(student.id,manager,relationship,false,false) ON CONFLICT(student_id,account_id) DO NOTHING;
    ELSIF action='link-child' THEN
      -- Keep the student's existing primary account and routing unchanged.
      INSERT INTO student_accounts(student_id,account_id,relationship,is_primary,communication_enabled)
        VALUES(student.id,account,relationship,false,false) ON CONFLICT(student_id,account_id) DO NOTHING;
    ELSE
      IF student.account_id IS DISTINCT FROM account AND NOT EXISTS(SELECT 1 FROM student_accounts WHERE student_id=student.id AND account_id=account) THEN
        RAISE EXCEPTION 'Relationship unavailable';
      END IF;
      IF action='unlink-child' THEN
        IF student.account_id=account OR EXISTS(SELECT 1 FROM student_accounts WHERE student_id=student.id AND account_id=account AND is_primary) THEN
          RAISE EXCEPTION 'Primary account requires an explicit reassignment, not unlinking';
        END IF;
        DELETE FROM student_accounts WHERE student_id=student.id AND account_id=account;
      ELSE
        INSERT INTO student_accounts(student_id,account_id,relationship,is_primary,communication_enabled)
          VALUES(student.id,account,relationship,student.account_id=account,student.account_id=account)
          ON CONFLICT(student_id,account_id) DO UPDATE SET relationship=EXCLUDED.relationship;
      END IF;
    END IF;
  END IF;
  UPDATE students SET family_revision=family_revision+1 WHERE id=student.id AND tenant_id=p_tenant;
  answer := jsonb_build_object('personId',person,'accountId',account,'managerAccountId',manager,'saved',true);
  INSERT INTO contact_family_operations VALUES(p_tenant,p_operation,p_actor,p_change,answer,now());
  RETURN answer;
END;
$$;
$$;
REVOKE ALL ON FUNCTION public.change_contact_family(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.change_contact_family(uuid,uuid,uuid,jsonb) TO service_role;

commit;
