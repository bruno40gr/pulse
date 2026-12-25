-- Suggestions only. Recheck the chosen time through preview and confirm.
begin;
create function public.private_makeup_times(
  p_tenant uuid,p_member uuid,p_source text,p_login uuid,p_self boolean,p_credit uuid,p_start timestamp
) returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
  candidate timestamp; checked jsonb; slots jsonb:='[]';
begin
  if p_credit is null or p_start is null or not isfinite(p_start) or date_trunc('minute',p_start)<>p_start
    then raise invalid_parameter_value; end if;
  for candidate in select generate_series(p_start,p_start+interval '105 minutes',interval '15 minutes') loop
    exit when candidate::date<>p_start::date;
    -- Release calendar locks between candidates, including successful previews.
    begin
      checked:=public.private_makeup_gateway(p_tenant,p_member,p_source,p_login,p_self,
        'preview',null,null,null,p_credit,gen_random_uuid(),candidate,null,null);
      if checked->>'outcome' is distinct from 'booked' then raise data_exception; end if;
      raise exception 'Release preview locks' using errcode='P0M02';
    exception
      when sqlstate 'P0M02' then slots:=slots||jsonb_build_array(to_char(candidate,'YYYY-MM-DD"T"HH24:MI'));
      when sqlstate 'PT409' then
        if sqlerrm<>'Credit or date unavailable' then raise; end if;
      when raise_exception then
        if sqlerrm not in ('Outside family booking hours','Subscription is on hold or outside service dates',
          'Student already booked','Calendar resource overlap','Outside teacher availability',
          'Outside staff availability','Admin conflicts with a lesson or mixed timezone',
          'Ambiguous or nonexistent calendar wall time','Lesson crosses timezone transition',
          'Protected rest required after four hours of teaching; Admin work is not rest')
        then raise; end if;
    end;
  end loop;
  return jsonb_build_object('times',slots);
end $$;
revoke all on function public.private_makeup_times(uuid,uuid,text,uuid,boolean,uuid,timestamp) from public,anon,authenticated;
grant execute on function public.private_makeup_times(uuid,uuid,text,uuid,boolean,uuid,timestamp) to service_role;
commit;
