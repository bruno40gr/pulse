-- Scheduling › ODE-35. Aggregate read-only reconciliation. No lifecycle writes.
-- Compare the saved enrollment with the latest committed Opus evidence.
with active as (
 select s.tenant_id,s.id,e.custom_fields fields,p.custom_fields->>'external_id' person_external,
   public.operational_calendar_source_valid(s.tenant_id,s.id) calendar_link,
   s.source_evidence->>'kind' origin
 from public.operational_calendar_series s
 join public.tenants t on t.id=s.tenant_id
 join public.enrollments e on (e.tenant_id,e.student_id,e.id)=(s.tenant_id,s.student_id,s.enrollment_id)
 join public.students st on st.id=e.student_id and st.tenant_id=t.id
 join public.people p on p.id=st.person_id and p.tenant_id=t.id
 where t.name='Headliner Music Academy' and not t.is_demo and e.service_type='private'
   and e.status='active' and e.custom_fields->>'status'='active' and s.cancel_from is null
), evidence as (
 select a.*,x.v,x.copies from active a
 left join lateral (
   select r.source_values v,count(*) over(partition by b.created_at) copies
   from public.opus_import_rows r join public.opus_import_batches b on b.id=r.batch_id and b.tenant_id=r.tenant_id
   where r.tenant_id=a.tenant_id and r.source_subscription_id=a.fields->>'subscription_id'
     and b.report_type='subscriptions' and b.status='committed'
   order by b.created_at desc limit 1
 ) x on true
), checked as (
 select origin,calendar_link,
   case when v is null then 'no matching import'
     when copies<>1 or v->>'Status' is distinct from 'Active'
       or nullif(v->>'Client Id','') is null or v->>'Client Id' is distinct from person_external
       or v->>'Client Id' is distinct from fields->>'source_client_id' then 'review identity or status'
     when nullif(fields->>'source_start_date','') is null or
       regexp_replace(split_part(v->>'Start Date',' ',1),'(^|/)0([1-9])','\1\2','g') is distinct from to_char((fields->>'source_start_date')::date,'FMMM/FMDD/YYYY')
       then 'review start'
     when v->>'End Date'='No end' and nullif(fields->>'source_end_date','') is null then 'open-ended'
     when nullif(fields->>'source_end_date','') is not null
       and regexp_replace(split_part(v->>'End Date',' ',1),'(^|/)0([1-9])','\1\2','g')=to_char((fields->>'source_end_date')::date,'FMMM/FMDD/YYYY')
       then fields->>'source_end_date'
     else 'review end' end as dates,
   coalesce(v ?| array['Hold Start','Hold End','Pause Start','Pause End','Freeze Start','Freeze End'],false) as hold_fields_present
 from evidence
)
select origin,calendar_link,dates,hold_fields_present,count(*) as schedules
from checked group by 1,2,3,4 order by 1,2,3,4;
