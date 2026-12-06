/* Offline SQL preparation only. No credentials, database client or execution. */
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Prepare a rollback-only rehearsal for explicitly reviewed missing source IDs.
 * Approval of an identity is not approval to execute this against production.
 * A separate operator-reviewed transaction decision is required for persistence.
 */
function staffSourceRepairSql({ tenantId, mappings }) {
  if (!uuid.test(tenantId) || !Array.isArray(mappings) || !mappings.length || mappings.length > 50) throw Error('Invalid repair scope')
  const people = new Set(), sources = new Set()
  for (const row of mappings) {
    if (!row || Object.keys(row).sort().join(',') !== 'expectedSubscriptions,personId,personMd5,sourceStaffId' ||
      !uuid.test(row.personId) || !uuid.test(row.sourceStaffId) || !/^[a-f0-9]{32}$/.test(row.personMd5) ||
      !Number.isSafeInteger(row.expectedSubscriptions) || row.expectedSubscriptions < 1 ||
      people.has(row.personId.toLowerCase()) || sources.has(row.sourceStaffId.toLowerCase())) throw Error('Invalid or duplicate reviewed mapping')
    people.add(row.personId.toLowerCase()); sources.add(row.sourceStaffId.toLowerCase())
  }
  // Only validated UUID/hash/integer fields reach SQL; no names or arbitrary SQL.
  const rows = mappings.map(r => `('${r.personId}'::uuid,'${r.sourceStaffId}','${r.personMd5}',${r.expectedSubscriptions})`).join(',\n')
  return `-- REVIEWED IDENTITY REPAIR REHEARSAL ONLY; always rolls back.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
LOCK TABLE public.people,public.instructors,public.enrollments IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE staff_source_repair_expected(person_id uuid PRIMARY KEY,source_id text UNIQUE NOT NULL,person_md5 text NOT NULL,subscriptions integer NOT NULL) ON COMMIT DROP;
INSERT INTO staff_source_repair_expected VALUES ${rows};
DO $repair$
DECLARE expected record; person public.people; affected integer;
BEGIN
  FOR expected IN SELECT * FROM staff_source_repair_expected ORDER BY person_id LOOP
    SELECT * INTO person FROM public.people WHERE tenant_id='${tenantId}' AND id=expected.person_id;
    IF NOT FOUND OR md5(to_jsonb(person)::text)<>expected.person_md5
      OR person.custom_fields->>'external_id' IS NOT NULL
      OR (person.custom_fields IS NOT NULL AND jsonb_typeof(person.custom_fields)<>'object')
      OR lower(coalesce(person.custom_fields->>'staff_status','active')) IN ('sunset','inactive','ended','archived')
      THEN RAISE EXCEPTION 'Reviewed staff identity changed'; END IF;
    IF (SELECT count(*) FROM public.instructors WHERE tenant_id='${tenantId}' AND person_id=expected.person_id)<>1
      THEN RAISE EXCEPTION 'Unique native instructor required'; END IF;
    IF EXISTS(SELECT 1 FROM public.people WHERE tenant_id='${tenantId}' AND id<>expected.person_id AND custom_fields->>'external_id'=expected.source_id)
      THEN RAISE EXCEPTION 'Source identity already owned'; END IF;
    IF (SELECT count(*) FROM public.enrollments WHERE tenant_id='${tenantId}' AND instructor_person_id=expected.person_id
      AND status IN ('active','pending') AND nullif(custom_fields->>'subscription_id','') IS NOT NULL)<>expected.subscriptions
      OR EXISTS(SELECT 1 FROM public.enrollments WHERE tenant_id='${tenantId}' AND status IN ('active','pending')
        AND nullif(custom_fields->>'subscription_id','') IS NOT NULL
        AND ((instructor_person_id=expected.person_id AND custom_fields->>'source_staff_id' IS DISTINCT FROM expected.source_id)
          OR (custom_fields->>'source_staff_id'=expected.source_id AND instructor_person_id IS DISTINCT FROM expected.person_id)))
      THEN RAISE EXCEPTION 'Reviewed subscription assignments changed'; END IF;
  END LOOP;
  UPDATE public.people p SET custom_fields=coalesce(p.custom_fields,'{}'::jsonb)||jsonb_build_object('external_id',e.source_id)
    FROM staff_source_repair_expected e WHERE p.tenant_id='${tenantId}' AND p.id=e.person_id;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>(SELECT count(*) FROM staff_source_repair_expected) THEN RAISE EXCEPTION 'Repair count changed'; END IF;
  IF EXISTS(SELECT 1 FROM staff_source_repair_expected e JOIN public.people p ON p.id=e.person_id AND p.tenant_id='${tenantId}'
    WHERE p.custom_fields->>'external_id' IS DISTINCT FROM e.source_id)
    THEN RAISE EXCEPTION 'Repair verification failed'; END IF;
END;
$repair$;
SELECT count(*) AS repaired_identities,sum(subscriptions) AS source_linked_subscriptions FROM staff_source_repair_expected;
ROLLBACK;
`
}
module.exports = { staffSourceRepairSql }