-- Scheduling › ODE-35. Review only. Requires Teacher Day, cancellation safeguards
-- and private makeup booking, gateway and times. No historical attendance replay.
begin;
set local lock_timeout='5s';
alter table public.makeup_credits
  add column attendance_id uuid unique references public.operational_lesson_attendance(id) on delete restrict,
  add column attendance_withdrawn boolean not null default false,
  add constraint attendance_credit_state check (not attendance_withdrawn or
    (attendance_id is not null and status='forfeited' and booked_occurrence_id is null));

-- The original lesson stays on the calendar and in tuition. A replacement must
-- have a credit linked to a current absence for this exact student and source.
create function public.is_private_absence(p_tenant uuid,p_student uuid,p_occurrence uuid,p_attendance uuid)
returns boolean language sql stable set search_path='' as $$
 select exists(select from public.operational_lesson_attendance a
   join public.students st on st.tenant_id=a.tenant_id and st.person_id=a.student_person_id
   where a.id=p_attendance and a.tenant_id=p_tenant and a.occurrence_id=p_occurrence
     and st.id=p_student and a.status in ('No-show','Excused absence'))
$$;
revoke all on function public.is_private_absence(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;

-- Preserve the reviewed authorization and conflict checks in both functions.
-- Abort on a different predecessor instead of installing a partial update.
do $upgrade$
declare
 writer regprocedure:='public.change_private_makeup(uuid,uuid,text,uuid,uuid,uuid,timestamp,uuid)'::regprocedure;
 gateway regprocedure:='public.private_makeup_gateway(uuid,uuid,text,uuid,boolean,text,uuid,uuid,uuid,uuid,uuid,timestamp,uuid,jsonb)'::regprocedure;
 body text;
begin
 body:=pg_get_functiondef(writer);
 if position('series_id=s.id and status=''cancelled'';' in body)=0 then raise exception 'Review private makeup writer'; end if;
 execute replace(body,'series_id=s.id and status=''cancelled'';',
   'series_id=s.id and ((status=''cancelled'' and k.attendance_id is null) or
    (status=''confirmed'' and public.is_private_absence(p_tenant,k.student_id,k.source_occurrence_id,k.attendance_id)));');
 body:=pg_get_functiondef(gateway);
 if position('src.status=''cancelled''' in body)=0 or position('''redeemed''' in body)=0 then raise exception 'Review private makeup gateway'; end if;
 execute replace(replace(body,'src.status=''cancelled''',
   '((src.status=''cancelled'' and c.attendance_id is null) or
     (src.status=''confirmed'' and public.is_private_absence(p_tenant,c.student_id,src.id,c.attendance_id)))'),
     '''redeemed''','''used''');
end $upgrade$;

create function public.record_private_attendance_credit() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 lesson public.operational_calendar_occurrences;
 series_row public.operational_calendar_series;
 prior public.makeup_credits;
 policy jsonb;
 recorded timestamptz:=statement_timestamp();
 starts timestamptz;
 notice integer;
 months integer;
 decision text;
begin
 if tg_op='UPDATE' then
   if (old.id,old.tenant_id,old.occurrence_id,old.student_person_id) is distinct from
     (new.id,new.tenant_id,new.occurrence_id,new.student_person_id) then raise invalid_parameter_value; end if;
   if old.status=new.status then return new; end if;
 end if;
 select * into strict lesson from public.operational_calendar_occurrences
   where tenant_id=new.tenant_id and id=new.occurrence_id for update;
 if lesson.status<>'confirmed' then return new; end if;
 select s.* into series_row from public.operational_calendar_series s
   join public.students st on st.id=s.student_id and st.tenant_id=s.tenant_id
   join public.enrollments e on e.id=s.enrollment_id and e.student_id=st.id and e.tenant_id=s.tenant_id
   where s.id=lesson.series_id and s.tenant_id=lesson.tenant_id and st.person_id=new.student_person_id
     and e.service_type='private';
 if not found or exists(select from public.operational_calendar_series_students r
   where r.tenant_id=lesson.tenant_id and r.series_id=lesson.series_id
   and ((r.student_id,r.enrollment_id) is distinct from (series_row.student_id,series_row.enrollment_id)
     or r.joined_on>lesson.original_date or r.left_on<=lesson.original_date))
   then return new; end if;
 starts:=public.operational_calendar_unique_instant(lesson.wall_start,series_row.timezone);
 if lesson.source_evidence ? 'makeup_credit' then
   -- Attendance spends the existing booking. Never issue a makeup for a makeup.
   if starts>recorded then raise exception 'Replacement has not started' using errcode='PT409'; end if;
   update public.makeup_credits set status='used'
    where tenant_id=new.tenant_id and booked_occurrence_id=lesson.id and student_id=series_row.student_id
      and enrollment_id=series_row.enrollment_id and id::text=lesson.source_evidence->>'makeup_credit'
      and status in ('booked','used');
   if not found then raise exception 'Review makeup link' using errcode='PT409'; end if;
   return new;
 end if;

 select * into prior from public.makeup_credits where tenant_id=lesson.tenant_id
   and source_occurrence_id=lesson.id for update;
 if found and prior.attendance_id is distinct from new.id then
   raise exception 'Review makeup link' using errcode='PT409';
 end if;
 if new.status='Present' and prior.id is null then return new; end if;
 if new.status='No-show' and starts>recorded then raise exception 'Lesson has not started' using errcode='PT409'; end if;
 policy:=public.school_makeup_policy(new.tenant_id);
 notice:=(policy->>'notice_hours')::integer;
 months:=(policy->>'expiry_months')::integer;
 decision:=case when new.status='Present' then 'no makeup'
   when new.status='Excused absence' and starts-recorded>=make_interval(hours=>notice) then policy->>'timely'
   else policy->>'late' end;
 if notice is null or notice not between 0 and 720 or months is null or months<0
    or decision is null or decision not in ('issue a makeup','no makeup') then
   raise exception 'Review makeup policy' using errcode='PT409';
 end if;
 if prior.id is not null then
   if decision='no makeup' then
     if prior.status in ('booked','used') or prior.booked_occurrence_id is not null then
       raise exception 'Review booked makeup' using errcode='PT409';
     end if;
     update public.makeup_credits set status='forfeited',attendance_withdrawn=true
       where id=prior.id and status='available';
   elsif prior.attendance_withdrawn then
     -- Undoing an attendance correction cannot reset the original expiry.
     update public.makeup_credits set attendance_withdrawn=false,
       status=case when expires_at<=recorded then 'expired' else 'available' end where id=prior.id;
   end if;
 elsif decision='issue a makeup' then
   insert into public.makeup_credits(tenant_id,student_id,enrollment_id,source_occurrence_id,source_series_id,
     attendance_id,reason,policy_source,notice_hours,status,earned_at,expires_at)
   values(new.tenant_id,series_row.student_id,series_row.enrollment_id,lesson.id,lesson.series_id,
     new.id,new.status,policy->>'source',notice,'available',recorded,
     case when months>0 then ((recorded at time zone series_row.timezone)+make_interval(months=>months))
       at time zone series_row.timezone end);
 end if;
 return new;
end $$;
revoke all on function public.record_private_attendance_credit() from public,anon,authenticated,service_role;
create trigger record_private_attendance_credit after insert or update on public.operational_lesson_attendance
 for each row execute function public.record_private_attendance_credit();

-- A series termination can bypass the single-lesson cancellation writer.
-- It must not strand a live attendance credit on a cancelled source.
create function public.retain_private_absence() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select from public.makeup_credits c where c.tenant_id=old.tenant_id
    and c.source_occurrence_id=old.id and c.attendance_id is not null
    and c.status in ('available','booked','used')) then
   raise exception 'Review attendance credit' using errcode='PT409';
 end if;
 return new;
end $$;
revoke all on function public.retain_private_absence() from public,anon,authenticated,service_role;
create trigger retain_private_absence before update of status on public.operational_calendar_occurrences
 for each row when (old.status='confirmed' and new.status='cancelled')
 execute function public.retain_private_absence();

-- Expired credits are immediately unavailable in the existing list and writer.
-- Reconcile persisted states for a single school without touching booked credits.
create function public.expire_private_makeups(p_tenant uuid) returns bigint
language sql set search_path='' as $$
 with expired as (
   update public.makeup_credits c set status='expired'
   where c.tenant_id=p_tenant and c.status='available' and c.booked_occurrence_id is null
     and c.expires_at<=statement_timestamp()
     and exists(select from public.enrollments e where e.tenant_id=c.tenant_id and e.id=c.enrollment_id
       and e.student_id=c.student_id and e.service_type='private')
   returning c.id
 ) select count(*) from expired
$$;
revoke all on function public.expire_private_makeups(uuid) from public,anon,authenticated,service_role;
commit;
