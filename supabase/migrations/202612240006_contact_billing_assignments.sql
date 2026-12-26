-- Private, operator-only. Establish a billing identity without synthesising
-- an enrolment operation, changing a calendar series, or issuing a charge.
begin;
create unique index contact_billing_enrollment_scope on public.enrollments(tenant_id,student_id,id);
create table public.contact_billing_links (
  tenant_id uuid not null, account_id uuid not null, student_id uuid not null,
  enrollment_id uuid primary key, native_id uuid,
  approval jsonb, approved_by uuid, recorded_at timestamptz not null default now(),
  unique(tenant_id,account_id,student_id,enrollment_id),
  foreign key(tenant_id,account_id,student_id) references public.students(tenant_id,account_id,id),
  foreign key(tenant_id,student_id,enrollment_id) references public.enrollments(tenant_id,student_id,id),
  foreign key(tenant_id,account_id,student_id,native_id)
    references public.native_enrollment_identities(tenant_id,account_id,student_id,enrollment_id),
  check(native_id is null or native_id=enrollment_id),
  check((native_id is not null and approval is null and approved_by is null)
     or (approved_by is not null and approval is not null and jsonb_typeof(approval)='object'
         and coalesce(btrim(approval->>'evidence'),'')<>''))
);
alter table public.contact_billing_links enable row level security;
revoke all on public.contact_billing_links from public,anon,authenticated,service_role;
create trigger preserve_billing_link before update or delete on public.contact_billing_links
  for each row execute function public.protect_contact_billing_history();

-- Preserve the exact native FK for existing terms and the native insert path.
lock table public.contact_billing_terms in access exclusive mode;
insert into public.contact_billing_links(tenant_id,account_id,student_id,enrollment_id,native_id)
  select tenant_id,account_id,student_id,enrollment_id,enrollment_id from public.contact_billing_terms;
alter table public.contact_billing_terms add constraint contact_terms_link
  foreign key(tenant_id,account_id,student_id,enrollment_id)
  references public.contact_billing_links(tenant_id,account_id,student_id,enrollment_id);
do $$
declare old_fk name;
begin
  select conname into strict old_fk from pg_constraint
    where conrelid='public.contact_billing_terms'::regclass and contype='f'
      and confrelid='public.native_enrollment_identities'::regclass;
  execute format('alter table public.contact_billing_terms drop constraint %I',old_fk);
end $$;
create function public.link_native_billing_terms() returns trigger
language plpgsql set search_path='' as $$
begin
  if not exists(select from public.contact_billing_links where enrollment_id=new.enrollment_id) then
    insert into public.contact_billing_links(tenant_id,account_id,student_id,enrollment_id,native_id)
      values(new.tenant_id,new.account_id,new.student_id,new.enrollment_id,new.enrollment_id);
  end if;
  return new;
end $$;
revoke all on function public.link_native_billing_terms() from public,anon,authenticated,service_role;
create trigger ensure_billing_link before insert on public.contact_billing_terms
  for each row execute function public.link_native_billing_terms();

-- End dates on enrollments are inclusive. Periods and terms use an exclusive end.
create function public.contact_subscription_covers_period(
  last_day text, ends_before date, first_day date, next_day date
) returns boolean language plpgsql immutable security invoker set search_path='' as $$
declare cutoff date := ends_before;
begin
  if last_day is not null then
    if last_day !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Review subscription end date'; end if;
    cutoff := least(cutoff,last_day::date+1);
  end if;
  if cutoff<=first_day then return false; end if;
  if cutoff<next_day then raise exception 'Review final cycle'; end if;
  return true;
exception when datetime_field_overflow or invalid_datetime_format then
  raise exception 'Review subscription end date';
end $$;
revoke all on function public.contact_subscription_covers_period(text,date,date,date)
  from public,anon,authenticated,service_role;

-- The caller supplies an explicitly reviewed agreement and independent evidence
-- for each issue date. Repeat the identical agreement to extend its periods.
create function public.record_contact_billing_cycle(
  p_tenant uuid,p_account uuid,p_student uuid,p_enrollment uuid,p_actor uuid,
  p_agreement jsonb,p_cycle integer,p_issue date,p_issue_evidence text
) returns uuid language plpgsql security invoker set search_path='' as $$
declare
  e public.enrollments;
  saved public.contact_billing_links;
  terms public.contact_billing_terms;
  period public.contact_billing_periods;
  setup jsonb; service jsonb; plan jsonb; source jsonb; price text; rates jsonb; lesson_format text; offered jsonb; formats jsonb; lengths text[];
  native uuid; anchor_day date; starts date; first_day date; next_day date;
  minutes integer; level_id text; agreed integer; catalogue integer; days integer;
