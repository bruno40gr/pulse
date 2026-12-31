-- Loaded into the synthetic tuition rehearsal before the assignment scenarios.
alter table makeup_credits add column source_series_id uuid, add column expires_at timestamptz;
alter table makeup_credits add column reason text, add column policy_source text,
  add column notice_hours int, add column earned_at timestamptz default now();
create table operational_lesson_attendance(id uuid primary key default gen_random_uuid(),
 tenant_id uuid, occurrence_id uuid, student_person_id uuid,status text,unique(tenant_id,occurrence_id,student_person_id));
alter table operational_calendar_series add column revision bigint default 0;
alter table operational_calendar_occurrences add column teacher_person_id uuid,
  add column location text,add column room text,add column is_exception boolean default false,
  add column source_evidence jsonb default '{}',add unique(series_id,original_date);
create table operational_enrollment_lifecycles(tenant_id uuid,enrollment_id uuid,timezone text,starts_on date,ends_on date,holds tsmultirange,enrollment_sha256 text);
create table operational_calendar_segments(series_id uuid,effective_from date,weekday integer,lesson_time time,
 duration_minutes integer,teacher_person_id uuid,location text,room text,primary key(series_id,effective_from));
alter table enrollments add column if not exists session_name text;
create table operational_calendar_changes(id uuid default gen_random_uuid(), tenant_id uuid,series_id uuid,
 actor_membership_id uuid,auth_source text,changed_at timestamptz,reason text,scope text,effective_from date,
 occurrence_id uuid,before_revision bigint,after_revision bigint,before_image jsonb,after_image jsonb);
create function operational_enrollment_member(uuid,uuid,text) returns void language sql as $$
  select public.operational_onboarding_owner($1,$2,$3)
$$;
create table account_holders(tenant_id uuid,account_id uuid,person_id uuid);
create table tenant_memberships(tenant_id uuid,id uuid,role_id uuid, person_id uuid,status text,auth_user_id uuid,legacy_access_enabled boolean);
create table roles(id uuid,key text,tenant_id uuid);
-- The calendar's lower-level hours, admin-duty and membership guards are fixture
-- dependencies. Qualification, overlap, time zone and policy functions are real.
create function operational_calendar_corrector(uuid,uuid,text) returns void language plpgsql as $$
begin if $1 is distinct from $2 or $3<>'supabase' then raise insufficient_privilege; end if; end $$;
create function validate_recurring_calendar_hours(uuid,uuid) returns void language plpgsql as $$
begin if exists(select from operational_calendar_occurrences where tenant_id=$1 and series_id=$2
  and status='confirmed' and wall_start::time='23:00') then raise exception 'Outside hours'; end if; end $$;
create function validate_operational_admin(uuid) returns void language plpgsql as $$begin end$$;

create function rehearse_makeup(t uuid,a uuid,s uuid,e uuid,series uuid,period uuid) returns void language plpgsql as $$
declare
  teacher uuid:=gen_random_uuid(); holder uuid:=gen_random_uuid(); credit uuid:=gen_random_uuid();
  req uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); booked jsonb; lesson uuid;
  review jsonb; initial jsonb; current_preview jsonb; original_state jsonb; role_name text;
