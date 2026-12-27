-- Private rehearsal path. No grants, scheduling, issuance or collection.
begin;
create table public.contact_cycle_drafts (
  period_id uuid primary key references public.contact_tuition_totals,
  tenant_id uuid not null, account_id uuid not null, invoice_id uuid not null,
  reviewed jsonb not null, evidence text not null check(btrim(evidence)<>''),
  unique(tenant_id,account_id,invoice_id),
  foreign key(tenant_id,account_id,invoice_id) references public.contact_charges(tenant_id,account_id,id)
);
alter table public.contact_cycle_drafts enable row level security;
revoke all on public.contact_cycle_drafts from public,anon,authenticated,service_role;
create trigger preserve_cycle_draft before update or delete on public.contact_cycle_drafts
  for each row execute function public.protect_contact_billing_history();

-- Match School Onboarding's all/any conditions and best/combined order.
-- Missing facts cannot silently turn eligibility into a full-price charge.
create function public.contact_cycle_discounts(
  p_catalogue jsonb,p_facts jsonb,p_day date,p_gross integer
) returns jsonb language plpgsql immutable set search_path='' as $$
declare
  policy jsonb:=p_catalogue->'discountPolicy';
  rules jsonb:=p_catalogue->'discounts';
  r jsonb; c jsonb; actual text; target text; comparison text; matched boolean;
  yes boolean; no boolean; unknown_fact boolean;
  balance integer:=p_gross; saving integer; best integer:=0; item jsonb;
  applied jsonb:='[]'; starts date; ends date;
begin
  if jsonb_typeof(rules) is distinct from 'array' or p_day is null or p_gross is null or p_gross<0
    or coalesce(policy->>'combination','') not in ('best','combine')
    or coalesce(policy->>'order','') not in ('percentage-first','fixed-first')
    or jsonb_array_length(rules)<>(select count(distinct value->>'id') from jsonb_array_elements(rules))
    then raise exception 'Review school discount settings'; end if;
  for r in select value from jsonb_array_elements(rules) with ordinality
    order by case when policy->>'combination'='best' then 0
      when (value->>'unit'='%')=(policy->>'order'='percentage-first') then 0 else 1 end,ordinality
  loop
    starts:=nullif(r->>'startsOn','')::date; ends:=nullif(r->>'endsOn','')::date;
    if starts>ends or coalesce(btrim(r->>'name'),'')='' or coalesce(btrim(r->>'id'),'')=''
      or coalesce(r->>'match','') not in ('all','any') or coalesce(r->>'unit','') not in ('%','$')
      or coalesce(r->>'amount','') !~ '^[0-9]{1,7}(\.[0-9]{1,2})?$' or (r->>'amount')::numeric<=0
      or (r->>'unit'='%' and (r->>'amount')::numeric>100)
      or coalesce(jsonb_array_length(r->'conditions'),0)=0 then raise exception 'Invalid school discount'; end if;
    if p_day<starts or p_day>ends then continue; end if;
    if r ? 'tuitionScope' then
      if coalesce(r->>'tuitionScope','') not in ('additional','teacher') or
        (r->>'tuitionScope'='additional' and (jsonb_array_length(r->'conditions')<>1 or
          not (r->'conditions' @> '[{"field":"status","comparison":"eq","value":"active"}]'::jsonb)))
        then raise exception 'Invalid tuition scope'; end if;
      if jsonb_typeof(p_facts->'scope'->(r->>'tuitionScope')) is distinct from 'boolean'
        then raise exception 'Check discount eligibility'; end if;
      if not (p_facts->'scope'->>(r->>'tuitionScope'))::boolean then continue; end if;
    end if;
    yes:=false; no:=false; unknown_fact:=false;
    for c in select value from jsonb_array_elements(r->'conditions') loop
      actual:=p_facts->>(c->>'field'); target:=c->>'value'; comparison:=c->>'comparison';
      if c->>'field'='familyStudents' and (comparison,target) is distinct from ('gte'::text,'2'::text)
        then raise exception 'Invalid sibling rule'; end if;
      if actual is null then unknown_fact:=true; continue; end if;
      if c->>'field'='status' then
        if coalesce(target,'') not in ('active','pending') or coalesce(comparison,'') not in ('eq','neq')
          then raise exception 'Invalid status rule'; end if;
        matched:=(actual=target)=(comparison='eq');
      else
        if coalesce(target,'') !~ '^[0-9]+$' then raise exception 'Invalid discount threshold'; end if;
        matched:=case comparison
          when 'gte' then actual::numeric>=target::numeric when 'gt' then actual::numeric>target::numeric
          when 'lte' then actual::numeric<=target::numeric when 'lt' then actual::numeric<target::numeric
          when 'eq' then actual::numeric=target::numeric when 'neq' then actual::numeric<>target::numeric end;
      end if;
      if matched is null then raise exception 'Invalid discount comparison'; end if;
      yes:=yes or matched; no:=no or not matched;
    end loop;
    if r->>'match'='all' and no then continue; end if;
    if unknown_fact and not (r->>'match'='any' and yes) then raise exception 'Check discount eligibility'; end if;
    if not yes then continue; end if;
    saving:=least(balance,round((r->>'amount')::numeric *
      case when r->>'unit'='%' then balance::numeric/100 else 100 end)::integer);
    if saving=0 then continue; end if;
    item:=jsonb_build_object('id',r->>'id','name',r->>'name','savedCents',saving);
    if policy->>'combination'='best' then
      if saving>best then best:=saving; applied:=jsonb_build_array(item); end if;
    else
      balance:=balance-saving; applied:=applied||jsonb_build_array(item);
    end if;
  end loop;
  balance:=balance-best;
  return jsonb_build_object('policy',policy,'applied',applied,'discountCents',p_gross-balance,'netCents',balance);
