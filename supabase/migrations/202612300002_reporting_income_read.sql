-- Read-only school-wide income & reconciliation reader (Reporting › ODE-105, ODE-111, ODE-104).
-- Preserves closed table posture: tables remain revoked from all app roles; reads go through SECURITY DEFINER.
-- Optional booking_invoices and service_orders allocations are read dynamically when those tables exist.
begin;

create or replace function public.read_reporting_income(
  p_tenant uuid,
  p_as_of date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking_allocs jsonb := '{}'::jsonb;
  v_order_allocs jsonb := '{}'::jsonb;
  v_result jsonb;
begin
  if to_regclass('public.booking_invoices') is not null then
    execute $q$
      select coalesce(
        jsonb_object_agg(
          b.account_id::text || ':' || b.invoice_id::text,
          jsonb_build_array(
            jsonb_build_object(
              'id', b.booking_id,
              'category', 'booking',
              'offeringId', b.service_id,
              'offeringName', coalesce(nullif(btrim(b.booking->>'serviceName'), ''), nullif(btrim(b.booking->>'title'), ''), 'Studio booking'),
              'instructorName', nullif(btrim(b.booking->>'teacherName'), ''),
              'cents', c.cents - c.credit
            )
          )
        ),
        '{}'::jsonb
      )
      from public.booking_invoices b
      join public.contact_charges c
        on c.tenant_id = b.tenant_id and c.account_id = b.account_id and c.id = b.invoice_id
      where b.tenant_id = $1
    $q$ into v_booking_allocs using p_tenant;
  end if;

  if to_regclass('public.service_orders') is not null then
    execute $q$
      select coalesce(
        jsonb_object_agg(
          o.account_id::text || ':' || o.invoice_id::text,
          jsonb_build_array(
            jsonb_build_object(
              'id', o.id,
              'category', 'service_order',
              'offeringId', o.service_id,
              'offeringName', o.description,
              'instructorName', o.staff_name,
              'cents', o.cents
            )
          )
        ),
        '{}'::jsonb
      )
      from public.service_orders o
      where o.tenant_id = $1 and o.invoice_id is not null
    $q$ into v_order_allocs using p_tenant;
  end if;

  with tenant_accounts as (
    select a.id, a.name
    from public.accounts a
    where a.tenant_id = p_tenant
  ),
  account_holders_agg as (
    select
      ah.account_id,
      jsonb_agg(
        jsonb_build_object(
          'id', ah.person_id,
          'name', nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
          'isPrimary', coalesce(ah.is_primary, false)
        )
        order by coalesce(ah.is_primary, false) desc, p.last_name, p.first_name, ah.person_id
      ) as holders
    from public.account_holders ah
    join public.people p on p.id = ah.person_id and p.tenant_id = p_tenant
    where ah.tenant_id = p_tenant
      and ah.account_id in (select id from tenant_accounts)
    group by ah.account_id
  ),
  students_agg as (
    select
      st.account_id,
      jsonb_agg(
        jsonb_build_object(
          'id', st.id,
          'personId', st.person_id,
          'name', nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '')
        )
        order by p.first_name, p.last_name, st.id
      ) as students
    from public.students st
    join public.people p on p.id = st.person_id and p.tenant_id = p_tenant
    where st.tenant_id = p_tenant and st.account_id is not null
    group by st.account_id
  ),
  native_tuition_allocs as (
    select
      l.account_id,
      l.invoice_id,
      jsonb_agg(
        jsonb_build_object(
          'id', l.claim_id,
          'category', 'tuition',
          'offeringId', t.plan_id,
          'offeringName', coalesce(nullif(btrim(t.plan_id), ''), 'Tuition'),
          'cents', v.cents,
          'serviceStart', bp.service_start,
          'serviceEnd', bp.service_end
        )
        order by l.position asc
      ) as lines
    from public.contact_tuition_lines l
    join public.contact_tuition_totals v on v.period_id = l.period_id
    join public.contact_billing_periods bp on bp.id = l.period_id
    join public.contact_billing_terms t on t.enrollment_id = bp.enrollment_id and t.tenant_id = p_tenant
    where l.tenant_id = p_tenant
    group by l.account_id, l.invoice_id
  ),
  native_charges as (
    select
      c.account_id,
      jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'student', c.student_id,
          'description', c.description,
          'cents', c.cents,
          'credit', c.credit,
          'paid', coalesce((
            select sum(a.cents)
            from public.contact_cash_allocations a
            where a.tenant_id = p_tenant and a.account_id = c.account_id and a.charge_id = c.id
          ), 0),
          'due', c.due,
          'issuedAt', c.issued_at,
          'draft', c.issued_at is null,
          'allocations', coalesce(
            ta.lines,
            v_booking_allocs -> (c.account_id::text || ':' || c.id::text),
            v_order_allocs -> (c.account_id::text || ':' || c.id::text),
            '[]'::jsonb
          )
        )
        order by c.due asc, c.id asc
      ) as charges
    from public.contact_charges c
    left join native_tuition_allocs ta on ta.account_id = c.account_id and ta.invoice_id = c.id
    where c.tenant_id = p_tenant
    group by c.account_id
  ),
  native_transactions as (
    select
      a.account_id,
      jsonb_agg(
        jsonb_build_object(
          'id', a.receipt_id || ':' || a.charge_id,
          'charge', a.charge_id,
          'date', r.received_at,
          'postedDate', r.received_at,
          'cents', a.cents,
          'method', coalesce(nullif(btrim(r.method), ''), 'Cash'),
          'payer', nullif(btrim(r.payer), ''),
          'sourceStatus', 'Successful',
          'receiptEligible', false,
          'recordedPayment', true
        )
        order by r.received_at desc, a.charge_id asc
      ) as transactions
    from public.contact_cash_allocations a
    join public.contact_cash_receipts r
      on r.tenant_id = a.tenant_id and r.account_id = a.account_id and r.id = a.receipt_id
    where a.tenant_id = p_tenant
    group by a.account_id
  ),
  opus_snapshots as (
    select
      s.account_id,
      s.as_of,
      s.reviewed,
      s.balance_cents,
      s.invoice_count,
      s.transaction_count
    from public.opus_billing_snapshots s
    where p_as_of is not null
      and s.tenant_id = p_tenant
      and s.as_of = p_as_of
      and s.reviewed = true
      and s.invoice_count = (
        select count(*) from public.opus_billing_invoices i
        where i.tenant_id = p_tenant and i.account_id = s.account_id and i.as_of = p_as_of
      )
      and s.transaction_count = (
        select count(*) from public.opus_billing_transactions t
        where t.tenant_id = p_tenant and t.account_id = s.account_id and t.as_of = p_as_of
      )
      and s.balance_cents = (
        select coalesce(sum(i.remaining_cents), 0) from public.opus_billing_invoices i
        where i.tenant_id = p_tenant and i.account_id = s.account_id and i.as_of = p_as_of
      )
      and not exists (
        select 1 from public.opus_billing_holds h
        where h.tenant_id = p_tenant and h.as_of = p_as_of
          and (
            (h.source_kind = 'invoice' and h.source_id in (
              select i.invoice_id from public.opus_billing_invoices i
              where i.tenant_id = p_tenant and i.account_id = s.account_id and i.as_of = p_as_of
            ))
            or (h.source_kind = 'transaction' and h.source_id in (
              select t.transaction_id from public.opus_billing_transactions t
              where t.tenant_id = p_tenant and t.account_id = s.account_id and t.as_of = p_as_of
            ))
          )
      )
      and not exists (
        select 1 from public.opus_billing_transactions t
        where t.tenant_id = p_tenant and t.account_id = s.account_id and t.as_of = p_as_of
          and (
            (t.posted_at at time zone 'America/Los_Angeles')::date > p_as_of
            or (t.funded_at at time zone 'America/Los_Angeles')::date > p_as_of
          )
      )
      and not exists (
        select 1
        from public.opus_billing_transactions r
        left join public.opus_billing_transactions o
          on o.tenant_id = r.tenant_id and o.account_id = r.account_id and o.as_of = r.as_of and o.transaction_id = r.original_id
        where r.tenant_id = p_tenant and r.account_id = s.account_id and r.as_of = p_as_of
          and r.original_id is not null
          and (
            o.evidence is distinct from replace(r.evidence, 'reversal', 'original')
            or o.invoice_id <> r.invoice_id
            or o.actor_id <> r.actor_id
            or o.method <> r.method
            or o.posted_at > r.posted_at
            or case when o.status = 'Partially Refunded' then o.cents::bigint + r.cents <= 0 else o.cents::bigint + r.cents <> 0 end
          )
      )
      and not exists (
        select 1 from public.opus_billing_transactions o
        where o.tenant_id = p_tenant and o.account_id = s.account_id and o.as_of = p_as_of
          and o.evidence in ('card_original', 'cash_original')
          and not exists (
            select 1 from public.opus_billing_transactions r
            where r.tenant_id = p_tenant and r.account_id = s.account_id and r.as_of = p_as_of and r.original_id = o.transaction_id
          )
      )
  ),
  opus_charges as (
    select
      i.account_id,
      jsonb_agg(
        jsonb_build_object(
          'id', i.invoice_id,
          'reference', i.reference,
          'description', coalesce(f.description, i.reference),
          'student', i.student_id,
          'payerId', i.payer_id,
          'source', 'opus1',
          'sourceStatus', i.status,
          'due', i.due,
          'cents', coalesce(i.total_cents, 0),
          'totalUnavailable', i.total_cents is null,
          'credit', 0,
          'paid', i.paid_cents,
          'draft', false,
          'balance', jsonb_build_object('verified', true, 'cents', i.remaining_cents),
          'allocations', '[]'::jsonb
        )
        order by i.due asc, i.invoice_id asc
      ) as charges
    from public.opus_billing_invoices i
    join opus_snapshots s on s.account_id = i.account_id and s.as_of = i.as_of
    left join public.opus_invoice_fields f
      on f.tenant_id = i.tenant_id and f.account_id = i.account_id and f.as_of = i.as_of and f.invoice_id = i.invoice_id
    where i.tenant_id = p_tenant
    group by i.account_id
  ),
  opus_transactions as (
    select
      t.account_id,
      jsonb_agg(
        jsonb_build_object(
          'id', t.transaction_id,
          'charge', t.invoice_id,
          'payerId', case when t.actor_id = t.payer_id then t.actor_id else null end,
          'originalId', t.original_id,
          'source', 'opus1',
          'sourceStatus', t.status,
          'date', t.posted_at,
          'postedDate', t.posted_at,
          'fundedDate', t.funded_at,
          'method', t.method,
          'cents', t.cents,
          'surchargeCents', t.surcharge_cents,
          'receiptEligible', t.evidence = 'matched_successful_card',
          'evidence', t.evidence,
          'recordedPayment', case when t.evidence in ('matched_recorded_check', 'matched_recorded_cash') then true else null end,
          'cashHistory', case t.evidence
            when 'cash_reversal' then jsonb_strip_nulls(jsonb_build_object('kind', 'reversal', 'originalId', t.original_id, 'cashReturnVerified', false))
            when 'cash_original' then jsonb_build_object('kind', 'original', 'reversalId', (
              select r.transaction_id from public.opus_billing_transactions r
              where r.tenant_id = p_tenant and r.account_id = t.account_id and r.as_of = t.as_of and r.original_id = t.transaction_id
              limit 1
            ))
            else null
          end
        )
        order by t.posted_at desc, t.transaction_id asc
      ) as transactions
    from public.opus_billing_transactions t
    join opus_snapshots s on s.account_id = t.account_id and s.as_of = t.as_of
    where t.tenant_id = p_tenant
    group by t.account_id
  )
  select jsonb_build_object(
    'tenant', p_tenant,
    'source', case when p_as_of is not null then 'opus1' else 'native' end,
    'asOf', p_as_of,
    'accounts', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'tenantId', p_tenant,
          'accountId', ta.id,
          'accountName', coalesce(ta.name, ''),
          'holders', coalesce(ah.holders, '[]'::jsonb),
          'students', coalesce(st.students, '[]'::jsonb),
          'charges', case when p_as_of is not null then coalesce(oc.charges, '[]'::jsonb) else coalesce(nc.charges, '[]'::jsonb) end,
          'transactions', case when p_as_of is not null then coalesce(ot.transactions, '[]'::jsonb) else coalesce(nt.transactions, '[]'::jsonb) end,
          'balancesVerified', true,
          'source', case when p_as_of is not null then 'opus1' else 'native' end
        )
        order by ta.name asc, ta.id asc
      )
      from tenant_accounts ta
      left join account_holders_agg ah on ah.account_id = ta.id
      left join students_agg st on st.account_id = ta.id
      left join native_charges nc on nc.account_id = ta.id
      left join native_transactions nt on nt.account_id = ta.id
      left join opus_charges oc on oc.account_id = ta.id
      left join opus_transactions ot on ot.account_id = ta.id
      where (p_as_of is null and (nc.account_id is not null or nt.account_id is not null))
         or (p_as_of is not null and (oc.account_id is not null or ot.account_id is not null))
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.read_reporting_income(uuid, date) from public, anon, authenticated;
grant execute on function public.read_reporting_income(uuid, date) to service_role;

commit;