begin
  foreach role_name in array array['anon','authenticated','service_role'] loop
    assert has_function_privilege(role_name,'private_makeup_gateway(uuid,uuid,text,uuid,boolean,text,uuid,uuid,uuid,uuid,uuid,timestamp,uuid,jsonb)','execute')=(role_name='service_role');
    assert has_function_privilege(role_name,'private_makeup_times(uuid,uuid,text,uuid,boolean,uuid,timestamp)','execute')=(role_name='service_role');
    assert not has_function_privilege(role_name,'change_private_makeup(uuid,uuid,text,uuid,uuid,uuid,timestamp,uuid)','execute');
    assert not has_function_privilege(role_name,'review_private_makeup(uuid,uuid,text,uuid,uuid,uuid,timestamp,uuid,jsonb)','execute');
    assert has_function_privilege(role_name,'parent_portal_schedule(uuid,uuid,uuid)','execute')=(role_name='service_role');
    assert not has_table_privilege(role_name,'private_makeup_actions','SELECT,INSERT,UPDATE,DELETE');
  end loop;
  insert into people values(teacher,t,'Test','Teacher');
  insert into instructors values(t,teacher);
  insert into account_holders values(t,a,holder);
  insert into roles values(other,'admin',t);
  insert into tenant_memberships values(t,t,other,t,'active',t,false),(t,holder,other,holder,'active',holder,false);
  insert into account_holders values(t,other,t);
  select state into original_state from academy_workspaces where tenant_id=t;
  update academy_workspaces set state=jsonb_set(state,'{setup}',state->'setup'||jsonb_build_object(
    'teachers',jsonb_build_array(jsonb_build_object('id',teacher,'values',jsonb_build_object('serviceIds','["piano"]'))),
    'calendarPolicy',jsonb_build_array(jsonb_build_object('values',jsonb_build_object('policy',
      jsonb_build_object('series',jsonb_build_array(jsonb_build_object('series_id',series,'service_id','piano')))::text))))) where tenant_id=t;
  update operational_calendar_occurrences set teacher_person_id=teacher,location='Main',room='A' where series_id=series;
  insert into makeup_credits(id,tenant_id,student_id,enrollment_id,status,source_series_id,source_occurrence_id)
    select credit,t,s,e,'available',series,id from operational_calendar_occurrences where series_id=series and status='cancelled';
  assert jsonb_array_length(private_makeup_gateway(t,holder,'supabase',holder,true,'list',null,null,null,null,null,null,null,null)->'credits')=1;
  assert jsonb_array_length(private_makeup_gateway(t,t,'supabase',t,true,'list',null,null,null,null,null,null,null,null)->'credits')=0;
  assert jsonb_array_length(private_makeup_gateway(t,t,'supabase',t,false,'list',null,null,e,null,null,null,null,null)->'credits')=1;
  begin
    perform private_makeup_gateway(t,t,'supabase',t,true,'preview',null,null,null,credit,req,'2028-02-17 15:00',null,null);
    raise exception 'Another account previewed a credit';
  exception when insufficient_privilege then null; end;
  begin
    perform private_makeup_gateway(t,holder,'supabase',t,true,'list',null,null,null,null,null,null,null,null);
    raise exception 'Wrong login accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform private_makeup_gateway(t,t,'supabase',t,true,'week',null,null,null,credit,null,'2028-02-07',null,null);
    raise exception 'Cross-account reference returned';
  exception when insufficient_privilege then null; end;
  review:=private_makeup_gateway(t,holder,'supabase',holder,true,'week',null,null,null,credit,null,'2028-02-07',null,null);
  assert jsonb_array_length(review->'lessons')=1 and review#>>'{lessons,0,studentId}'=s::text;
  assert not (review#>'{lessons,0}' ?| array['teacher','room']);
  -- A sibling in a shared lesson is visible, unrelated classmates are not.
  begin
    insert into people values(other,t,'Sibling','Test'),(holder,t,'Other','Account');
    insert into accounts values(other,t,'Other');
    insert into students values(other,t,a,other),(holder,t,other,holder);
    insert into enrollments values(other,t,other,'active','group','Monthly','{}','Voice'),
      (holder,t,holder,'active','group','Monthly','{}','Voice');
    insert into operational_calendar_series values(other,t,holder,holder,'America/Los_Angeles','2028-01-31','2028-03-30',null);
    insert into operational_calendar_series_students values(other,t,other,other,'2028-02-01',null),(other,t,holder,holder,'2028-02-01',null);
    insert into operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,status)
      values(t,other,'2028-02-17','2028-02-17 15:00',30,'confirmed');
    review:=private_makeup_gateway(t,holder,'supabase',holder,true,'week',null,null,null,credit,null,'2028-02-14',null,null);
    assert jsonb_array_length(review->'lessons')=1 and review#>>'{lessons,0,name}'='Sibling';
    set local role service_role;
    review:=parent_portal_schedule(t,holder,holder);
    assert jsonb_array_length(review->'students')=2;
    assert jsonb_array_length(review->'lessons')=6;
    assert not exists(select from jsonb_array_elements(review->'lessons') x where x->>'date'='2028-02-15');
    assert review#>>'{lessons,0,time}'='00:00' and review#>>'{lessons,0,timezone}'='America/Los_Angeles';
    assert review#>>'{lessons,0,room}'='A' and review#>>'{lessons,0,teacher}'='Test Teacher';
    assert review#>>'{lessons,0,program}'='Piano' and review#>>'{lessons,0,duration}'='30';
    assert not exists(select from jsonb_array_elements(review->'students') x where x->>'id'=holder::text);
    assert (select count(*)=1 from jsonb_array_elements(review->'lessons') x where x->>'studentId'=other::text);
    assert not exists(select from jsonb_array_elements(review->'lessons') x where x->>'studentId'=holder::text
      or x ?| array['account','source_evidence','enrollment_id','payer','notes']);
    begin perform parent_portal_schedule(t,holder,t); assert false; exception when insufficient_privilege then null; end;
    begin perform parent_portal_schedule(other,holder,holder); assert false; exception when insufficient_privilege then null; end;
    reset role;
    update operational_calendar_series_students set left_on='2028-02-17' where series_id=other;
    assert not exists(select from jsonb_array_elements(parent_portal_schedule(t,holder,holder)->'lessons') x where x->>'studentId'=other::text);
    update tenant_memberships set status='suspended' where id=holder;
    begin perform parent_portal_schedule(t,holder,holder); assert false; exception when insufficient_privilege then null; end;
    update tenant_memberships set status='active' where id=holder;
    delete from account_holders where person_id=holder;
    begin perform parent_portal_schedule(t,holder,holder); assert false; exception when insufficient_privilege then null; end;
    raise exception using errcode='P0M03';
  exception when sqlstate 'P0M03' then null; end;
  initial:=preview_contact_cycle_draft(t,a,s,t,period);
  update academy_workspaces set state=jsonb_set(state,'{setup,policies}','[{"values":{"familyMakeup":"off"}}]') where tenant_id=t;
  begin
    perform change_private_makeup(t,holder,'holder',a,credit,req,'2028-02-17 15:00',null);
    raise exception 'Disabled family booking accepted';
  exception when insufficient_privilege then null; end;
  update academy_workspaces set state=state#-'{setup,policies}' where tenant_id=t;
  update enrollments set custom_fields=custom_fields||'{"status":"active"}' where id=e;
  begin
    perform change_private_makeup(t,holder,'holder',a,credit,req,'2028-02-17 15:00',null);
    raise exception 'Missing subscription dates accepted';
  exception when raise_exception then assert sqlerrm='Reviewed private enrollment required'; end;
  insert into operational_enrollment_lifecycles select t,e,'America/Los_Angeles','2028-01-31',null,
    '{}'::tsmultirange,encode(sha256(convert_to(to_jsonb(en)::text,'UTF8')),'hex') from enrollments en where en.id=e;
  perform rehearse_attendance(t,a,s,e,series,period,holder,teacher);
  update makeup_credits set expires_at='2028-02-16' where id=credit;
  begin
    perform change_private_makeup(t,holder,'holder',a,credit,req,'2028-02-17 15:00',null);
    raise exception 'Slot after credit expiry accepted';
  exception when sqlstate 'PT409' then null; end;
  assert private_makeup_times(t,holder,'supabase',holder,true,credit,'2028-02-17 15:00')->'times'='[]'::jsonb;
  update makeup_credits set expires_at=null where id=credit;
  update operational_enrollment_lifecycles set holds=tsmultirange(tsrange('2028-02-17 15:20','2028-02-17 16:00')) where tenant_id=t;
  begin
    perform change_private_makeup(t,holder,'holder',a,credit,req,'2028-02-17 15:00',null);
    raise exception 'Subscription hold ignored';
  exception when raise_exception then assert sqlerrm='Subscription is on hold or outside service dates'; end;
  assert not ((private_makeup_times(t,holder,'supabase',holder,true,credit,'2028-02-17 15:00')->'times') ? '2028-02-17T15:00');
  update operational_enrollment_lifecycles set holds='{}' where tenant_id=t;
  assert private_makeup_times(t,holder,'supabase',holder,true,credit,'2028-02-17 23:45')->'times'='[]'::jsonb;
  assert private_makeup_times(t,holder,'supabase',holder,true,credit,'2028-02-17 20:30')->'times'='["2028-02-17T20:30"]'::jsonb;
  begin
    perform change_private_makeup(t,holder,'holder',a,credit,req,'2028-02-17 23:00',null);
    raise exception 'Family booking hours ignored';
  exception when raise_exception then assert sqlerrm='Outside family booking hours'; end;
  begin
    perform change_private_makeup(t,other,'holder',a,credit,req,'2028-02-17 15:00',null);
    raise exception 'Wrong holder allowed';
  exception when insufficient_privilege then null; end;
  begin
    perform change_private_makeup(t,t,'supabase',a,credit,req,'2028-02-17 23:00',null);
    raise exception 'Outside hours allowed';
  exception when raise_exception then assert sqlerrm='Outside hours'; end;
  insert into operational_calendar_series values(other,t,other,other,'America/Los_Angeles','2028-01-31','2028-03-30',null);
  insert into operational_calendar_occurrences(tenant_id,series_id,original_date,wall_start,duration_minutes,teacher_person_id,location,room,status)
    values(t,other,'2028-02-17','2028-02-17 15:15',30,teacher,'Main','B','confirmed');
  begin
    perform change_private_makeup(t,holder,'holder',a,credit,req,'2028-02-17 15:00',null);
    raise exception 'Teacher overlap allowed';
  exception when raise_exception then assert sqlerrm='Calendar resource overlap'; end;
  begin
    perform private_makeup_times(t,t,'supabase',t,true,credit,'2028-02-17 15:00');
    raise exception 'Times disclosed to another account';
  exception when insufficient_privilege then null; end;
  review:=private_makeup_times(t,holder,'supabase',holder,true,credit,'2028-02-17 15:00');
  assert review->'times'='["2028-02-17T15:45","2028-02-17T16:00","2028-02-17T16:15","2028-02-17T16:30","2028-02-17T16:45"]'::jsonb;
  assert private_makeup_times(t,t,'supabase',t,false,credit,'2028-02-17 15:00')=review;
  assert not exists(select from private_makeup_actions where credit_id=credit);
  assert not exists(select from operational_calendar_occurrences where series_id=series and original_date='2028-02-17');
  assert exists(select from makeup_credits where id=credit and status='available');
  update operational_calendar_occurrences set teacher_person_id=other,room='A' where series_id=other;
  begin
    perform change_private_makeup(t,holder,'holder',a,credit,req,'2028-02-17 15:00',null);
    raise exception 'Room overlap allowed';
  exception when raise_exception then assert sqlerrm='Calendar resource overlap'; end;
  update operational_calendar_occurrences set room='B' where series_id=other;
  insert into operational_calendar_series_students values(other,t,other,s,'2028-01-01',null);
  begin
    perform change_private_makeup(t,holder,'holder',a,credit,req,'2028-02-17 15:00',null);
    raise exception 'Student overlap allowed';
  exception when raise_exception then assert sqlerrm='Student already booked'; end;
  delete from operational_calendar_series_students where series_id=other;
  delete from operational_calendar_occurrences where series_id=other;
  delete from operational_calendar_series where id=other;
  assert exists(select from makeup_credits where id=credit and status='available' and booked_occurrence_id is null);
  assert not exists(select from operational_calendar_occurrences where series_id=series and original_date='2028-02-17');
  -- A real family has no membership. Rehearse its full flow, then roll it back.
  declare parent uuid:=gen_random_uuid(); login uuid:=gen_random_uuid(); address text:='family@example.invalid';
  begin
    insert into people(id,tenant_id,first_name,email) values(parent,t,'Parent',address);
    insert into auth.users values(login,address,now(),now());
    insert into account_holders values(t,a,parent);
    assert parent_email_attempt(t,address,true);
    perform claim_parent_portal(t,login);
    declare target uuid; token text; options jsonb; proposal jsonb; staff_quote jsonb;
    begin
      select id into strict target from operational_calendar_occurrences where series_id=series and original_date='2028-02-08';
      select x->'options' into strict options from jsonb_array_elements(parent_login_schedule(t,login)->'lessons') x where x->>'id'=target::text;
      token:=options->>'version';
      assert options->>'move'='true' and options->>'credit'='true' and options->>'cancel'='true';
      if to_regprocedure('public.compute_scheduling_financial_consequences(uuid,jsonb)') is not null then
      -- Compare the same occurrence and live policy across the two callers.
      proposal:=jsonb_build_object('accountId',a,'seriesId',series,'occurrenceId',target,
        'studentId',s,'enrollmentId',e,'initiator','family','scope','occurrence','kind','cancel_lesson');
      staff_quote:=compute_scheduling_financial_consequences(t,proposal);
      assert (staff_quote#>>'{makeup,delta}')::int=(options->>'credit')::boolean::int;
      assert (staff_quote#>>'{financial,balanceDeltaCents}')::int=0;
      staff_quote:=compute_scheduling_financial_consequences(t,proposal||jsonb_build_object(
        'kind','reschedule_one_time','proposedWallStart','2028-02-17 15:00'));
      assert staff_quote->>'canConfirm'='true' and staff_quote#>>'{makeup,action}'='preserve';
      assert (staff_quote#>>'{financial,balanceDeltaCents}')::int=0;
      end if;
      -- Exercise the actual parent and staff gateways on the same lesson. Roll back each decision.
      declare payload jsonb; quote jsonb; submitted jsonb; decision jsonb; outcome text;
      begin
        foreach outcome in array array['withdraw','decline','approve'] loop
          begin
            payload:=jsonb_build_object('lesson',target,'scope','recurring','changeType','move',
              'proposedStart','2028-02-08T15:00','clientRequestId',gen_random_uuid());
            quote:=parent_lesson_change_gateway(t,login,'preview',payload);
            assert quote->>'executionMode'='staff_approval' and quote->>'feeCents'='0';
            payload:=payload||jsonb_build_object('version',quote->>'version');
            begin
              perform parent_lesson_change_gateway(t,login,'submit',payload||jsonb_build_object('proposedStart','2028-02-08T16:00'));
              assert false, 'Changed target accepted with prior review';
            exception when sqlstate 'PT409' then null; end;
            begin
              perform parent_lesson_change_gateway(t,login,'submit',payload||jsonb_build_object('scope','one_time'));
              assert false, 'Changed scope accepted with prior review';
            exception when sqlstate 'PT409' then null; end;
            submitted:=parent_lesson_change_gateway(t,login,'submit',payload);
            assert submitted#>>'{request,status}'='pending';
            assert parent_lesson_change_gateway(t,login,'submit',payload)->>'duplicate'='true';
            begin
              perform parent_lesson_change_gateway(t,login,'submit',payload||jsonb_build_object('scope','one_time'));
              assert false, 'Changed retry accepted';
            exception when sqlstate 'PT409' then null; end;
            assert (select wall_start='2028-02-08' from operational_calendar_occurrences where id=target);
            decision:=jsonb_build_object('requestId',submitted#>>'{request,id}','reason','Fictional staff decision');
            if outcome='withdraw' then
              perform parent_lesson_change_gateway(t,login,outcome,decision);
            else
              perform staff_lesson_change_gateway(t,t,'supabase',outcome,decision);
            end if;
            assert parent_lesson_change_gateway(t,login,'list')#>>'{requests,0,status}'=
              case outcome when 'withdraw' then 'withdrawn' when 'approve' then 'approved' else 'declined' end;
            assert (select wall_start=case when outcome='approve' then timestamp '2028-02-08 15:00'
              else timestamp '2028-02-08' end from operational_calendar_occurrences where id=target);
            if outcome='approve' then
              assert exists(select from operational_calendar_segments where series_id=series
                and effective_from='2028-02-08' and lesson_time='15:00');
            end if;
            raise exception using errcode='P0L04';
          exception when sqlstate 'P0L04' then null; end;
        end loop;
        raise notice 'Parent submission, retry, withdrawal, staff decline and approval passed';
      end;
      begin perform change_parent_lesson(t,other,target,token,'cancel',null); assert false; exception when insufficient_privilege then null; end;
      begin
        update academy_workspaces set state=jsonb_set(state,'{setup,policies}','[{"values":{"familyCancel":"off","familyReschedule":"off"}}]') where tenant_id=t;
        options:=parent_lesson_options(t,a,target);
        assert options->>'move'='false' and options->>'cancel'='false';
        begin perform change_parent_lesson(t,login,target,token,'cancel',null); assert false; exception when sqlstate 'PT409' then null; end;
        begin perform change_parent_lesson(t,login,target,options->>'version','cancel',null); assert false; exception when insufficient_privilege then null; end;
        update academy_workspaces set state=jsonb_set(state,'{setup,policies}','[{"values":{"notice":"48 hours","late":"no makeup"}}]') where tenant_id=t;
        update operational_calendar_occurrences set wall_start=date_trunc('minute',now() at time zone 'America/Los_Angeles')+interval '2 hours' where id=target;
        options:=parent_lesson_options(t,a,target);
        assert options->>'credit'='false' and options->>'notice'='48' and options->>'timely'='false';
        if to_regprocedure('public.compute_scheduling_financial_consequences(uuid,jsonb)') is not null then
          -- The synthetic short-notice clock often moves a 2028 lesson outside
          -- its verified period. Staff must then refuse even a zero-dollar quote.
          if exists(select from contact_billing_periods bp join operational_calendar_occurrences o on o.id=target
              where bp.id=period and o.wall_start::date>=bp.service_start and o.wall_start::date<bp.service_end) then
            staff_quote:=compute_scheduling_financial_consequences(t,proposal);
            assert staff_quote#>>'{makeup,noticeHours}'=options->>'notice';
            assert (staff_quote#>>'{makeup,delta}')::int=(options->>'credit')::boolean::int;
            assert (staff_quote#>>'{financial,balanceDeltaCents}')::int=0;
          else
            begin
              perform compute_scheduling_financial_consequences(t,proposal);
              assert false,'Out-of-period staff cancellation was accepted';
            exception when sqlstate 'PT409' then
              assert sqlerrm='Review billing coverage for all affected dates';
            end;
          end if;
          raise notice 'Parent and staff move and cancellation coverage checks passed';
        end if;
        assert change_parent_lesson(t,login,target,options->>'version','cancel',null)->>'credit'='false';
        assert not exists(select from makeup_credits where source_occurrence_id=target);
        raise exception using errcode='P0L03';
      exception when sqlstate 'P0L03' then null; end;
      assert change_parent_lesson(t,login,target,token,'times','2028-02-17 15:00')->'times' ? '2028-02-17T15:00';
      assert exists(select from operational_calendar_occurrences where id=target and wall_start='2028-02-08');
      begin perform change_parent_lesson(t,login,target,token,'move','2028-03-06 15:00'); assert false; exception when sqlstate 'PT409' then null; end;
      perform change_parent_lesson(t,login,target,token,'move','2028-02-17 15:00');
      assert exists(select from operational_calendar_occurrences where id=target and wall_start='2028-02-17 15:00' and original_date='2028-02-08');
      begin perform change_parent_lesson(t,login,target,token,'cancel',null); assert false; exception when sqlstate 'PT409' then null; end;
      token:=parent_lesson_options(t,a,target)->>'version';
      assert change_parent_lesson(t,login,target,token,'cancel',null)->>'credit'='true';
      begin perform change_parent_lesson(t,login,target,token,'cancel',null); assert false; exception when sqlstate 'PT409' then null; end;
      assert (select count(*) from makeup_credits where source_occurrence_id=target)=1;
      assert (select count(*) from parent_lesson_changes where occurrence_id=target)=2;
      raise notice 'Parent move, cancellation and stale review checks passed';
      raise exception using errcode='P0L02';
    exception when sqlstate 'P0L02' then null; end;
    assert jsonb_array_length(private_makeup_gateway(t,null,'parent',login,true,'list',null,null,null,null,null,null,null,null)->'credits')=1;
    begin
      perform private_makeup_gateway(t,null,'parent',login,false,'list',a,null,null,null,null,null,null,null);
      raise exception 'Family accepted as staff';
    exception when insufficient_privilege then null; end;
    review:=private_makeup_gateway(t,null,'parent',login,true,'preview',null,null,null,credit,req,'2028-02-17 15:00',null,null);
    booked:=private_makeup_gateway(t,null,'parent',login,true,'confirm',null,null,null,credit,req,'2028-02-17 15:00',null,review);
    assert booked->>'outcome'='booked';
    lesson:=(booked->>'occurrence')::uuid;
    req:=gen_random_uuid();
    review:=private_makeup_gateway(t,null,'parent',login,true,'preview',null,null,null,credit,req,null,lesson,null);
    perform private_makeup_gateway(t,null,'parent',login,true,'confirm',null,null,null,credit,req,null,lesson,review);
    assert exists(select from makeup_credits where id=credit and status='available');
    delete from account_holders where person_id=parent;
    begin
      perform private_makeup_gateway(t,null,'parent',login,true,'list',null,null,null,null,null,null,null,null);
      raise exception 'Removed holder retained makeup access';
    exception when insufficient_privilege then null; end;
    raise notice 'Parent makeup booking, cancellation and removal passed';
    raise exception using errcode='P0F02';
  exception when sqlstate 'P0F02' then null; end;
  review:=private_makeup_gateway(t,holder,'supabase',holder,true,'preview',null,null,null,credit,req,'2028-02-17 15:00',null,null);
  assert review->>'outcome'='booked' and not exists(select from private_makeup_actions where request_id=req);
  assert exists(select from makeup_credits where id=credit and status='available');
  begin
    perform review_private_makeup(t,holder,'holder',a,credit,req,'2028-02-17 16:00',null,review);
    raise exception 'Changed slot accepted';
  exception when sqlstate 'PT409' then assert sqlerrm='Review changed makeup'; end;
  delete from account_holders where tenant_id=t and person_id=holder;
  begin
    perform private_makeup_gateway(t,holder,'supabase',holder,true,'confirm',null,null,null,credit,req,'2028-02-17 15:00',null,review);
    raise exception 'Former account holder confirmed a booking';
  exception when insufficient_privilege then null; end;
  insert into account_holders values(t,a,holder);
  booked:=private_makeup_gateway(t,holder,'supabase',holder,true,'confirm',null,null,null,credit,req,'2028-02-17 15:00',null,review);
  lesson:=(booked->>'occurrence')::uuid;
  assert private_makeup_gateway(t,t,'supabase',t,false,'week',null,null,null,credit,null,'2028-02-14',null,null)#>>'{lessons,0,makeup}'='true';
  begin
    insert into people values(holder,t,'Parent','Example');
    assert exists(select from jsonb_array_elements(parent_portal_schedule(t,holder,holder)->'lessons') x
      where x->>'id'=lesson::text and x->>'makeup'='true');
    raise exception using errcode='P0M03';
  exception when sqlstate 'P0M03' then null; end;
  assert booked=review_private_makeup(t,holder,'holder',a,credit,req,'2028-02-17 15:00',null,review);
  assert exists(select from makeup_credits where id=credit and status='booked' and booked_occurrence_id=lesson);
  begin
    perform change_private_makeup(t,t,'supabase',a,credit,gen_random_uuid(),'2028-02-18 15:00',null);
    raise exception 'Credit spent twice';
  exception when sqlstate 'PT409' then null; end;
  begin
    update operational_calendar_occurrences set status='cancelled' where id=lesson;
    raise exception 'Generic cancellation accepted';
  exception when sqlstate 'PT409' then null; end;
  current_preview:=preview_contact_cycle_draft(t,a,s,t,period);
  assert initial->'lessons'=current_preview->'lessons' and current_preview->>'grossCents'='7200'
    and current_preview#>>'{excludedMakeups,0,id}'=lesson::text;
  update academy_workspaces set state=jsonb_set(state,'{setup,policies}','[{"values":{"familyCancel":"off"}}]') where tenant_id=t;
  begin
    perform change_private_makeup(t,holder,'holder',a,credit,other,null,lesson);
    raise exception 'Disabled family cancellation accepted';
  exception when insufficient_privilege then null; end;
  review:=private_makeup_gateway(t,t,'supabase',t,false,'preview',null,null,null,credit,other,null,lesson,null);
  assert review->>'outcome'='available';
  assert exists(select from makeup_credits where id=credit and status='booked' and booked_occurrence_id=lesson);
  assert private_makeup_gateway(t,t,'supabase',t,false,'confirm',null,null,null,credit,other,null,lesson,review)->>'outcome'='available';
  assert exists(select from operational_calendar_occurrences where id=lesson and status='cancelled');
  update academy_workspaces set state=jsonb_set(state,'{setup,policies}','[{"values":{"notice":"999999","lateAction":"Staff review"}}]') where tenant_id=t;
  booked:=change_private_makeup(t,t,'supabase',a,credit,gen_random_uuid(),'2028-02-18 15:00',null);
  begin
    perform change_private_makeup(t,holder,'holder',a,credit,gen_random_uuid(),null,(booked->>'occurrence')::uuid);
    raise exception 'Staff review skipped';
  exception when raise_exception then assert sqlerrm='Review cancellation policy'; end;
  update academy_workspaces set state=jsonb_set(state,'{setup,policies,0,values,lateAction}','"Forfeit lesson"') where tenant_id=t;
  assert change_private_makeup(t,holder,'holder',a,credit,gen_random_uuid(),null,(booked->>'occurrence')::uuid)->>'outcome'='forfeited';
  assert (select count(*) from private_makeup_actions where tenant_id=t)=4;
  update academy_workspaces set state=original_state where tenant_id=t;
  delete from makeup_credits where id=credit;
  -- Fixture cleanup only. Production keeps cancelled occurrences for audit.
  alter table operational_calendar_occurrences disable trigger protect_private_makeup;
  delete from operational_calendar_occurrences where series_id=series and is_exception;
  alter table operational_calendar_occurrences enable trigger protect_private_makeup;
  delete from operational_enrollment_lifecycles where tenant_id=t;
  update enrollments set custom_fields=custom_fields-'status' where id=e;
  delete from instructors where person_id=teacher;
end $$;