end $$;
revoke all on function public.contact_cycle_discounts(jsonb,jsonb,date,integer) from public,anon,authenticated,service_role;

-- The current catalogue cannot reprice an agreement. Use school-local dates.
create function public.contact_period_gross(
  p_tenant uuid,p_account uuid,p_student uuid,p_actor uuid,p_period uuid
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  t public.contact_billing_terms;
  p public.contact_billing_periods;
  agreement jsonb;
  cycle_start date;
  zone text;
  lesson_rows jsonb := '[]';
  makeup_ids uuid[] := '{}';
  makeup_rows jsonb := '[]';
  credit record;
  full_count integer;
  remaining integer;
  rule text;
  cents bigint;
  series_id_checked uuid;
  seat jsonb;
  minutes integer;

begin
  perform public.operational_onboarding_owner(p_tenant,p_actor,'supabase');
  select * into strict p from public.contact_billing_periods where id=p_period;
  select b.* into strict t from public.contact_billing_terms b
    join public.enrollments e on e.tenant_id=b.tenant_id and e.student_id=b.student_id and e.id=b.enrollment_id
    where b.tenant_id=p_tenant and b.account_id=p_account and b.student_id=p_student
      and b.enrollment_id=p.enrollment_id and e.status='active' and e.service_type in ('private','group','semi-private')
      and coalesce(lower(e.custom_fields->>'status'),'active')='active'
    for share of b,e;
  if not public.contact_subscription_covers_period(
      (select en.custom_fields->>'ended_at' from public.enrollments en
       where en.tenant_id=p_tenant and en.student_id=p_student and en.id=t.enrollment_id),
      t.ends_before,p.service_start,p.service_end) then raise exception 'Review final cycle'; end if;
  select approval into strict agreement from public.contact_billing_links
    where enrollment_id=t.enrollment_id and approval is not null;
  if not exists(select from public.enrollments e join public.students s on s.tenant_id=e.tenant_id and s.id=e.student_id
    where e.tenant_id=p_tenant and e.id=t.enrollment_id and s.id=p_student and s.account_id=p_account
      and e.service_type=coalesce(agreement->>'format','private')
      and (e.service_type='private' or (t.basis='Per scheduled lesson'
        and e.custom_fields->>'service_id'=agreement->>'service' and e.custom_fields->>'plan_id'=t.plan_id
        and (e.custom_fields->>'duration')::integer=(agreement->>'minutes')::integer
        and 'level'||regexp_replace(lower(e.custom_fields->>'level'),'^level *','')=agreement->>'level'))
    for share of s) then raise exception 'Review current subscription assignment'; end if;
  cycle_start := case when t.cadence='Monthly'
    then (t.cycle_anchor+make_interval(months=>p.cycle_number))::date
    else t.cycle_anchor+p.cycle_number*(case when t.cadence='Weekly' then 7 else 14 end) end;
  rule := case when p.service_start>cycle_start then t.first_period else 'Full amount' end;
  if t.basis='Per scheduled lesson' or rule='Prorate by scheduled lessons' then
    minutes := (agreement->>'minutes')::integer;
    select state#>>'{setup,school,0,values,timezone}' into strict zone
      from public.academy_workspaces where tenant_id=p_tenant for share;
    -- Require a single series covering the entire calculation window.
    if agreement->>'format' in ('group','semi-private') then
      -- A shared series anchor is not evidence of a current seat.
      select r.id,jsonb_build_object('series',r.id,'joined',m.joined_on,'left',m.left_on)
        into strict series_id_checked,seat
        from public.operational_calendar_series_students m join public.operational_calendar_series r
          on r.tenant_id=m.tenant_id and r.id=m.series_id
        where m.tenant_id=p_tenant and m.student_id=p_student and m.enrollment_id=t.enrollment_id
          and m.joined_on<p.service_end and (m.left_on is null or m.left_on>cycle_start)
          and r.starts_on<p.service_end and r.through_date>=cycle_start
          and (r.cancel_from is null or r.cancel_from>cycle_start) for update of r,m;
      if (seat->>'joined')::date>cycle_start or (seat->>'left')::date<p.service_end
        then raise exception 'Review partial class membership'; end if;
    else
      select r.id into strict series_id_checked from public.operational_calendar_series r
        where r.tenant_id=p_tenant and r.enrollment_id=t.enrollment_id and r.student_id=p_student
          and not exists(select from public.operational_calendar_series_students m
            where m.tenant_id=r.tenant_id and m.series_id=r.id)
          and r.starts_on<p.service_end and r.through_date>=cycle_start
          and (r.cancel_from is null or r.cancel_from>cycle_start) for update;
    end if;
    if nullif(zone,'') is null or not exists(select from public.operational_calendar_series r
        where r.id=series_id_checked and r.timezone=zone and r.starts_on<=cycle_start
          and r.through_date>=p.service_end-1 and (r.cancel_from is null or r.cancel_from>=p.service_end))
      then raise exception 'Calendar does not cover the cycle'; end if;
    perform 1 from public.operational_calendar_occurrences o where o.tenant_id=p_tenant
      and o.series_id=series_id_checked order by o.id for share;
    -- Only the replacement seat is extra. Never subtract the original missed date.
    for credit in
      select c.id,c.status,c.enrollment_id,c.source_occurrence_id,o.id as booked,o.wall_start
      from public.makeup_credits c join public.operational_calendar_occurrences o
        on o.tenant_id=c.tenant_id and o.id=c.booked_occurrence_id
      where c.tenant_id=p_tenant and c.student_id=p_student and o.series_id=series_id_checked
        and o.status='confirmed' and ((o.original_date>=cycle_start and o.original_date<p.service_end)
          or (o.wall_start>=cycle_start and o.wall_start<p.service_end))
      order by o.id,c.id for share of c
    loop
      if credit.status not in ('booked','used') or credit.enrollment_id is distinct from t.enrollment_id
        or credit.source_occurrence_id=credit.booked or credit.booked=any(makeup_ids)
        then raise exception 'Review makeup booking link' using errcode='PT409'; end if;
      makeup_ids:=array_append(makeup_ids,credit.booked);
      makeup_rows:=makeup_rows||jsonb_build_array(jsonb_build_object('id',credit.booked,
        'credit',credit.id,'status',credit.status,'start',credit.wall_start));
    end loop;
    -- Inspect both windows: a moved lesson may now be outside the period being priced.
    if exists(select from public.operational_calendar_occurrences o
      where o.tenant_id=p_tenant and o.series_id=series_id_checked and o.status='confirmed'
        and not (o.id=any(makeup_ids))
        and ((o.original_date>=cycle_start and o.original_date<p.service_end)
          or (o.wall_start>=cycle_start and o.wall_start<p.service_end))
        and (o.original_date is null or o.wall_start is null
          or (o.original_date>=cycle_start)<>(o.wall_start>=cycle_start)
          or (o.original_date>=p.service_start)<>(o.wall_start>=p.service_start)
          or (o.original_date>=p.service_end)<>(o.wall_start>=p.service_end)))
      then raise exception 'Review lesson moved across billing boundary' using errcode='PT409'; end if;
    select jsonb_agg(jsonb_build_object('id',o.id,'originalDate',o.original_date,'start',o.wall_start,'minutes',o.duration_minutes)
        order by o.wall_start,o.id),count(*),count(*) filter(where o.wall_start>=p.service_start)
      into lesson_rows,full_count,remaining
      from public.operational_calendar_occurrences o where o.tenant_id=p_tenant
        and o.series_id=series_id_checked and o.status='confirmed'
        and not (o.id=any(makeup_ids))
        and o.wall_start>=cycle_start and o.wall_start<p.service_end
      having bool_and(o.duration_minutes=minutes) and count(distinct o.wall_start::date)=count(*);
    if lesson_rows is null then raise exception 'Review lesson dates and durations'; end if;
    if t.basis='Per scheduled lesson' then
      cents := t.rate_cents::bigint * case when rule='Full amount' then full_count else remaining end;
    else
      cents := round(t.rate_cents::numeric*remaining/full_count);
    end if;
  elsif rule='Prorate by calendar days' then
    cents := round(t.rate_cents::numeric*(p.service_end-p.service_start)/(p.service_end-cycle_start));
  else
    cents := t.rate_cents;
  end if;
  if cents is null or cents not between 1 and 999999999 then raise exception 'Review tuition amount'; end if;
  return jsonb_build_object('period',p.id,'enrollment',t.enrollment_id,'student',p_student,'plan',t.plan_id,
    'cycleStart',cycle_start,'start',p.service_start,'endExclusive',p.service_end,'issueDate',p.issue_date,
    'format',coalesce(agreement->>'format','private'),'service',agreement->>'service','seat',seat,
    'rateCents',t.rate_cents,'basis',t.basis,'rule',rule,'lessons',lesson_rows,
    'excludedMakeups',makeup_rows,'remainingLessons',remaining,'grossCents',cents);
end $$;
revoke all on function public.contact_period_gross(uuid,uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function public.calculate_contact_cycle_draft(
  p_tenant uuid,p_account uuid,p_student uuid,p_actor uuid,p_period uuid
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  t public.contact_billing_terms; p public.contact_billing_periods; agreement jsonb;
  catalogue jsonb; setup_revision bigint; facts jsonb; discount jsonb; gross jsonb; cents integer;
  eligible uuid[]; peer record; peer_gross integer; highest integer:=0; winner uuid; teacher boolean; ranking jsonb:='[]';
begin
  gross:=public.contact_period_gross(p_tenant,p_account,p_student,p_actor,p_period);
  cents:=(gross->>'grossCents')::integer;
  select * into strict p from public.contact_billing_periods where id=p_period;
  select * into strict t from public.contact_billing_terms where enrollment_id=p.enrollment_id;
  select approval into strict agreement from public.contact_billing_links where enrollment_id=t.enrollment_id;
  select (state#>>'{setup,school,0,values,catalogueSettings}')::jsonb, revision into strict catalogue,setup_revision
    from public.academy_workspaces where tenant_id=p_tenant for share;
  -- Lock the account roster once so counts and ranking use the same subscriptions.
  with roster as materialized (
    select e.id, s.id student, e.custom_fields->>'ended_at' last_day, bt.ends_before
    from public.students s join public.enrollments e on e.tenant_id=s.tenant_id and e.student_id=s.id
    left join public.contact_billing_terms bt on bt.tenant_id=p_tenant and bt.enrollment_id=e.id
    where s.tenant_id=p_tenant and s.account_id=p_account and e.status='active'
      and coalesce(lower(e.custom_fields->>'status'),'active')='active' order by e.id for share of s,e
  )
  select jsonb_build_object('familyStudents',count(distinct student),
    'activeEnrollments',count(*) filter(where student=p_student),
    'level',substr(agreement->>'level',6),'lessonMinutes',agreement->>'minutes','status','active'),
    array_agg(id) into facts,eligible
    from roster where public.contact_subscription_covers_period(last_day,ends_before,p.service_start,p.service_end);
  if exists(select from jsonb_array_elements(catalogue->'discounts') r where r ? 'tuitionScope'
      and (nullif(r->>'startsOn','')::date is null or (r->>'startsOn')::date<=p.service_start)
      and (nullif(r->>'endsOn','')::date is null or (r->>'endsOn')::date>=p.service_start)
      and r->>'tuitionScope'='additional') then
    -- Every active enrollment needs a comparable approved period, including already drafted peers.
    for peer in select e.id, s.id student, bp.id period from public.students s
      join public.enrollments e on e.tenant_id=s.tenant_id and e.student_id=s.id
      left join public.contact_billing_periods bp on bp.enrollment_id=e.id
        and bp.service_start=p.service_start and bp.service_end=p.service_end
      where s.tenant_id=p_tenant and s.account_id=p_account and e.status='active'
        and e.id=any(eligible) order by e.id
    loop
      if peer.period is null then raise exception 'Review family billing periods'; end if;
      peer_gross:=case when peer.id=t.enrollment_id then cents else
        (public.contact_period_gross(p_tenant,p_account,peer.student,p_actor,peer.period)->>'grossCents')::integer end;
      ranking:=ranking||jsonb_build_array(jsonb_build_array(peer.id,peer_gross));
      if peer_gross>highest then highest:=peer_gross; winner:=peer.id; end if;
    end loop;
    if winner is null then raise exception 'Review family billing periods'; end if;
  end if;
  if exists(select from jsonb_array_elements(catalogue->'discounts') r where r->>'tuitionScope'='teacher') then
    select case when i.matches=0 then false when i.matches=1 then
      case lower(person.custom_fields->>'staff_status') when 'active' then true when 'inactive' then false
        when 'archived' then false when 'sunset' then false when 'ended' then false end end into teacher
      from public.students s join public.people person on person.tenant_id=s.tenant_id and person.id=s.person_id
      cross join lateral (select count(*) matches from public.instructors i
        where i.tenant_id=person.tenant_id and i.person_id=person.id) i
      where s.tenant_id=p_tenant and s.account_id=p_account and s.id=p_student for share of s,person;
  end if;
  facts:=facts||jsonb_build_object('scope',jsonb_build_object('teacher',teacher,'additional',winner<>t.enrollment_id));
  discount:=public.contact_cycle_discounts(catalogue,facts,p.service_start,cents::integer);
  if (discount->>'discountCents')::integer>0 and t.rate_cents<>(agreement->>'catalogueCents')::integer
    then raise exception 'Review individual pricing before applying a school discount'; end if;
  return gross || discount || jsonb_build_object('discountRevision',setup_revision,
    'scope',facts->'scope','familyGross',ranking,'discountRules',catalogue->'discounts');
end $$;

revoke all on function public.calculate_contact_cycle_draft(uuid,uuid,uuid,uuid,uuid)
  from public,anon,authenticated,service_role;

create function public.preview_contact_cycle_draft(
  p_tenant uuid,p_account uuid,p_student uuid,p_actor uuid,p_period uuid
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare preview jsonb;
begin
  preview:=public.calculate_contact_cycle_draft(p_tenant,p_account,p_student,p_actor,p_period);
  if exists(select from public.contact_tuition_lines where period_id=p_period)
     or exists(select from public.contact_tuition_coverage where period_id=p_period)
     or exists(select from public.contact_tuition_totals where period_id=p_period)
    then raise exception 'Period already reviewed or invoiced' using errcode='PT409'; end if;
  return preview;
end $$;

-- Only saved cycle drafts carry this review. Existing manual invoices and historical
-- tuition continue through their original coverage checks.
create function public.recheck_contact_cycle_issue() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  draft public.contact_cycle_drafts;
  current_terms jsonb;
  zone text;
  planned date;
begin
  select * into draft from public.contact_cycle_drafts
    where tenant_id=old.tenant_id and account_id=old.account_id and invoice_id=old.id;
  if not found then return new; end if;
  if (new.tenant_id,new.account_id,new.id,new.student_id,new.due,new.cents,new.credit)
    is distinct from (old.tenant_id,old.account_id,old.id,old.student_id,old.due,old.cents,old.credit)
    or new.issued_by is null or not isfinite(new.issued_at) then
    raise exception 'Review invoice before issuing' using errcode='PT409';
  end if;
  current_terms:=public.calculate_contact_cycle_draft(new.tenant_id,new.account_id,new.student_id,new.issued_by,draft.period_id);
  -- Unrelated edits also increment the workspace revision. Compare the actual rules and results.
  if (current_terms-'discountRevision') is distinct from (draft.reviewed-'discountRevision')
    or new.cents is distinct from (current_terms->>'netCents')::integer then
    raise exception 'Review changed tuition' using errcode='PT409';
  end if;
  select state#>>'{setup,school,0,values,timezone}' into strict zone
    from public.academy_workspaces where tenant_id=new.tenant_id;
  planned:=(current_terms->>'issueDate')::date;
  if planned is null or not exists(select from pg_timezone_names where name=zone)
     or (new.issued_at at time zone zone)::date<planned then
    raise exception 'Check the scheduled issue date' using errcode='PT409';
  end if;
  return new;
end $$;
revoke all on function public.recheck_contact_cycle_issue() from public,anon,authenticated,service_role;
create trigger recheck_contact_cycle_issue before update of issued_at on public.contact_charges
  for each row when (old.issued_at is null and new.issued_at is not null)
  execute function public.recheck_contact_cycle_issue();

create function public.save_contact_cycle_draft(
  p_tenant uuid,p_account uuid,p_student uuid,p_actor uuid,p_period uuid,
  p_invoice uuid,p_due date,p_reviewed jsonb,p_evidence text
) returns uuid language plpgsql security invoker set search_path='' as $$
declare
  preview jsonb;
  existing public.contact_cycle_drafts;
begin
  perform public.operational_onboarding_owner(p_tenant,p_actor,'supabase');
  if p_invoice is null or not coalesce(isfinite(p_due),false) or coalesce(btrim(p_evidence),'')=''
    then raise exception 'Review due date and reconciliation evidence'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || p_account::text,0));
  select * into existing from public.contact_cycle_drafts where period_id=p_period
    and tenant_id=p_tenant and account_id=p_account;
  if found then
    if existing.reviewed is distinct from p_reviewed or existing.evidence<>p_evidence
      or existing.invoice_id<>p_invoice or not exists(select from public.contact_charges c
        where c.tenant_id=p_tenant and c.account_id=p_account and c.id=p_invoice
          and c.student_id=p_student and c.created_by=p_actor and c.due=p_due and c.issued_at is null)
      then raise exception 'Conflicting draft retry' using errcode='PT409'; end if;
    return existing.invoice_id;
  end if;
  preview := public.preview_contact_cycle_draft(p_tenant,p_account,p_student,p_actor,p_period);
  if preview is distinct from p_reviewed then raise exception 'Review changed tuition' using errcode='PT409'; end if;
  if (preview->>'netCents')::integer=0 then raise exception 'No payable tuition remains'; end if;
  insert into public.contact_tuition_totals(period_id,cents,evidence,verified_by)
    values(p_period,(preview->>'netCents')::integer,p_evidence,p_actor);
  perform public.create_contact_tuition(p_tenant,p_account,p_actor,p_student,p_invoice,array[p_period],p_due,true);
  insert into public.contact_cycle_drafts(period_id,tenant_id,account_id,invoice_id,reviewed,evidence)
    values(p_period,p_tenant,p_account,p_invoice,preview,p_evidence);
  return p_invoice;
end $$;
revoke all on function public.preview_contact_cycle_draft(uuid,uuid,uuid,uuid,uuid),
  public.save_contact_cycle_draft(uuid,uuid,uuid,uuid,uuid,uuid,date,jsonb,text)
  from public,anon,authenticated,service_role;
commit;
