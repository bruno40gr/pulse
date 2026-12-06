/* eslint-disable @typescript-eslint/no-require-imports -- Disposable network-isolated synthetic PostgreSQL rehearsal. */
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const assert = require('node:assert/strict')
const name = `pulse-staff-work-${process.pid}`
const run = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', timeout: 45000, stdio: ['pipe', 'pipe', 'pipe'] }).trim()
const sql = text => run(['exec', '-i', name, 'psql', '-X', '-qAt', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'], text)
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const quote = value => `'${String(value).replaceAll("'", "''")}'`
let created = false
try {
  run(['run','--detach','--rm','--name',name,'--network','none','--memory','512m','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17']);created=true
  let ready=false
  for(let i=0;i<80;i++){try{run(['exec',name,'pg_isready','-h','127.0.0.1','-U','postgres']);ready=true;break}catch{Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,100)}}
  assert.ok(ready)
  sql(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE tenants(id uuid PRIMARY KEY);
  CREATE TABLE roles(id uuid PRIMARY KEY,tenant_id uuid,key text);
  CREATE TABLE tenant_memberships(id uuid PRIMARY KEY,tenant_id uuid,role_id uuid,status text,legacy_access_enabled boolean);
  CREATE TABLE people(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,first_name text,last_name text,email text,phone text,date_of_birth date,custom_fields jsonb DEFAULT '{}');
  CREATE TABLE accounts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,name text,email text,phone text);
  CREATE TABLE students(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,person_id uuid,account_id uuid,client_status text);
  CREATE TABLE account_holders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,account_id uuid,person_id uuid,relationship text,is_primary boolean);
  CREATE TABLE student_accounts(student_id uuid,account_id uuid,relationship text,is_primary boolean,UNIQUE(student_id,account_id));
  CREATE TABLE instructors(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,person_id uuid);
  CREATE TABLE enrollments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid,student_id uuid,status text,custom_fields jsonb,instrument text,service_type text,plan_name text,instructor_person_id uuid,lesson_day text,lesson_time text);
  INSERT INTO tenants VALUES('${id(1)}'),('${id(99)}');
  INSERT INTO roles VALUES('${id(3)}','${id(1)}','owner');
  INSERT INTO tenant_memberships VALUES('${id(2)}','${id(1)}','${id(3)}','active',true);
  INSERT INTO people(id,tenant_id,first_name,last_name) VALUES('${id(4)}','${id(1)}','Fictional','Teacher');
  INSERT INTO instructors(tenant_id,person_id) VALUES('${id(1)}','${id(4)}');`)
  for(const f of ['202611240002_operational_calendar_corrections.sql','202611140001_academy_workspace.sql','202611240003_operational_calendar_preview.sql','202611240004_operational_calendar_gateway.sql','202611260002_operational_calendar_settings_gate.sql','202611260003_operational_onboarding_policy.sql','202611260004_operational_calendar_provisioning.sql','202611260005_native_enrollment.sql','202611260007_native_lesson_traits.sql']) sql(readFileSync(resolve(__dirname,'../../supabase/migrations',f),'utf8'))
  const setup={school:[{id:'school',values:{timezone:'America/Los_Angeles',level1:'Foundation'}}],locations:[{id:'location',values:{name:'Fictional School'},rooms:[{id:'room',name:'One',capacity:'2',serviceIds:['lesson']}]}],teachers:[{id:id(4),values:{name:'Fictional Teacher',serviceIds:'["lesson"]',availability:JSON.stringify(Array.from({length:7},(_,day)=>({day,from:360,to:1320})))}}],services:[{id:'lesson',values:{name:'Custom instrument',durations:'30, 50',formats:'["private","semi"]',levelIds:'["level1"]'}}],policies:[],calendarPolicy:[{id:'policy',values:{policy:JSON.stringify({version:1,capacity_unit:'everyone',commitments_reviewed_from:'2026-12-01',commitments_reviewed_through:'2026-12-31',series:[],blocks:[]})}}]}
  sql(`INSERT INTO academy_workspaces(tenant_id,revision,state) VALUES('${id(1)}',0,${quote(JSON.stringify({setup,snapshot:{data:{demoSchool:false}}}))}::jsonb);
  INSERT INTO operational_resource_bindings(tenant_id,location_id,room_id,calendar_location,calendar_room,reviewed_by) VALUES('${id(1)}','location','room','Fictional School','One','${id(2)}');`)
  const person={id:'local-'+id(40),firstName:'Fictional',lastName:'Learner',email:'fictional@example.test',phone:'',birthday:'',activeTeacher:false}
  const p={operation_id:id(50),settings_revision:0,contact:person,students:[person],lessons:[{enrollment_id:id(51),series_id:id(52),student_key:person.id,teacher_person_id:id(4),service_id:'lesson',level_id:'level1',format:'private',location_id:'location',room_id:'room',starts_on:'2026-12-01',through_date:'2026-12-31',lesson_time:'10:00:00',duration_minutes:50,frequency:'Monthly subscription'}]}
  const call=(action,proposal=p,fingerprint=null,actor=id(2))=>`SELECT public.native_enrollment_gateway('${id(1)}','${actor}','supabase',${quote(action)},${quote(JSON.stringify(proposal))}::jsonb,${fingerprint?quote(fingerprint):'NULL'});`
  const state=()=>sql(`SELECT jsonb_build_object('people',(SELECT jsonb_agg(p ORDER BY id) FROM people p),'accounts',(SELECT jsonb_agg(p ORDER BY id) FROM accounts p),'students',(SELECT jsonb_agg(p ORDER BY id) FROM students p),'enrollments',(SELECT jsonb_agg(p ORDER BY id) FROM enrollments p),'identities',(SELECT jsonb_agg(p ORDER BY enrollment_id) FROM native_enrollment_identities p),'receipts',(SELECT jsonb_agg(p ORDER BY operation_id) FROM native_enrollment_operations p),'series',(SELECT jsonb_agg(p ORDER BY id) FROM operational_calendar_series p),'occurrences',(SELECT jsonb_agg(p ORDER BY id) FROM operational_calendar_occurrences p),'school',(SELECT state FROM academy_workspaces));`)
  let before=state();const preview=JSON.parse(sql(call('preview')));assert.equal(state(),before,'Preview rolls back every write');assert.equal(preview.enrollments[0].series.occurrences.length,5)
  for(const patch of [{settings_revision:1},{lessons:[{...p.lessons[0],duration_minutes:60}]},{lessons:[{...p.lessons[0],level_id:'missing'}]},{lessons:[{...p.lessons[0],format:'semi'}]},{lessons:[{...p.lessons[0],through_date:'2027-01-05'}]},{lessons:[{...p.lessons[0],teacher_person_id:id(99)}]},{students:[{...person,id:id(99)}]}]){assert.throws(()=>sql(call('preview',{...p,...patch})));assert.equal(state(),before)}
  assert.throws(()=>sql(call('apply',p,'f'.repeat(64))));assert.equal(state(),before)
  const applied=JSON.parse(sql(call('apply',p,preview.fingerprint)));assert.equal(applied.enrollments[0].series.id,id(52));assert.equal(applied.enrollments[0].series.revision,0)
  assert.equal(sql(`SELECT custom_fields ? 'subscription_id' FROM enrollments WHERE id='${id(51)}';`),'f')
  assert.equal(sql(`SELECT custom_fields->>'level' FROM enrollments WHERE id='${id(51)}';`),'Foundation')
  assert.equal(sql(`SELECT custom_fields->>'lesson_format' FROM enrollments WHERE id='${id(51)}';`),'private')
  sql(readFileSync(resolve(__dirname,'../../supabase/migrations/202611260008_staff_work_settings.sql'),'utf8'))
  if (process.env.CHECK_PUPIL_EXCEPTION_GATE === 'true') {
    for (const file of ['202611260009_operational_admin_assignments.sql','202611260010_existing_pupil_exception_reviews.sql','202611260011_existing_pupil_provision_binding.sql','202611260012_existing_pupil_availability_gate.sql','202611260013_pupil_review_lifecycle.sql']) sql(readFileSync(resolve(__dirname,'../../supabase/migrations',file),'utf8'))
  }
  const staff=(values,revision=1,person=id(4),actor=id(2),tenant=id(1))=>`SELECT public.save_staff_work_settings('${tenant}','${actor}','supabase',${revision},'${person}',${quote(JSON.stringify(values))}::jsonb);`
  const schoolState=()=>sql(`SELECT jsonb_build_object('revision',revision,'state',state) FROM academy_workspaces WHERE tenant_id='${id(1)}';`)
  const stable=schoolState(), bookings=sql('SELECT jsonb_agg(o ORDER BY id) FROM operational_calendar_occurrences o;')
  for(const values of [{availability:'[]'},{serviceIds:'[]'},{timeOff:JSON.stringify([{id:'off',start:'2026-12-01',end:'2026-12-01',allDay:true}])},{name:'Wrong identity'},{availabilityWeeks:JSON.stringify([{week:'2026-11-30',blocks:[]}])}]) {
    assert.throws(()=>sql(staff(values)), error => /Outside teacher availability|Existing lessons require this teaching qualification|Teacher time off|Only staff work settings may change/.test(String(error.stderr)),JSON.stringify(values))
    assert.equal(schoolState(),stable,'Rejected change must roll back state AND revision')
  }
  assert.throws(()=>sql(staff({availability:'[]'},1,id(99))))
  assert.throws(()=>sql(staff({availability:'[]'},1,id(4),id(99))))
  assert.throws(()=>sql(staff({availability:'[]'},1,id(4),id(2),id(99))))
  const safe={availability:JSON.stringify(Array.from({length:7},(_,day)=>({day,from:540,to:1080})))}
  const saved=JSON.parse(sql(staff(safe)))
  assert.equal(saved.revision,2)
  const after=JSON.parse(schoolState()), original=JSON.parse(stable)
  const expected=structuredClone(original.state)
  expected.setup.teachers[0].values.availability=safe.availability
  assert.deepEqual(after.state,expected,'Only selected staff availability changes')
  assert.deepEqual(JSON.parse(sql(staff(safe,2))),{revision:2,unchanged:true})
  assert.equal(JSON.parse(sql(staff({availability:'[]'},0))).conflict,true)
  assert.equal(sql('SELECT jsonb_agg(o ORDER BY id) FROM operational_calendar_occurrences o;'),bookings)
  sql(`INSERT INTO enrollments(id,tenant_id,instructor_person_id,status) VALUES('${id(95)}','${id(1)}','${id(4)}','active');`)
  assert.throws(()=>sql(staff({timeOff:'[]'},2)),error=>String(error.stderr).includes('commitments require reconciliation'))
  assert.deepEqual(JSON.parse(schoolState()),after)
  assert.equal(sql(`SELECT has_function_privilege('authenticated','public.save_staff_work_settings(uuid,uuid,text,bigint,uuid,jsonb)','EXECUTE');`),'f')
  assert.equal(sql(`SELECT has_function_privilege('service_role','public.save_staff_work_settings(uuid,uuid,text,bigint,uuid,jsonb)','EXECUTE');`),'t')
  sql(`DELETE FROM enrollments WHERE id='${id(95)}';
    INSERT INTO people(id,tenant_id,first_name,last_name) VALUES('${id(6)}','${id(1)}','Fictional','Teacher');
    INSERT INTO instructors(tenant_id,person_id) VALUES('${id(1)}','${id(6)}');`)
  const beforeAdd=JSON.parse(schoolState())
  assert.equal(JSON.parse(sql(staff({serviceIds:'["lesson"]',availability:'[]'},2,id(6)))).revision,3)
  const added=JSON.parse(schoolState())
  assert.deepEqual(added.state.setup.teachers[0],beforeAdd.state.setup.teachers[0])
  assert.equal(added.state.setup.teachers[1].id,id(6),'Same display name never overwrites another instructor')
  const bindings=sql('SELECT jsonb_agg(b) FROM operational_resource_bindings b;')
  sql(`UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,locations,0,rooms,0,calendarLocation}','"Fictional School"');
    UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,locations,0,rooms,0,calendarRoom}','"One"');`)
  assert.equal(JSON.parse(sql(staff({serviceIds:'[]'},3,id(6)))).revision,4)
  assert.equal(sql('SELECT jsonb_agg(b) FROM operational_resource_bindings b;'),bindings,'Staff saves never create or change resource bindings')
  sql(`UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,teachers}',(state#>'{setup,teachers}')||'[{"id":"legacy-teacher","values":{"name":"Fictional Teacher","availability":"[]"}}]'::jsonb);
    INSERT INTO people(id,tenant_id,first_name,last_name) VALUES('${id(7)}','${id(1)}','Fictional','Teacher');
    INSERT INTO instructors(tenant_id,person_id) VALUES('${id(1)}','${id(7)}');`)
  const unlinked=schoolState()
  assert.throws(()=>sql(staff({availability:'[]'},4,id(7))),error=>String(error.stderr).includes('Saved teacher identities require reconciliation'))
  assert.equal(schoolState(),unlinked,'Legacy work records must not be replaced by a new blank identity')
  // Eligibility is a Staff work setting, not a teaching assignment or app role.
  sql(`UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,teachers}',(SELECT jsonb_agg(t) FROM jsonb_array_elements(state#>'{setup,teachers}') t WHERE t->>'id'<>'legacy-teacher'));`)
  const identityState=()=>sql(`SELECT jsonb_build_object('people',(SELECT jsonb_agg(p ORDER BY id) FROM people p),'instructors',(SELECT jsonb_agg(i ORDER BY id) FROM instructors i),'roles',(SELECT jsonb_agg(r ORDER BY id) FROM roles r),'memberships',(SELECT jsonb_agg(m ORDER BY id) FROM tenant_memberships m));`)
  const beforeEligibility=JSON.parse(schoolState()), identities=identityState()
  for(const value of ['', 'true', 'YES', true, null]) {
    assert.throws(()=>sql(staff({canPerformAdmin:value},4,id(6))),error=>/Invalid administrative time eligibility|Only staff work settings may change/.test(String(error.stderr)))
    assert.deepEqual(JSON.parse(schoolState()),beforeEligibility,'Malformed eligibility rolls back revision and data')
  }
  for(const [canPerformAdmin,revision] of [['yes',4],['no',5]]) {
    assert.equal(JSON.parse(sql(staff({canPerformAdmin},revision,id(6)))).revision,revision+1)
    const actual=JSON.parse(schoolState()), expected=structuredClone(beforeEligibility.state)
    expected.setup.teachers.find(t=>t.id===id(6)).values.canPerformAdmin=canPerformAdmin
    assert.deepEqual(actual.state,expected,'Only the selected person eligibility changes')
    assert.equal(identityState(),identities,'Eligibility never grants app roles or changes instructor identities')
    assert.equal(sql('SELECT jsonb_agg(o ORDER BY id) FROM operational_calendar_occurrences o;'),bookings,'Eligibility never creates or changes bookings')
  }
  assert.equal(JSON.parse(sql(staff({canPerformAdmin:'no'},6,id(6)))).unchanged,true)
  assert.equal(JSON.parse(sql(staff({canPerformAdmin:'yes'},5,id(6)))).conflict,true)
  console.log('PASS isolated PostgreSQL Staff saves: selected person only, unchanged no-op, revision conflict, tenant/owner/identity denial, booking preservation, qualifications/time-off/effective-week rollback, unimported-commitment refusal, Admin eligibility save/revoke without teaching or app permissions, malformed eligibility rollback and ACL')
} finally { if(created) run(['rm','--force',name]) }
