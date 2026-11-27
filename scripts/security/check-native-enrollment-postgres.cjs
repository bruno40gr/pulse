/* eslint-disable @typescript-eslint/no-require-imports -- Disposable network-isolated synthetic PostgreSQL rehearsal. */
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const assert = require('node:assert/strict')
const name = `pulse-native-enrollment-${process.pid}`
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
  // The corrected/read paths accept the native identity branch without imported evidence.
  const occurrence = sql(`SELECT id FROM operational_calendar_occurrences WHERE series_id='${id(52)}' AND original_date='2026-12-01';`)
  const movePatch = { occurrence_id: occurrence, wall_start: '2026-12-01T13:00:00', duration_minutes: 30, teacher_person_id: id(4), location: 'Fictional School', room: 'One', status: 'confirmed' }
  const moved = JSON.parse(sql(`SELECT public.correct_operational_calendar('${id(1)}','${id(2)}','supabase','${id(52)}',0,'Owner reviewed native move','occurrence',${quote(JSON.stringify(movePatch))}::jsonb);`))
  assert.equal(moved.revision, 1)
  assert.equal(sql(`SELECT to_char(wall_start,'YYYY-MM-DD HH24:MI') FROM operational_calendar_occurrences WHERE id='${occurrence}';`),'2026-12-01 13:00')
  assert.equal(sql(`SELECT count(*) FROM operational_calendar_changes WHERE series_id='${id(52)}' AND scope='occurrence';`),'1')
  assert.equal(sql(`SELECT revision FROM operational_calendar_series WHERE id='${id(52)}';`),'1')
  before=state();assert.deepEqual(JSON.parse(sql(call('apply',p,preview.fingerprint))),applied);assert.equal(state(),before,'Idempotent replay creates no writes')
  assert.throws(()=>sql(call('apply',{...p,settings_revision:1},preview.fingerprint)));assert.equal(state(),before)
  assert.throws(()=>sql(call('preview',p,null,id(99))));assert.equal(state(),before)
  const status=JSON.parse(sql(`SELECT native_enrollment_gateway('${id(1)}','${id(2)}','supabase','result',NULL,NULL,'${id(50)}');`));assert.deepEqual(status.result,applied)
  assert.equal(sql(`SELECT count(*) FROM native_enrollment_operations;`),'1')
  // Two independent clients replay the same reviewed operation: one durable row set.
  const peer = { ...person, id: `local-${id(45)}`, firstName: 'Second', email: 'second@example.test' }
  const racing = { ...p, operation_id: id(45), settings_revision: 1, contact: peer, students: [peer],
    lessons: [{ ...p.lessons[0], enrollment_id: id(46), series_id: id(47), student_key: peer.id, starts_on: '2026-12-02', through_date: '2026-12-30', lesson_time: '11:00:00' }] }
  const racingPreview = JSON.parse(sql(call('preview', racing)))
  const race = () => JSON.parse(execFileSync(process.execPath, ['-e', `
    const { execFile } = require('node:child_process');
    const [name, statement] = process.argv.slice(1);
    const attempt = () => new Promise(resolve => {
      const child = execFile('docker', ['exec','-i',name,'psql','-X','-At','-U','postgres','-v','ON_ERROR_STOP=1'], { timeout: 45000 },
        (error, stdout) => resolve({ ok: !error, output: stdout.slice(0, 80) }));
      child.stdin.end(statement);
    });
    Promise.all([attempt(), attempt()]).then(results => console.log(JSON.stringify(results)));
  `, name, call('apply', racing, racingPreview.fingerprint)], { encoding: 'utf8', timeout: 60000 }))
  const attempts = race()
  assert.equal(attempts.filter(result => result.ok).length, 2, 'Identical replays both return the stored result')
  assert.equal(attempts[0].output, attempts[1].output, 'Both clients see the same operation receipt')
  assert.equal(sql(`SELECT count(*) FROM enrollments;`),'2')
  assert.equal(sql(`SELECT count(*) FROM native_enrollment_operations WHERE operation_id='${id(45)}';`),'1','Exactly one durable receipt per operation')
  assert.equal(sql(`SELECT count(*) FROM native_enrollment_identities WHERE operation_id='${id(45)}';`),'1')
  assert.equal(sql(`SELECT count(*) FROM operational_calendar_series;`),'2')
  assert.equal(sql(`SELECT count(*) FROM operational_calendar_occurrences;`),'10')
  assert.throws(()=>sql(call('apply',{...racing, lessons:[{...racing.lessons[0], room_id: 'other'}]}, racingPreview.fingerprint)), error=>String(error.stderr).includes('Enrollment operation changed'))
  assert.equal(sql(`SELECT operational_calendar_source_valid('${id(1)}','${id(52)}');`),'t')
  // Review authority is native evidence plus settings revision, not sample data.
  const revision = Number(sql(`SELECT revision FROM academy_workspaces;`))
  assert.equal(revision, 2, 'One reviewed settings revision per durable enrollment')
  sql(`UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,teachers,0,values,serviceIds}',$$[]$$::jsonb);`)
  assert.throws(()=>sql(call('preview',{...p,operation_id:id(53),settings_revision:revision,lessons:[{...p.lessons[0],enrollment_id:id(54),series_id:id(55),starts_on:'2026-12-02',through_date:'2026-12-30',lesson_time:'11:00:00'}]})), error=>String(error.stderr).includes('Instructor service qualification requires review'))
  sql(`UPDATE academy_workspaces SET state=jsonb_set(state,'{setup,teachers,0,values,serviceIds}',$$["lesson"]$$::jsonb);`)
  // Two holder accounts for one person require explicit review, never a guess.
  sql(`INSERT INTO accounts(id,tenant_id,name) VALUES('${id(70)}','${id(1)}','Second household');
    INSERT INTO account_holders(tenant_id,account_id,person_id,relationship,is_primary)
      SELECT '${id(1)}','${id(70)}',person_id,'Account holder',false FROM students LIMIT 1;`)
  const existing = JSON.parse(sql(`SELECT jsonb_build_object('id',p.id,'firstName',p.first_name,'lastName',p.last_name,'email',coalesce(p.email,''),'phone',coalesce(p.phone,''),'birthday',coalesce(p.date_of_birth::text,''),'activeTeacher',false) FROM students s JOIN people p ON p.id=s.person_id LIMIT 1;`))
  assert.throws(()=>sql(call('preview',{...p,operation_id:id(71),settings_revision:revision,contact:existing,students:[existing],lessons:[{...p.lessons[0],enrollment_id:id(72),series_id:id(73),student_key:existing.id,starts_on:'2026-12-03',through_date:'2026-12-31',lesson_time:'12:00:00'}]})), error=>String(error.stderr).includes('Account selection requires review'))
  // Fabricated imported evidence must not rescue a native series, and tampering revokes it.
  const saved = state()
  sql(`UPDATE enrollments SET custom_fields=custom_fields||'{"subscription_id":"fabricated","source_client_id":"fabricated","source_staff_id":"fabricated"}';`)
  assert.equal(sql(`SELECT operational_calendar_source_valid('${id(1)}','${id(52)}');`),'f','Imported-looking fields never certify native ownership')
  sql(`DELETE FROM native_enrollment_identities;`)
  assert.equal(sql(`SELECT operational_calendar_source_valid('${id(1)}','${id(52)}');`),'f','Missing native identity revokes ownership')
  assert.throws(()=>sql(`SELECT public.read_operational_calendar_series('${id(1)}','${id(2)}','supabase','${id(52)}');`), error=>String(error.stderr).includes('Source ownership or active lifecycle requires review'))
  assert.notEqual(state(), saved)
  for (const table of ['native_enrollment_operations','native_enrollment_identities','native_enrollment_drafts','operational_calendar_provisions']) {
    assert.equal(sql(`SELECT has_table_privilege('service_role','public.${table}','SELECT') OR has_table_privilege('anon','public.${table}','INSERT') OR has_table_privilege('authenticated','public.${table}','UPDATE');`),'f',`${table} grants stay closed`)
  }
  assert.equal(sql(`SELECT proacl IS NULL FROM pg_proc WHERE proname='native_enrollment_gateway';`),'f','Gateway grants are explicit')
  assert.equal(sql(`SELECT has_function_privilege('service_role','public.native_enrollment_gateway(uuid,uuid,text,text,jsonb,text,uuid)','EXECUTE');`),'t')
  assert.equal(sql(`SELECT has_function_privilege('anon','public.native_enrollment_gateway(uuid,uuid,text,text,jsonb,text,uuid)','EXECUTE');`),'f')
  console.log('PASS native enrollment: rollback preview, atomic save, native ownership, bounded service/availability policy, durable replay, qualification/account ambiguity denials, tamper revocation, closed grants and status receipt; synthetic isolated PostgreSQL only')
} finally {if(created)run(['rm','--force',name])}
