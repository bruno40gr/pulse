/* eslint-disable @typescript-eslint/no-require-imports -- Disposable network-isolated PostgreSQL rehearsal. */
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const assert = require('node:assert/strict')
const name = `pulse-invitations-${process.pid}`
const run = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', timeout: 45000, stdio: ['pipe', 'pipe', 'pipe'] }).trim()
const sql = text => run(['exec', '-i', name, 'psql', '-X', '-qAt', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'], text)
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const quote = value => `'${String(value).replaceAll("'", "''")}'`
const hash = seed => require('node:crypto').createHash('sha256').update(seed).digest('hex')
const tenant = id(1), actor = id(2), holder = id(10), child = id(11), other = id(12), account = id(20), staff = id(13)
let created = false, checks = 0
const denied = (statement, message) => {
  const before = sql(`SELECT jsonb_build_object('invitations',(SELECT count(*) FROM account_invitations),'terms',(SELECT count(*) FROM terms_versions),'enrollments',(SELECT md5(string_agg(custom_fields::text,'|' ORDER BY id)) FROM enrollments));`)
  assert.throws(() => sql(statement), error => String(error.stderr).includes(message))
  assert.equal(sql(`SELECT jsonb_build_object('invitations',(SELECT count(*) FROM account_invitations),'terms',(SELECT count(*) FROM terms_versions),'enrollments',(SELECT md5(string_agg(custom_fields::text,'|' ORDER BY id)) FROM enrollments));`), before, 'Rejected invitation operation must be atomic')
  checks++
}
try {
  run(['run','--detach','--rm','--name',name,'--network','none','--memory','512m','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17']); created = true
  let ready = false
  for (let i = 0; i < 80; i++) { try { run(['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']); ready = true; break } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100) } }
  assert.ok(ready)
  sql(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.tenants(id uuid PRIMARY KEY);
    CREATE TABLE public.roles(id uuid PRIMARY KEY, tenant_id uuid, key text);
    CREATE TABLE public.tenant_memberships(id uuid PRIMARY KEY, tenant_id uuid, role_id uuid, status text, legacy_access_enabled boolean);
    CREATE TABLE public.people(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, first_name text, last_name text, email text, phone text, date_of_birth date, custom_fields jsonb DEFAULT '{}');
    CREATE TABLE public.accounts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, name text, email text, phone text);
    CREATE TABLE public.account_holders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, account_id uuid, person_id uuid, relationship text, is_primary boolean);
    CREATE TABLE public.students(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, person_id uuid, account_id uuid, client_status text);
    CREATE TABLE public.instructors(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, person_id uuid);
    CREATE TABLE public.enrollments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, student_id uuid, status text, instrument text, service_type text, plan_name text, instructor_person_id uuid, lesson_day text, lesson_time text, custom_fields jsonb DEFAULT '{}');
    INSERT INTO public.tenants VALUES('${tenant}'),('${id(99)}');
    INSERT INTO public.roles VALUES('${id(3)}','${tenant}','owner'),('${id(4)}','${tenant}','admin');
    INSERT INTO public.tenant_memberships VALUES('${actor}','${tenant}','${id(3)}','active',true),('${id(5)}','${tenant}','${id(4)}','active',true);
    INSERT INTO public.people(id,tenant_id,first_name,last_name,email) VALUES
      ('${holder}','${tenant}','Fictional','Holder','holder@example.test'),
      ('${child}','${tenant}','Fictional','Child','child@example.test'),
      ('${other}','${tenant}','Fictional','Other','other@example.test'),
      ('${staff}','${tenant}','Fictional','Teacher','teacher@example.test');
    INSERT INTO public.accounts(id,tenant_id,name,email) VALUES('${account}','${tenant}','Fictional Family','holder@example.test');
    INSERT INTO public.account_holders(tenant_id,account_id,person_id,relationship,is_primary) VALUES('${tenant}','${account}','${holder}','Account holder',true);
    INSERT INTO public.students(id,tenant_id,person_id,account_id,client_status) VALUES('${id(30)}','${tenant}','${child}','${account}','active');
    INSERT INTO public.instructors(tenant_id,person_id) VALUES('${tenant}','${staff}');
    INSERT INTO public.enrollments(id,tenant_id,student_id,custom_fields) VALUES
      ('${id(40)}','${tenant}','${id(30)}','{"origin":"native_enrollment_v1","registration_status":"required"}'),
      ('${id(41)}','${tenant}','${id(30)}','{"origin":"imported","subscription_id":"keep"}');`)
  for (const file of ['202611240002_operational_calendar_corrections.sql','202611140001_academy_workspace.sql','202611260003_operational_onboarding_policy.sql','202611260006_account_holder_invitations.sql']) sql(readFileSync(resolve(__dirname, '../../supabase/migrations', file), 'utf8'))
  const publish = (version, body, options = {}) => `SELECT public.publish_terms_version(${quote(options.tenant || tenant)},${quote(options.actor || actor)},${quote(options.auth || 'supabase')},${quote(version)},${quote(body)});`
  const invite = (options = {}) => `SELECT public.create_account_invitation(${quote(options.tenant || tenant)},${quote(options.actor || actor)},'supabase',${quote(options.id || id(50))},${quote(options.account || account)},${quote(options.person || holder)},${quote(options.email || 'holder@example.test')},${quote(options.hash || hash('token-one'))},${quote(options.version || 'v1')},${options.hours ?? 168});`
  const read = token => `SELECT public.read_account_invitation(${quote(hash(token))});`
  const accept = (token, agent = 'Synthetic Browser/1.0') => `SELECT public.accept_account_invitation(${quote(hash(token))},${quote(agent)});`
  const body = 'Synthetic terms v1. Lessons are billed monthly; cancellations need 24 hours notice.'
  assert.equal(JSON.parse(sql(publish('v1', body))).version, 'v1')
  denied(publish('v1', body + ' Changed.'), 'Terms version already published')
  denied(publish('v2', 'Too short'), 'Terms text is required')
  denied(publish('bad version!', body), 'Invalid terms version')
  denied(publish('v3', body, { actor: id(5) }), 'School owner authorization required')
  denied(publish('v3', body, { tenant: id(99) }), 'School owner authorization required')
  // Only this account's people may be invited, and only under published terms.
  denied(invite({ person: other }), 'Person is not part of this account')
  denied(invite({ person: staff }), 'Staff cannot be invited as an account holder')
  denied(invite({ version: 'v9' }), 'Published terms version required')
  denied(invite({ email: 'not-an-email' }), 'Valid invitation email required')
  denied(invite({ hash: 'nope' }), 'Invalid invitation token')
  denied(invite({ hours: 0 }), 'Invitation lifetime must be 1 to 720 hours')
  denied(invite({ actor: id(5) }), 'School owner authorization required')
  assert.equal(JSON.parse(sql(invite())).terms_version, 'v1')
  // A second live invitation withdraws the earlier one rather than deleting history.
  assert.equal(JSON.parse(sql(invite({ id: id(51), hash: hash('token-two') }))).id, id(51))
  assert.equal(sql(`SELECT count(*) FROM account_invitations;`), '2')
  assert.equal(sql(`SELECT count(*) FROM account_invitations WHERE revoked_at IS NOT NULL;`), '1')
  denied(read('token-one'), 'Invitation was withdrawn')
  const seen = JSON.parse(sql(read('token-two')))
  assert.equal(seen.terms_version, 'v1')
  assert.equal(seen.terms_body, body)
  assert.equal(seen.terms_sha256, require('node:crypto').createHash('sha256').update(body).digest('hex'))
  assert.equal(seen.account_name, 'Fictional Family')
  assert.equal(seen.person_name, 'Fictional Holder')
  denied(`SELECT public.read_account_invitation('${'a'.repeat(64)}');`, 'Invitation is not valid')
  denied(accept('token-two', ''), 'browser signature is required')
  const accepted = JSON.parse(sql(accept('token-two')))
  assert.equal(accepted.terms_version, 'v1')
  assert.equal(accepted.enrollments_updated, 1)
  assert.equal(sql(`SELECT accepted_terms_sha256 FROM account_invitations WHERE id='${id(51)}';`), seen.terms_sha256)
  assert.equal(sql(`SELECT accepted_user_agent FROM account_invitations WHERE id='${id(51)}';`), 'Synthetic Browser/1.0')
  assert.equal(sql(`SELECT custom_fields->>'registration_status' FROM enrollments WHERE id='${id(40)}';`), 'accepted')
  assert.equal(sql(`SELECT custom_fields->>'terms_version' FROM enrollments WHERE id='${id(40)}';`), 'v1')
  assert.equal(sql(`SELECT custom_fields ? 'registration_status' FROM enrollments WHERE id='${id(41)}';`), 'f', 'Imported enrollment is untouched')
  // Acceptance is single-use, even with a valid link.
  denied(accept('token-two'), 'Invitation already accepted')
  denied(read('token-two'), 'Invitation already accepted')
  assert.equal(sql(`SELECT count(*) FROM account_invitations WHERE accepted_at IS NOT NULL;`), '1')
  // Expiry is enforced on read and accept.
  sql(`INSERT INTO account_invitations(tenant_id,id,account_id,person_id,email,token_hash,terms_version,issued_by,issued_at,expires_at)
    VALUES('${tenant}','${id(52)}','${account}','${child}','child@example.test','${hash('token-three')}','v1','${actor}',clock_timestamp()-interval '8 days',clock_timestamp()-interval '1 hour');`)
  denied(read('token-three'), 'Invitation expired')
  denied(accept('token-three'), 'Invitation expired')
  assert.equal(sql(`SELECT count(*) FROM account_invitations WHERE accepted_at IS NOT NULL;`), '1')
  for (const table of ['terms_versions','account_invitations']) {
    assert.equal(sql(`SELECT has_table_privilege('service_role','public.${table}','SELECT') OR has_table_privilege('anon','public.${table}','INSERT') OR has_table_privilege('authenticated','public.${table}','UPDATE');`), 'f', `${table} grants stay closed`)
  }
  assert.equal(sql(`SELECT has_function_privilege('anon','public.accept_account_invitation(text,text)','EXECUTE');`), 'f')
  assert.equal(sql(`SELECT has_function_privilege('service_role','public.accept_account_invitation(text,text)','EXECUTE');`), 't')
  console.log(`PASS account invitations: immutable versioned terms, owner-only issue, account membership, staff exclusion, withdrawal, expiry, single-use acceptance with recorded version/hash/browser, targeted registration state, ${checks} atomic denials and closed grants; synthetic isolated PostgreSQL only`)
} finally { if (created) run(['rm', '--force', name]) }
