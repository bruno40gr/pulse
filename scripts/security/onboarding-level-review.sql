-- Headliner read-only handoff. Bind the school UUID and reviewed revision.
-- Retain one row per enrollment, even for multiple subscriptions per student.
with target as (
  select $1::uuid as tenant_id, $2::bigint as revision
), roster as (
  select e.id, e.instrument, e.service_type, e.custom_fields->>'duration' as minutes,
    e.custom_fields->>'level' as raw_level, e.custom_fields->>'source_service_name' as source_label,
    e.session_name, e.custom_fields->>'band_name' as band, w.state#>'{setup,services}' as services,
    (w.state#>>'{setup,school,0,values,catalogueSettings}')::jsonb->'enabledLevels' as enabled
  from target join public.academy_workspaces w using (tenant_id, revision)
  join public.enrollments e using (tenant_id)
  where e.tenant_id='00000000-0000-0000-0000-000000000001' and w.revision=290
    and e.status='active' and coalesce(lower(e.custom_fields->>'status'),'active')='active'
    and e.custom_fields->>'duration' is not null
    and (e.custom_fields->>'level' is null or e.custom_fields->>'level'='4')
    and e.custom_fields->>'level_id' is null
), matched as (
  select r.*, m.v, (m.v->>'levelIds')::jsonb as levels,
    (m.v->>'formats')::jsonb ? r.service_type and
    r.minutes=any(regexp_split_to_array(m.v->>'durations', ',\s*')) as offered
  from roster r left join lateral (
    select (jsonb_agg(s->'values'))->0 as v from jsonb_array_elements(r.services) s
    where s#>>'{values,name}'=r.instrument having count(*)=1
  ) m on true
), candidates as (
  select *, case
    when raw_level='4' and instrument in ('Guitar','Piano') and service_type='private'
      and source_label=instrument || ' - Level 4 (30 min)' and minutes='30' then 'level3'
    when raw_level is null and instrument='Tiny Keys' and service_type='private'
      and session_name='Kids n Keys - Level 2 (60 min)' and minutes='30' then 'level2'
    when raw_level is null and instrument='Little Rockers' and service_type='group'
      and minutes='45' and source_label='Little Rockers (45 min)' then 'level1'
    when raw_level is null and instrument='Band' and service_type='group'
      and minutes='60' and source_label='Band (60 min)' then case
        when band in ('La Paz','SunKast','Anomaly Syndrome') then 'level3'
        when band in ('ManiaC','New Thursday Band','Young Thursday Band') then 'level1'
      end
    end as candidate
  from matched
)
select id as enrollment_id, instrument, band, service_type, minutes, offered,
  candidate as proposed_level,
  (offered and enabled ? candidate and levels ? candidate) is true as catalogue_supports_placement,
  case when candidate is null then 'review'
    when raw_level='4' then 'documented imported label mapping'
    when instrument='Tiny Keys' then 'session level'
    else 'owner confirmed' end as evidence
from candidates order by instrument, id;