begin
  perform public.operational_onboarding_owner(p_tenant,p_actor,'supabase');
  if p_cycle is null or p_cycle not between 0 and 11999 or p_issue is null or not isfinite(p_issue)
    or coalesce(btrim(p_issue_evidence),'')='' then raise exception 'Check issue evidence'; end if;
  select en.* into strict e from public.enrollments en join public.students s
    on s.tenant_id=en.tenant_id and s.id=en.student_id
    where en.id=p_enrollment and en.tenant_id=p_tenant and en.student_id=p_student and s.account_id=p_account
      and en.service_type in ('private','group','semi-private') and en.status='active'
      and (en.plan_name ilike '%monthly%' or en.plan_name='Ongoing subscription' or en.custom_fields->>'plan_id' is not null)
      and coalesce(lower(en.custom_fields->>'status'),'active')='active'
    for update of en,s;
  if coalesce(p_agreement->>'format','private') is distinct from e.service_type or
    (e.service_type<>'private' and (
      nullif(btrim(e.custom_fields->>'service_id'),'') is null or
      nullif(btrim(e.custom_fields->>'plan_id'),'') is null or
      e.custom_fields->>'service_id' is distinct from p_agreement->>'service' or
      e.custom_fields->>'plan_id' is distinct from p_agreement->>'plan'))
    then raise exception 'Review enrollment format and class assignment'; end if;
  select * into saved from public.contact_billing_links where enrollment_id=p_enrollment;
  if found then
    if saved.approval is null or saved.approval is distinct from p_agreement
      then raise exception 'Existing agreement differs'; end if;
  else
    if jsonb_typeof(p_agreement) is distinct from 'object' or
      (select array_agg(k order by k) from jsonb_object_keys(p_agreement) k
        where k<>'format' or e.service_type='private') is distinct from
        array['anchor','catalogueCents','evidence','level','minutes','overrideEvidence','plan',
          'rateCents','revision','service','startsOn']
      or coalesce(btrim(p_agreement->>'evidence'),'')='' or jsonb_typeof(p_agreement->'evidence')<>'string'
      or coalesce(p_agreement->>'startsOn','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
      or coalesce(p_agreement->>'anchor','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
      then raise exception 'Check agreement evidence and dates'; end if;
    anchor_day := (p_agreement->>'anchor')::date;
    starts := (p_agreement->>'startsOn')::date;
    minutes := (p_agreement->>'minutes')::integer;
    level_id := p_agreement->>'level';
    agreed := (p_agreement->>'rateCents')::integer;
    select w.state->'setup' into strict setup from public.academy_workspaces w
      where w.tenant_id=p_tenant and w.revision=(p_agreement->>'revision')::bigint for share;
    select item->'values' into strict service from jsonb_array_elements(setup->'services') item
      where item->>'id'=p_agreement->>'service';
    select item->'values' into strict plan from jsonb_array_elements(setup->'plans') item
      where item->>'id'=p_agreement->>'plan';
    if not coalesce((
      (case when e.custom_fields->>'service_id' is null then lower(btrim(e.instrument))=lower(btrim(service->>'name'))
        else e.custom_fields->>'service_id'=p_agreement->>'service' end)
      and (e.custom_fields->>'plan_id' is null or e.custom_fields->>'plan_id'=p_agreement->>'plan')
      and (e.custom_fields->>'duration')::integer=minutes and minutes between 5 and 480
      and minutes::text=any(regexp_split_to_array(service->>'durations','\s*,\s*'))
      and level_id='level'||regexp_replace(lower(e.custom_fields->>'level'),'^level *','')
      and (service->>'levelIds')::jsonb ? level_id
      and (setup#>>'{school,0,values,catalogueSettings}')::jsonb->'enabledLevels' ? level_id
      and (service->>'formats')::jsonb ? (case when e.service_type='semi-private' then 'semi' else e.service_type end)
      and (e.service_type='private' or (
        jsonb_typeof((service->>'formats')::jsonb)='array'
        and jsonb_typeof((service->>'planIds')::jsonb)='array'
        and (service->>'planIds')::jsonb ? (p_agreement->>'plan')
        and service->>'ownPrice' is not null and plan->>'basis'='Per scheduled lesson'))
      and (service->>'scheduling')::jsonb ? 'Recurring appointments'
      and coalesce(service->>'bookingKind','lesson')='lesson'
      and ((service->>'planIds')::jsonb='[]'::jsonb or (service->>'planIds')::jsonb ? (p_agreement->>'plan'))
      and plan->>'kind'='Subscription'
      and coalesce(service->>'ownPrice','Uses the school''s pricing') in ('Uses the school''s pricing','Has its own price')
    ),false) then raise exception 'Review service and plan eligibility'; end if;
    source := case when service->>'ownPrice'='Has its own price' then service else plan end;
    -- Same price source and format keys as lib/contact-lesson-price.ts.
    lesson_format := case when e.service_type='semi-private' then 'semi' else e.service_type end;
    -- Availability belongs to the service, even when a shared plan sets the price.
    if service ? 'offeredPairs' then
      formats := (service->>'formats')::jsonb;
      lengths := regexp_split_to_array(service->>'durations','\s*,\s*');
      offered := (service->>'offeredPairs')::jsonb;
      if jsonb_typeof(service->'offeredPairs') is distinct from 'string'
        or jsonb_typeof(offered) is distinct from 'array' or jsonb_typeof(formats) is distinct from 'array'
        then raise exception 'Review offered lesson lengths'; end if;
      if not offered @> jsonb_build_array(jsonb_build_object('format',lesson_format,'minutes',minutes))
        or exists(select from jsonb_array_elements(offered) pair
          where jsonb_typeof(pair->'minutes') is distinct from 'number'
            or jsonb_typeof(pair->'format') is distinct from 'string'
            or not (formats ? (pair->>'format')) or not (pair->>'minutes'=any(lengths)))
        or exists(select from jsonb_array_elements(offered) pair
          group by pair->>'format',pair->'minutes' having count(*)>1)
        or exists(select from jsonb_array_elements_text(formats) f
          where f not in ('private','semi','group') or not exists(
            select from jsonb_array_elements(offered) pair where pair->>'format'=f))
        or exists(select from unnest(lengths) d where not exists(
            select from jsonb_array_elements(offered) pair where pair->>'minutes'=d))
        then raise exception 'Review offered lesson lengths'; end if;
    end if;
    if coalesce(service->>'ownPrice','')<>'Has its own price' and
        (coalesce(service->>'durationPrices','')<>'' or service ? 'formatDurationPrices')
      then raise exception 'Review service price'; end if;
    if plan->>'basis'='Fixed amount' and (service ? 'formatDurationPrices' or plan ? 'formatDurationPrices')
      then raise exception 'Review pricing basis'; end if;
    if source ? 'formatDurationPrices' then
      if plan->>'basis' is distinct from 'Per scheduled lesson'
        or jsonb_typeof(source->'formatDurationPrices') is distinct from 'string'
        then raise exception 'Review format prices'; end if;
      rates := (source->>'formatDurationPrices')::jsonb;
      if jsonb_typeof(rates)<>'array' or rates='[]'::jsonb or exists (
        select from jsonb_array_elements(rates) r where
          coalesce(r->>'format','') not in ('private','semi','group')
          or jsonb_typeof(r->'minutes') is distinct from 'number'
          or (r->>'minutes')::numeric not between 5 and 480
          or (r->>'minutes')::numeric<>trunc((r->>'minutes')::numeric)
          or jsonb_typeof(r->'price') is distinct from 'string'
          or r->>'price' !~ '^[0-9]{1,7}([.][0-9]{1,2})?$'
      ) or exists (select from jsonb_array_elements(rates) r
        group by r->>'format',r->'minutes' having count(*)>1)
        then raise exception 'Review format prices'; end if;
      select r->>'price' into price from jsonb_array_elements(rates) r
        where r->>'format'=lesson_format and r->'minutes'=to_jsonb(minutes);
      if price is null and (lesson_format<>'private' or exists (
        select from jsonb_array_elements(rates) r where r->>'format'='private'))
        then raise exception 'Missing format price'; end if;
    end if;
    if price is null then
      if coalesce(service->>'ownPrice','')<>'Has its own price' and plan->>'basis'='Per scheduled lesson'
        and jsonb_array_length((service->>'formats')::jsonb)>1 and (
          select count(*) from jsonb_array_elements(setup->'plans') p
          where p#>>'{values,kind}'='Subscription' and p#>>'{values,basis}'=plan->>'basis'
            and p#>>'{values,cadence}'=plan->>'cadence'
            and ((service->>'planIds')::jsonb='[]'::jsonb or (service->>'planIds')::jsonb ? (p->>'id'))
        )>1 then raise exception 'Review competing lesson plans'; end if;
      if coalesce(source->>'durationPrices','')<>'' then
        if plan->>'basis'<>'Per scheduled lesson' then raise exception 'Review pricing basis'; end if;
        select item->>'price' into strict price from jsonb_array_elements((source->>'durationPrices')::jsonb) item
          where (item->>'minutes')::integer=minutes;
      elsif service->>'ownPrice'='Has its own price' then raise exception 'Missing service price';
      else price := plan->>'price'; end if;
    end if;
    if coalesce(price,'') !~ '^[0-9]{1,7}([.][0-9]{1,2})?$' then raise exception 'Invalid catalogue price'; end if;
    catalogue := (price::numeric*100)::integer;
    if catalogue is distinct from (p_agreement->>'catalogueCents')::integer or agreed is null
      or (agreed<>catalogue and (jsonb_typeof(p_agreement->'overrideEvidence')<>'string'
        or coalesce(btrim(p_agreement->>'overrideEvidence'),'')=''))
      then raise exception 'Verify catalogue rate and individual agreement'; end if;
    select enrollment_id into native from public.native_enrollment_identities where enrollment_id=p_enrollment;
    if native is null and e.custom_fields->>'origin'='native_enrollment_v1' then raise exception 'Missing native identity'; end if;
    insert into public.contact_billing_links(tenant_id,account_id,student_id,enrollment_id,native_id,approval,approved_by)
      values(p_tenant,p_account,p_student,p_enrollment,native,p_agreement,p_actor);
    insert into public.contact_billing_terms(tenant_id,account_id,student_id,enrollment_id,starts_on,cycle_anchor,
      cadence,plan_id,setup_revision,rate_cents,basis,first_period,verified_by,evidence)
      values(p_tenant,p_account,p_student,p_enrollment,starts,anchor_day,plan->>'cadence',p_agreement->>'plan',
        (p_agreement->>'revision')::bigint,agreed,plan->>'basis',plan->>'first',p_actor,p_agreement->>'evidence');
  end if;
  select * into strict terms from public.contact_billing_terms where enrollment_id=p_enrollment
    and tenant_id=p_tenant and student_id=p_student and account_id=p_account for update;
  select * into period from public.contact_billing_periods where enrollment_id=p_enrollment and cycle_number=p_cycle;
  if found then
    if period.issue_date<>p_issue or period.evidence<>p_issue_evidence or period.verified_by<>p_actor
      then raise exception 'Conflicting cycle retry'; end if;
    return period.id;
  end if;
  anchor_day := terms.cycle_anchor;
  if terms.cadence='Monthly' then
    first_day := anchor_day+make_interval(months=>p_cycle);
    next_day := anchor_day+make_interval(months=>p_cycle+1);
  else
    days := case when terms.cadence='Weekly' then 7 else 14 end;
    first_day := anchor_day+days*p_cycle;
    next_day := first_day+days;
  end if;
  if not public.contact_subscription_covers_period(e.custom_fields->>'ended_at',terms.ends_before,
      greatest(first_day,terms.starts_on),next_day) then raise exception 'Review final cycle'; end if;
  if first_day>terms.starts_on and not exists(select from public.contact_billing_periods
    where enrollment_id=p_enrollment and cycle_number=p_cycle-1 and service_end=first_day)
    then raise exception 'Missing preceding cycle'; end if;
  insert into public.contact_billing_periods(id,enrollment_id,cycle_number,service_start,service_end,issue_date,verified_by,evidence)
    values(gen_random_uuid(),p_enrollment,p_cycle,greatest(first_day,terms.starts_on),next_day,p_issue,p_actor,p_issue_evidence)
    returning id into period.id;
  return period.id;
end $$;
revoke all on function public.record_contact_billing_cycle(uuid,uuid,uuid,uuid,uuid,jsonb,integer,date,text)
  from public,anon,authenticated,service_role;
commit;
