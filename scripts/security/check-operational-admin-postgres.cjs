/* eslint-disable @typescript-eslint/no-require-imports -- Disposable network-isolated synthetic PostgreSQL rehearsal. */
const { execFileSync, spawn } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const assert = require('node:assert/strict')
const name = `pulse-admin-work-${process.pid}`
const run = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', timeout: 45000, stdio: ['pipe', 'pipe', 'pipe'] }).trim()
const sql = text => run(['exec', '-i', name, 'psql', '-X', '-qAt', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'], text)
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const quote = value => `'${String(value).replaceAll("'", "''")}'`
const concurrent = text => new Promise(resolve => {
  const child=spawn('docker',['exec','-i',name,'psql','-X','-qAt','-U','postgres','-v','ON_ERROR_STOP=1'])
  let stdout='',stderr=''
  child.stdout.on('data',data=>{stdout+=data});child.stderr.on('data',data=>{stderr+=data})
  child.on('error',error=>resolve({code:1,stdout,stderr:String(error)}))
  child.on('close',code=>resolve({code,stdout,stderr}));child.stdin.end(text)
})
;(async()=>{
let created = false
try {
  run(['run','--detach','--rm','--name',name,'--network','none','--memory','512m','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17']);created=true
  let ready=false
  for(let i=0;i<80;i++){try{run(['exec',name,'pg_isready','-h','127.0.0.1','-U','postgres']);ready=true;break}catch{Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,100)}}
  assert.ok(ready)
  sql(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE tenants(id uuid PRIMARY KEY);
  CREATE TABLE roles(id uuid PRIMARY KEY,tenant_id uuid,key text);
  CREATE TABLE permissions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),key text UNIQUE,description text);
  CREATE TABLE role_permissions(role_id uuid,permission_id uuid,PRIMARY KEY(role_id,permission_id));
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
  const preflight=()=>sql(readFileSync(resolve(__dirname,'operational-admin-release-preflight.sql'),'utf8'))
  const beforeInstall=preflight()
  assert.match(beforeInstall,/operational_admin_assignments\|f/)
  for(const signature of ['operational_onboarding_gateway(uuid,uuid,text,text,bigint,jsonb)','operational_onboarding_owner(uuid,uuid,text)','validate_operational_setup(uuid,jsonb)','validate_operational_reservations(uuid,uuid)','operational_calendar_unique_instant(timestamp without time zone,text)','create_native_enrollment(uuid,uuid,text,jsonb)']) assert.ok(beforeInstall.includes(`public.${signature}|t`),`Missing dependency ${signature}`)
  const columnRows=beforeInstall.split('\n').filter(line=>/^(academy_workspaces|people|instructors|enrollments|operational_calendar_occurrences|operational_resource_bindings)\|/.test(line)&&line.split('|').length===5)
  assert.equal(columnRows.length,15)
  assert.ok(columnRows.every(line=>line.endsWith('|t')),'All required preflight column types match')
  sql(readFileSync(resolve(__dirname,'../../supabase/migrations/202611260009_operational_admin_assignments.sql'),'utf8'))
  if (process.env.CHECK_PUPIL_EXCEPTION_GATE === 'true') {
    for (const file of ['202611260010_existing_pupil_exception_reviews.sql','202611260011_existing_pupil_provision_binding.sql','202611260012_existing_pupil_availability_gate.sql','202611260013_pupil_review_lifecycle.sql']) sql(readFileSync(resolve(__dirname,'../../supabase/migrations',file),'utf8'))
  }
  if (process.env.CHECK_CALENDAR_CORRECTOR === 'true') {
    const predecessor=sql(`SELECT pg_get_functiondef('public.operational_calendar_gateway(uuid,uuid,text,text,uuid,bigint,text,text,jsonb,text)'::regprocedure);`)
    sql(predecessor.replace('Calendar owner authorization required','Unexpected synthetic predecessor'))
    assert.throws(()=>sql(readFileSync(resolve(__dirname,'../../supabase/migrations/202611260014_calendar_correction_access.sql'),'utf8')),error=>String(error.stderr).includes('Unexpected calendar authorization predecessor'))
    assert.equal(sql("SELECT count(*) FROM permissions WHERE key='calendar.correct';"),'0','Predecessor guard rolls back permission catalog changes')
    sql(predecessor)
    // Hosted correction writer uses compact equality and one-space indentation.
    // The exact owner guard must upgrade without normalizing unrelated SQL.
    const correctionPredecessor = sql("SELECT pg_get_functiondef('public.correct_operational_calendar_before_settings_gate(uuid,uuid,text,uuid,bigint,text,text,jsonb)'::regprocedure);")
    assert.ok(correctionPredecessor.includes("r.key = 'owner'"))
    sql(correctionPredecessor.replace("r.key = 'owner'", "r.key='owner'").replace('  IF p_auth_source IS NULL', ' IF p_auth_source IS NULL'))
    sql(readFileSync(resolve(__dirname,'../../supabase/migrations/202611260014_calendar_correction_access.sql'),'utf8'))
    sql(readFileSync(resolve(__dirname,'../../supabase/migrations/202611260015_pupil_review_operator.sql'),'utf8'))
    sql(readFileSync(resolve(__dirname,'../../supabase/migrations/202611260016_preserve_pupil_schedule.sql'),'utf8'))
    const corrector=id(92), adminRole=id(93)
    sql(`INSERT INTO roles VALUES('${adminRole}','${id(1)}','admin'); INSERT INTO tenant_memberships VALUES('${corrector}','${id(1)}','${adminRole}','active',true);`)
    const gateway=(action,revision=null,scope=null,patch=null,fingerprint=null,actor=corrector,auth='supabase',tenant=id(1))=>`SELECT operational_calendar_gateway('${tenant}','${actor}',${quote(auth)},${quote(action)},'${id(52)}',${revision===null?'NULL':revision},'Synthetic delegated correction',${scope?quote(scope):'NULL'},${patch?quote(JSON.stringify(patch))+'::jsonb':'NULL'},${fingerprint?quote(fingerprint):'NULL'});`
    const stable=state()
    assert.throws(()=>sql(gateway('read')),error=>String(error.stderr).includes('Calendar correction authorization required'))
    assert.equal(sql('SELECT count(*) FROM role_permissions;'),'0','Migration grants no roles')
    sql(`INSERT INTO role_permissions SELECT '${adminRole}',id FROM permissions WHERE key='calendar.correct';`)
    const read=JSON.parse(sql(`SET ROLE service_role; ${gateway('read')}`))
    assert.equal(read.id,id(52))
    assert.ok(JSON.parse(sql(gateway('list'))).some(s=>s.id===id(52)))
    const choices=JSON.parse(sql(gateway('choices')))
    assert.equal(choices.instructors[0].id,id(4))
    assert.equal(choices.bindings[0].room_id,'room')
    assert.deepEqual(Object.keys(choices.setup).sort(),['calendarPolicy','locations','teachers'])
    assert.deepEqual(Object.keys(choices.setup.teachers[0].values),['serviceIds'])
    assert.deepEqual(Object.keys(choices.setup.locations[0].rooms[0]).sort(),['allServices','capacity','id','name','serviceIds'])
    assert.equal(state(),stable,'Choices are read-only')
    for(const statement of [
      `SELECT operational_onboarding_gateway('${id(1)}','${corrector}','supabase','read');`,
      `SELECT operational_onboarding_gateway('${id(1)}','${corrector}','supabase','save',1,'{}');`,
      `SELECT operational_admin_gateway('${id(1)}','${corrector}','supabase','read');`,
      `SELECT pupil_exception_review_gateway('${id(1)}','${corrector}','supabase','preview',1,'${id(51)}',0,'revoke',NULL,NULL);`,
      `SELECT pupil_exception_operator_gateway('${id(1)}','${corrector}','supabase','read','${id(52)}');`,
      `SELECT preserve_pupil_schedule_gateway('${id(1)}','${corrector}','supabase','${id(40)}','preview','{}');`,
      call('preview',p,null,corrector),
      gateway('read',null,null,null,null,corrector,'supabase',id(99)),
    ]) assert.throws(()=>sql(statement))
    const occurrence=read.occurrences[0]
    const patch={occurrence_id:occurrence.id,wall_start:occurrence.wall_start,duration_minutes:occurrence.duration_minutes,teacher_person_id:occurrence.teacher_person_id,location:occurrence.location,room:occurrence.room,status:'cancelled'}
    const preview=JSON.parse(sql(gateway('preview',read.revision,'occurrence',patch)))
    assert.equal(state(),stable,'Administrator preview rolls back')
    sql(`DELETE FROM role_permissions WHERE role_id='${adminRole}';`)
    assert.throws(()=>sql(gateway('apply',read.revision,'occurrence',patch,preview.fingerprint)),error=>String(error.stderr).includes('Calendar correction authorization required'))
    assert.equal(state(),stable,'Revoked grant cannot apply a preview')
    sql(`INSERT INTO role_permissions SELECT '${adminRole}',id FROM permissions WHERE key='calendar.correct';`)
    for(const mutation of [
      `UPDATE tenant_memberships SET status='suspended' WHERE id='${corrector}';`,
      `UPDATE roles SET key='staff' WHERE id='${adminRole}';`,
      `UPDATE tenant_memberships SET legacy_access_enabled=false WHERE id='${corrector}';`,
    ]) assert.throws(()=>sql(`BEGIN; ${mutation} ${gateway('read',null,null,null,null,corrector,mutation.includes('legacy')?'legacy':'supabase')} COMMIT;`))
    assert.equal(JSON.parse(sql(gateway('read',null,null,null,null,corrector,'legacy'))).id,id(52))
    assert.throws(()=>sql(gateway('apply',read.revision,'occurrence',patch,'f'.repeat(64))))
    const saved=JSON.parse(sql(gateway('apply',read.revision,'occurrence',patch,preview.fingerprint)))
    assert.equal(saved.revision,read.revision+1)
    assert.equal(sql(`SELECT actor_membership_id FROM operational_calendar_changes WHERE id='${saved.change_id}';`),corrector)
    assert.throws(()=>sql(gateway('apply',read.revision,'occurrence',patch,preview.fingerprint)))
    const reverse={change_id:saved.change_id}, undo=JSON.parse(sql(gateway('preview',saved.revision,'reversal',reverse)))
    sql(gateway('apply',saved.revision,'reversal',reverse,undo.fingerprint))
    assert.equal(JSON.parse(sql(gateway('read'))).occurrences[0].status,'confirmed')
    const current=JSON.parse(sql(gateway('read')))
    const segment=current.segments[0]
    const seriesPatch={effective_from:'2026-12-15',weekday:2,lesson_time:'10:00:00',duration_minutes:segment.duration_minutes,teacher_person_id:segment.teacher_person_id,location:segment.location,room:segment.room}
    const seriesPreview=JSON.parse(sql(gateway('preview',current.revision,'series_from_date',seriesPatch)))
    const seriesSaved=JSON.parse(sql(gateway('apply',current.revision,'series_from_date',seriesPatch,seriesPreview.fingerprint)))
    assert.equal(seriesSaved.revision,current.revision+1)
    const endPatch={cancel_from:'2026-12-22T10:00:00'}
    const endPreview=JSON.parse(sql(gateway('preview',seriesSaved.revision,'end_schedule',endPatch)))
    const ended=JSON.parse(sql(gateway('apply',seriesSaved.revision,'end_schedule',endPatch,endPreview.fingerprint)))
    const restore={change_id:ended.change_id}, restorePreview=JSON.parse(sql(gateway('preview',ended.revision,'reversal',restore)))
    sql(gateway('apply',ended.revision,'reversal',restore,restorePreview.fingerprint))
    assert.equal(JSON.parse(sql(gateway('read'))).cancel_from,null)
    // Revocation first: the reader waits for the role grant lock, then denies.
    const revoking=concurrent(`BEGIN; DELETE FROM role_permissions WHERE role_id='${adminRole}'; SELECT pg_sleep(1); COMMIT;`)
    let locked=false
    for(let i=0;i<40;i++) {
      if(sql("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE relation='role_permissions'::regclass AND mode='RowExclusiveLock' AND granted);")==='t'){locked=true;break}
      await new Promise(resolve=>setTimeout(resolve,10))
    }
    assert.ok(locked,'Grant revocation acquired its lock first')
    const waiting=concurrent(gateway('read'))
    assert.equal((await revoking).code,0)
    const deniedRead=await waiting
    assert.notEqual(deniedRead.code,0); assert.match(deniedRead.stderr,/Calendar correction authorization required/)
    sql(`INSERT INTO role_permissions SELECT '${adminRole}',id FROM permissions WHERE key='calendar.correct';`)
    // Correction first: removal waits until the audited correction commits.
    const raceRead=JSON.parse(sql(gateway('read'))), racePatch={...patch,occurrence_id:raceRead.occurrences[0].id}
    const racePreview=JSON.parse(sql(gateway('preview',raceRead.revision,'occurrence',racePatch)))
    const correcting=concurrent(`BEGIN; ${gateway('apply',raceRead.revision,'occurrence',racePatch,racePreview.fingerprint)} SELECT pg_sleep(1); COMMIT;`)
    locked=false
    for(let i=0;i<40;i++) {
      if(sql("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE relation='role_permissions'::regclass AND mode='ShareLock' AND granted);")==='t'){locked=true;break}
      await new Promise(resolve=>setTimeout(resolve,10))
    }
    assert.ok(locked,'Correction holds permission stable until commit')
    const removing=concurrent(`DELETE FROM role_permissions WHERE role_id='${adminRole}';`)
    assert.equal((await correcting).code,0); assert.equal((await removing).code,0)
    assert.throws(()=>sql(gateway('read')),error=>String(error.stderr).includes('Calendar correction authorization required'))
    sql(`INSERT INTO role_permissions SELECT '${adminRole}',id FROM permissions WHERE key='calendar.correct';`)
    const raceSaved=JSON.parse(sql(gateway('read'))), raceReverse={change_id:raceSaved.latest_change.id}
    const raceUndo=JSON.parse(sql(gateway('preview',raceSaved.revision,'reversal',raceReverse)))
    sql(gateway('apply',raceSaved.revision,'reversal',raceReverse,raceUndo.fingerprint))
    for(const signature of ['operational_calendar_corrector(uuid,uuid,text)','operational_calendar_correction_choices(uuid,uuid,text,uuid)','correct_operational_calendar_before_settings_gate(uuid,uuid,text,uuid,bigint,text,text,jsonb)']) {
      assert.equal(sql(`SELECT has_function_privilege('service_role',${quote(signature)},'EXECUTE');`),'f')
      assert.equal(sql(`SELECT has_function_privilege('authenticated',${quote(signature)},'EXECUTE');`),'f')
    }
    console.log('PASS delegated corrections: explicit admin-only grant, no auto-grants, predecessor rollback, tenant/status/legacy denial, scoped minimal choices, preview rollback, grant removal before apply and both lock orders, exact audit actor, stale/fingerprint denial, occurrence/series/end/reversal scopes, owner settings/Admin/enrolment/exception denial and private ACLs')
  }
  const afterInstall=preflight()
  assert.match(afterInstall,/operational_admin_assignments\|t\|f\|f/,'RLS and no raw app-role writes')
  assert.match(afterInstall,/operational_admin_gateway\(uuid,uuid,text,text,jsonb,text\)\|t\|f\|t/,'Only service role calls gateway')
  assert.match(afterInstall,/write_operational_admin\(uuid,uuid,text,jsonb\)\|f\|f\|f/,'Private writer stays private')
  assert.match(afterInstall,/operational_admin_settings\|CREATE TRIGGER/)
  const proposal={action:'create',id:id(80),settings_revision:1,person_id:id(4),responsibility_id:'closing',location_id:'location',room_id:'',starts_on:'2026-12-01',through_date:'2026-12-15',starts_at:'11:00:00',duration_minutes:30,repeat:'weekly',include_ten_minute_break:false,notes:'Synthetic only',reason:'Test configured work'}
  sql(`UPDATE academy_workspaces SET state=jsonb_set(jsonb_set(jsonb_set(state,'{setup,adminResponsibilities}','[{"id":"closing","values":{"name":"Closing","enabled":"Yes"}}]'),'{setup,teachers,0,values,canPerformAdmin}','"yes"'),'{setup,teachers,0,values,locationIds}','["location"]'::text::jsonb);`)
  const admin=(action,body=proposal,fingerprint=null,actor=id(2),tenant=id(1))=>`SELECT public.operational_admin_gateway('${tenant}','${actor}','supabase',${quote(action)},${body?quote(JSON.stringify(body))+'::jsonb':'NULL'},${fingerprint?quote(fingerprint):'NULL'});`
  const snapshot=()=>sql(`SELECT jsonb_build_object('assignments',(SELECT jsonb_agg(a ORDER BY id) FROM operational_admin_assignments a),'occurrences',(SELECT jsonb_agg(o ORDER BY assignment_id,date) FROM operational_admin_occurrences o),'changes',(SELECT jsonb_agg(c ORDER BY id) FROM operational_admin_changes c),'school',(SELECT state||jsonb_build_object('revision',revision) FROM academy_workspaces WHERE tenant_id='${id(1)}'),'lessons',(SELECT jsonb_agg(o ORDER BY id) FROM operational_calendar_occurrences o));`)
  const adminBefore=snapshot(), review=JSON.parse(sql(admin('preview')))
  assert.equal(snapshot(),adminBefore,'Admin preview rolls back every write')
  assert.equal(review.assignment.occurrences.length,3)
  assert.equal(review.assignment.responsibility_name,'Closing')
  assert.equal(review.assignment.room_id,'','Admin does not implicitly reserve a teaching room')
  assert.throws(()=>sql(admin('apply',proposal,'f'.repeat(64))))
  assert.equal(snapshot(),adminBefore)
  const saved=JSON.parse(sql(admin('apply',proposal,review.fingerprint)))
  assert.equal(saved.settings_revision,2)
  assert.equal(JSON.parse(sql(admin('read',null))).assignments.length,1)
  const stable=snapshot()
  for(const patch of [
    {settings_revision:1},{id:id(80)},{person_id:id(99)},{responsibility_id:'missing'},
    {starts_at:'10:00:00'},{starts_at:'11:15:00'},{duration_minutes:20},
    {include_ten_minute_break:'true'},{room_id:'foreign'},{location_id:'foreign'},
    {notes:'x'.repeat(2001)},{through_date:'2027-12-01'},{starts_on:'2026-02-30'},
    {starts_on:'2026-11-01',through_date:'2026-11-01',repeat:'once'},
    {status:'confirmed'},{kind:'absence'},{person_id:null},
  ]) {
    assert.throws(()=>sql(admin('preview',{...proposal,id:id(81),settings_revision:2,...patch})),JSON.stringify(patch))
    assert.equal(snapshot(),stable,'Every rejected Admin proposal leaves state and audit unchanged')
  }
  for(const [actor,tenant] of [[id(99),id(1)],[id(2),id(99)]]) {
    assert.throws(()=>sql(admin('read',null,null,actor,tenant)))
    assert.equal(snapshot(),stable)
  }
  sql(`INSERT INTO roles VALUES('${id(90)}','${id(1)}','staff'); INSERT INTO tenant_memberships VALUES('${id(91)}','${id(1)}','${id(90)}','active',true);`)
  assert.throws(()=>sql(admin('read',null,null,id(91))))
  assert.throws(()=>sql(`SET ROLE authenticated; SELECT * FROM operational_admin_assignments;`))
  assert.throws(()=>sql(`SET ROLE service_role; SELECT * FROM operational_admin_changes;`))
  assert.equal(sql(`SELECT has_function_privilege('authenticated','public.operational_admin_gateway(uuid,uuid,text,text,jsonb,text)','EXECUTE');`),'f')
  assert.equal(sql(`SELECT has_function_privilege('service_role','public.write_operational_admin(uuid,uuid,text,jsonb)','EXECUTE');`),'f')

  // Staff changes are checked against existing Admin, not merely lessons.
  const staff=(values)=>`SELECT public.save_staff_work_settings('${id(1)}','${id(2)}','supabase',2,'${id(4)}',${quote(JSON.stringify(values))}::jsonb);`
  for(const values of [{canPerformAdmin:'no'},{locationIds:'[]'},{availability:'[]'},
    {availabilityWeeks:'[{"week":"2026-11-30","blocks":[]}]'},
    {availabilityOverrides:'[{"date":"2026-12-08","blocks":[]}]'},
    {timeOff:'[{"id":"off","start":"2026-12-08","end":"2026-12-08","allDay":true}]'}]) {
    assert.throws(()=>sql(staff(values)),JSON.stringify(values))
    assert.equal(snapshot(),stable,'Staff save rolls back setup and revision when Admin becomes invalid')
  }
  const rename=JSON.parse(sql(`SELECT state->'setup' FROM academy_workspaces WHERE tenant_id='${id(1)}';`))
  rename.adminResponsibilities[0].values={name:'Renamed closing',enabled:'No'}
  sql(`SELECT operational_onboarding_gateway('${id(1)}','${id(2)}','supabase','save',2,${quote(JSON.stringify(rename))}::jsonb);`)
  assert.equal(JSON.parse(sql(admin('read',null))).assignments[0].responsibility_name,'Closing','Rename/archive preserves booked labels')
  const archived=snapshot()
  assert.throws(()=>sql(admin('preview',{...proposal,id:id(82),settings_revision:3,starts_at:'12:00:00'})))
  assert.equal(snapshot(),archived,'Archived duty cannot be used for new work')
  const cancel={action:'cancel',id:id(80),settings_revision:3,revision:0,date:'2026-12-08',scope:'occurrence',reason:'Cancel synthetic occurrence'}
  const cancelReview=JSON.parse(sql(admin('preview',cancel)))
  assert.equal(snapshot(),archived,'Cancellation preview rolls back')
  sql(admin('apply',cancel,cancelReview.fingerprint))
  let rows=JSON.parse(sql(admin('read',null))).assignments[0]
  assert.deepEqual(rows.occurrences.map(o=>o.status),['confirmed','cancelled','confirmed'])
  const future={...cancel,settings_revision:4,revision:1,date:'2026-12-15',scope:'future'}
  sql(admin('apply',future,JSON.parse(sql(admin('preview',future))).fingerprint))
  rows=JSON.parse(sql(admin('read',null))).assignments[0]
  assert.deepEqual(rows.occurrences.map(o=>o.status),['confirmed','cancelled','cancelled'],'Earlier confirmed work remains')
  assert.equal(sql('SELECT count(*) FROM operational_admin_changes;'),'3')

  // Second native instructor, no teaching qualification: eligible for Admin only.
  sql(`INSERT INTO people(id,tenant_id,first_name,last_name) VALUES('${id(6)}','${id(1)}','Admin','Only'); INSERT INTO instructors(tenant_id,person_id) VALUES('${id(1)}','${id(6)}');`)
  const configured=JSON.parse(sql(`SELECT state->'setup' FROM academy_workspaces WHERE tenant_id='${id(1)}';`))
  configured.adminResponsibilities[0].values.enabled='Yes'
  configured.teachers.push({id:id(6),values:{name:'Admin Only',canPerformAdmin:'yes',serviceIds:'[]',assignments:'[]',locationIds:'["location"]',availability:JSON.stringify(Array.from({length:7},(_,day)=>({day,from:360,to:1320})))}})
  sql(`SELECT operational_onboarding_gateway('${id(1)}','${id(2)}','supabase','save',5,${quote(JSON.stringify(configured))}::jsonb);`)
  const noRoom={...proposal,id:id(83),person_id:id(6),settings_revision:6,starts_at:'10:00:00',repeat:'once',through_date:'2026-12-01'}
  const noRoomPreview=JSON.parse(sql(admin('preview',noRoom)))
  assert.equal(noRoomPreview.assignment.person_id,id(6))
  assert.throws(()=>sql(admin('preview',{...noRoom,room_id:'room'})),'Optional room conflicts with lesson even for a different person')
  sql(admin('apply',noRoom,noRoomPreview.fingerprint))
  const adminOnly=JSON.parse(sql(`SELECT state#>'{setup,teachers,1,values}' FROM academy_workspaces WHERE tenant_id='${id(1)}';`))
  assert.equal(adminOnly.serviceIds,'[]');assert.equal(adminOnly.assignments,'[]')

  // Add an actual four-hour teaching run, then another lesson after Admin.
  // Direct fixture writes remain inside the isolated database only.
  const series=id(52)
  sql(`DELETE FROM operational_calendar_occurrences WHERE series_id='${series}';
    INSERT INTO operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id,location,room) VALUES
    ('${id(1)}','${series}','2026-12-01','2026-12-01T06:00:00',240,'${id(4)}','Fictional School','One'),
    ('${id(1)}','${series}','2026-12-02','2026-12-01T10:30:00',30,'${id(4)}','Fictional School','One');`)
  const plain={...proposal,id:id(84),settings_revision:7,starts_at:'10:00:00',repeat:'once',through_date:'2026-12-01'}
  const beforeRest=snapshot()
  for(const [path,value,expected] of [
    ['{setup,calendarPolicy,0,values,policy}',JSON.stringify({...JSON.parse(configured.calendarPolicy[0].values.policy),version:1,capacity_unit:'everyone',series:[],commitments_reviewed_from:'2026-12-01',commitments_reviewed_through:'2026-12-31',blocks:[{id:'external',start:'2026-12-01T11:00:00',end:'2026-12-01T11:30:00',teacher_person_id:id(4),room_id:'',location_id:'location'}]}),'Admin conflicts with an external commitment'],
    ['{setup,policies}',[{id:'closure',values:{closures:'[{"start":"2026-12-01","end":"2026-12-01","location":"all"}]'}}],'School or location is closed'],
  ]) {
    assert.throws(()=>sql(`BEGIN; UPDATE academy_workspaces SET state=jsonb_set(state,${quote(path)},${quote(JSON.stringify(value))}::jsonb) WHERE tenant_id='${id(1)}'; ${admin('preview',{...plain,include_ten_minute_break:true})} COMMIT;`),error=>String(error.stderr).includes(expected))
    assert.equal(snapshot(),beforeRest,'Closure/external commitment denial rolls back the whole transaction')
  }
  assert.throws(()=>sql(admin('preview',plain)),error=>String(error.stderr).includes('Protected rest required'))
  assert.equal(snapshot(),beforeRest,'Admin work alone cannot replace mandatory rest')
  const protectedWork={...plain,include_ten_minute_break:true}
  const protectedReview=JSON.parse(sql(admin('preview',protectedWork)))
  assert.equal(snapshot(),beforeRest,'Protected-rest preview rolls back too')
  sql(admin('apply',protectedWork,protectedReview.fingerprint))
  const restState=snapshot()
  const cancelRest={action:'cancel',id:id(84),settings_revision:8,revision:0,date:'2026-12-01',scope:'occurrence',reason:'Releasing whole block leaves half-hour rest'}
  sql(admin('apply',cancelRest,JSON.parse(sql(admin('preview',cancelRest))).fingerprint))
  assert.notEqual(snapshot(),restState)
  // Lesson writes must check Admin reservations through the same wrapper.
  const beforeLesson=snapshot()
  assert.throws(()=>sql(`BEGIN; UPDATE operational_calendar_occurrences SET wall_start='2026-12-01T11:00:00' WHERE original_date='2026-12-02' AND series_id='${series}'; SELECT validate_operational_reservations('${id(1)}','${series}'); COMMIT;`),error=>String(error.stderr).includes('Admin conflicts with a lesson'))
  assert.equal(snapshot(),beforeLesson,'Rejected lesson writer leaves Admin, lessons, settings and audit untouched')
  const duplicate=structuredClone(configured);duplicate.adminResponsibilities.push(duplicate.adminResponsibilities[0])
  assert.throws(()=>sql(`SELECT operational_onboarding_gateway('${id(1)}','${id(2)}','supabase','save',9,${quote(JSON.stringify(duplicate))}::jsonb);`),error=>String(error.stderr).includes('Valid unique Admin duties required'))
  assert.equal(snapshot(),beforeLesson)
  // Both previews see free time. Shared Calendar locks allow one application;
  // the second recomputes against the winner and must roll back, not double-book.
  const racer={...proposal,id:id(85),settings_revision:9,person_id:id(6),starts_at:'12:00:00',repeat:'once',through_date:'2026-12-01'}
  const other={...racer,id:id(86)}
  const firstReview=JSON.parse(sql(admin('preview',racer))),secondReview=JSON.parse(sql(admin('preview',other)))
  const race=await Promise.all([concurrent(admin('apply',racer,firstReview.fingerprint)),concurrent(admin('apply',other,secondReview.fingerprint))])
  assert.equal(race.filter(r=>r.code===0).length,1,JSON.stringify(race))
  assert.equal(race.filter(r=>r.code!==0).length,1)
  assert.match(race.find(r=>r.code!==0).stderr,/Stale school settings revision|Admin assignment overlap/)
  assert.equal(sql(`SELECT count(*) FROM operational_admin_assignments WHERE id IN ('${id(85)}','${id(86)}');`),'1')
  const replace={action:'replace',id:id(83),settings_revision:10,revision:0,date:'2026-12-01',scope:'occurrence',reason:'Move Admin once',replacement:{...noRoom,id:id(87),settings_revision:11,starts_at:'13:00:00'}}
  const beforeReplace=snapshot(), replacementPreview=JSON.parse(sql(admin('preview',replace)))
  assert.equal(snapshot(),beforeReplace,'Atomic replacement preview rolls back cancellation and creation')
  assert.equal(replacementPreview.replaced_assignment.occurrences[0].status,'cancelled')
  assert.equal(replacementPreview.assignment.starts_at,'13:00:00')
  assert.throws(()=>sql(admin('preview',{...replace,replacement:{...replace.replacement,starts_at:'11:00:00',person_id:id(4)}})))
  assert.equal(snapshot(),beforeReplace,'Failed replacement restores old occurrence and both revisions/audits')
  sql(admin('apply',replace,replacementPreview.fingerprint))
  assert.equal(sql(`SELECT status FROM operational_admin_occurrences WHERE assignment_id='${id(83)}';`),'cancelled')
  assert.equal(sql(`SELECT status FROM operational_admin_occurrences WHERE assignment_id='${id(87)}';`),'confirmed')
  console.log('PASS isolated native Admin SQL: preview/apply rollback, recurring read, no implicit room, exact identity/owner/tenant/ACL, malformed and stale denials, Admin-only work, lesson/room/external overlap, closures, Staff rollback, archive/history, occurrence/future cancellation, protected rest versus Admin work, lesson-writer rollback and concurrent overlapping-write serialization')
} finally { if(created) run(['rm','--force',name]) }
})().catch(error=>{console.error(error);process.exitCode=1})
