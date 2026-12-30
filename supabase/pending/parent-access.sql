-- Contacts › ODE-120. Family access never assigns a staff membership or role.
begin;
set local lock_timeout='5s';
create table public.parent_portal_grants (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  account_id uuid not null,
  person_id uuid not null,
  email text not null,
  login_id uuid,
  claimed_at timestamptz,
  code_requested_at timestamptz,
  code_attempts integer not null default 0,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
alter table public.parent_portal_grants enable row level security;
revoke all on public.parent_portal_grants from public,anon,authenticated,service_role;
create unique index parent_portal_active_holder on public.parent_portal_grants(tenant_id,account_id,person_id)
  where revoked_at is null;
create unique index parent_portal_active_email on public.parent_portal_grants(tenant_id,email) where revoked_at is null;

-- Re-adding an old link or reverting an email must never revive previous access.
create function public.end_parent_portal_access() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
  if tg_table_name='people' then
    update public.parent_portal_grants set revoked_at=now() where tenant_id=old.tenant_id
      and person_id=old.id and revoked_at is null;
  else
    update public.parent_portal_grants set revoked_at=now() where tenant_id=old.tenant_id
      and account_id=old.account_id and person_id=old.person_id and revoked_at is null;
  end if;
  return old;
end $$;
revoke all on function public.end_parent_portal_access() from public,anon,authenticated,service_role;
create trigger parent_holder_removed after delete on public.account_holders
  for each row execute function public.end_parent_portal_access();
create trigger parent_holder_changed after update of tenant_id,account_id,person_id on public.account_holders
  for each row when ((old.tenant_id,old.account_id,old.person_id) is distinct from (new.tenant_id,new.account_id,new.person_id))
  execute function public.end_parent_portal_access();
create trigger parent_email_changed after update of email on public.people
  for each row when (lower(btrim(old.email)) is distinct from lower(btrim(new.email)))
  execute function public.end_parent_portal_access();
create trigger parent_person_removed after delete on public.people
  for each row execute function public.end_parent_portal_access();

-- A direct account holder is eligible as soon as the account exists.
-- A shared address must never silently choose between two holders or accounts.
create function public.parent_email_holder(p_tenant uuid,p_email text)
returns table(person_id uuid,account_id uuid) language sql stable set search_path=pg_catalog as $$
  select matches.person_id,matches.account_id from (
    select h.person_id,h.account_id,count(*) over () n
    from public.account_holders h
    join public.accounts a on a.tenant_id=h.tenant_id and a.id=h.account_id
    join public.people p on p.tenant_id=h.tenant_id and p.id=h.person_id
    where h.tenant_id=p_tenant and lower(btrim(p.email))=p_email and p_email<>''
  ) matches where n=1
    and not exists(select from public.students st where st.person_id=matches.person_id and st.is_minor)
    and not exists(select from public.people p where p.id=matches.person_id and p.date_of_birth>(current_date-interval '18 years')::date)
$$;
revoke all on function public.parent_email_holder(uuid,text) from public,anon,authenticated,service_role;

-- Atomically throttle requests before calling the email provider. No code
-- is stored here. Supabase Auth verifies the code and enforces single use.
create function public.parent_email_attempt(p_tenant uuid,p_email text,p_send boolean)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
begin
  if p_send is null then return false; end if;
  if p_send then
    insert into public.parent_portal_grants(tenant_id,account_id,person_id,email)
      select p_tenant,h.account_id,h.person_id,p_email from public.parent_email_holder(p_tenant,p_email) h
      join public.people p on p.tenant_id=p_tenant and p.id=h.person_id and lower(btrim(p.email))=p_email
      join public.account_holders direct on direct.tenant_id=p_tenant and direct.person_id=p.id and direct.account_id=h.account_id
      for share of direct,p
      on conflict do nothing;
  end if;
  update public.parent_portal_grants g
    set code_requested_at=case when p_send then statement_timestamp() else g.code_requested_at end,
        code_attempts=case when p_send then 0 else g.code_attempts+1 end
    where g.tenant_id=p_tenant and g.email=p_email and g.revoked_at is null
      and case when p_send then g.code_requested_at is null or g.code_requested_at<=statement_timestamp()-interval '60 seconds'
        else g.code_requested_at>statement_timestamp()-interval '10 minutes' and g.code_attempts<5 end
      and exists(select from public.parent_email_holder(p_tenant,p_email) h
        where h.person_id=g.person_id and h.account_id=g.account_id)
      and not exists(select from auth.users u where lower(btrim(u.email))=g.email and
        ((g.login_id is not null and u.id<>g.login_id)
         or exists(select from public.tenant_memberships m where m.auth_user_id=u.id)
         or exists(select from public.membership_login_links l where l.auth_user_id=u.id)));
  return found;
end $$;
revoke all on function public.parent_email_attempt(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.parent_email_attempt(uuid,text,boolean) to service_role;

-- Only a fresh, verified personal sign-in may bind a holder address.
-- A later user with the same address cannot inherit the original user's grant.
create function public.claim_parent_portal(p_tenant uuid,p_login uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare g public.parent_portal_grants;
begin
  select grant_row.* into g from public.parent_portal_grants grant_row
    join auth.users u on u.id=p_login and u.email_confirmed_at is not null
      and lower(btrim(u.email))=grant_row.email and u.last_sign_in_at>=grant_row.created_at and grant_row.code_requested_at is not null
    join public.people p on p.tenant_id=grant_row.tenant_id and p.id=grant_row.person_id
      and lower(btrim(p.email))=grant_row.email
    join public.account_holders h on h.tenant_id=p.tenant_id and h.person_id=p.id and h.account_id=grant_row.account_id
    join public.parent_email_holder(p_tenant,grant_row.email) matched
      on matched.person_id=grant_row.person_id and matched.account_id=grant_row.account_id
    where grant_row.tenant_id=p_tenant and grant_row.revoked_at is null
      and (grant_row.login_id is null or grant_row.login_id=p_login)
      and not exists(select from public.tenant_memberships m where m.auth_user_id=p_login)
      and not exists(select from public.membership_login_links l where l.auth_user_id=p_login)
    for update of grant_row;
  if not found then raise insufficient_privilege; end if;
  if g.login_id is null then
    update public.parent_portal_grants set claimed_at=now(),login_id=p_login where id=g.id;
  end if;
  return g.id;
end $$;
revoke all on function public.claim_parent_portal(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_parent_portal(uuid,uuid) to service_role;

create function public.parent_login_schedule(p_tenant uuid,p_login uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare g public.parent_portal_grants;
begin
  select grant_row.* into g from public.parent_portal_grants grant_row
    join auth.users u on u.id=grant_row.login_id and u.email_confirmed_at is not null and lower(btrim(u.email))=grant_row.email
    join public.people p on p.tenant_id=grant_row.tenant_id and p.id=grant_row.person_id and lower(btrim(p.email))=grant_row.email
    join public.parent_email_holder(p_tenant,grant_row.email) matched
      on matched.person_id=grant_row.person_id and matched.account_id=grant_row.account_id
    where grant_row.tenant_id=p_tenant and grant_row.login_id=p_login and grant_row.revoked_at is null
      and not exists(select from public.tenant_memberships m where m.auth_user_id=p_login)
      and not exists(select from public.membership_login_links l where l.auth_user_id=p_login);
  if not found then raise insufficient_privilege; end if;
  return public.parent_schedule_for_holder(p_tenant,g.person_id,g.account_id);
end $$;
revoke all on function public.parent_login_schedule(uuid,uuid) from public,anon,authenticated;
grant execute on function public.parent_login_schedule(uuid,uuid) to service_role;
-- Only the original verified login may edit its own contribution.
create function public.save_parent_note(p_tenant uuid,p_login uuid,p_student uuid,p_note uuid,p_text text,p_links jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
  person uuid; holder uuid; author text; history jsonb; entry jsonb; pos int;
begin
  if nullif(btrim(p_text),'') is null or length(p_text)>5000 or jsonb_typeof(p_links) is distinct from 'array'
    or jsonb_array_length(p_links)>8 then raise invalid_parameter_value; end if;
  select child.id,g.person_id,concat_ws(' ',parent.first_name,parent.last_name),coalesce(child.student_notes_history,'[]')
    into person,holder,author,history
    from public.parent_portal_grants g
    join public.people parent on parent.tenant_id=g.tenant_id and parent.id=g.person_id
    join public.account_holders h on h.tenant_id=g.tenant_id and h.account_id=g.account_id and h.person_id=g.person_id
    join public.students st on st.tenant_id=g.tenant_id and st.account_id=g.account_id and st.id=p_student
    join public.people child on child.tenant_id=st.tenant_id and child.id=st.person_id
    where g.tenant_id=p_tenant and g.login_id=p_login and g.revoked_at is null
    for share of g,h,st,parent for update of child;
  if not found or jsonb_typeof(history)<>'array' then raise insufficient_privilege; end if;
  perform public.parent_login_schedule(p_tenant,p_login);
  if p_note is null then
    entry:=jsonb_build_object('id',gen_random_uuid(),'text',btrim(p_text),'actor_name',author,'actor_id',holder,
      'parent_login',p_login,'timestamp',clock_timestamp(),'audience','family','links',p_links);
    history:=jsonb_build_array(entry)||history;
  else
    select (n-1)::int,value into pos,entry from jsonb_array_elements(history) with ordinality as notes(value,n)
      where value->>'id'=p_note::text and value->>'actor_id'=holder::text and value->>'parent_login'=p_login::text
        and value->>'audience'='family';
    if not found then raise insufficient_privilege; end if;
    entry:=entry||jsonb_build_object('text',btrim(p_text),'edited_at',clock_timestamp());
    history:=jsonb_set(history,array[pos::text],entry);
  end if;
  update public.people set student_notes_history=history,updated_at=greatest(clock_timestamp(),updated_at+interval '1 millisecond')
    where tenant_id=p_tenant and id=person;
  return entry-'parent_login';
end $$;
revoke all on function public.save_parent_note(uuid,uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.save_parent_note(uuid,uuid,uuid,uuid,text,jsonb) to service_role;
-- Resolve the holder from the verified login, never a person chosen in the form.
create function public.save_parent_contact(p_tenant uuid,p_login uuid,p_before jsonb,p_contact jsonb)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
declare person uuid; prior jsonb; birthday date;
begin
  select p.id,jsonb_build_object('firstName',coalesce(p.first_name,''),'lastName',coalesce(p.last_name,''),
    'phone',coalesce(p.phone,''),'birthday',coalesce(to_char(p.date_of_birth,'YYYY-MM-DD'),''))
    into person,prior from public.parent_portal_grants g
    join public.people p on p.id=g.person_id and p.tenant_id=g.tenant_id
    join public.account_holders h on h.tenant_id=g.tenant_id and h.person_id=p.id and h.account_id=g.account_id
    where g.tenant_id=p_tenant and g.login_id=p_login and g.revoked_at is null
    for share of g,h for update of p;
  if not found then raise insufficient_privilege; end if;
  perform public.parent_login_schedule(p_tenant,p_login);
  if prior is distinct from p_before then return false; end if;
  if not (p_contact ?& array['firstName','lastName','phone','birthday'])
    or p_contact-array['firstName','lastName','phone','birthday'] <> '{}'::jsonb
    or nullif(btrim(p_contact->>'firstName'),'') is null or nullif(btrim(p_contact->>'lastName'),'') is null
    or length(p_contact->>'firstName')>100 or length(p_contact->>'lastName')>100 or length(p_contact->>'phone')>40
    then raise invalid_parameter_value; end if;
  birthday:=nullif(p_contact->>'birthday','')::date;
  if birthday>(current_date-interval '18 years')::date or not isfinite(birthday) then raise invalid_parameter_value; end if;
  update public.people set first_name=btrim(p_contact->>'firstName'),last_name=btrim(p_contact->>'lastName'),
    phone=nullif(btrim(p_contact->>'phone'),''),date_of_birth=birthday,updated_at=clock_timestamp()
    where tenant_id=p_tenant and id=person;
  return true;
end $$;
revoke all on function public.save_parent_contact(uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.save_parent_contact(uuid,uuid,jsonb,jsonb) to service_role;
-- Use only primary Child links. An adult, a second household or a staff identity
-- requires the existing staff workflow. A family cannot promote itself.
create function public.parent_can_edit_child(p_tenant uuid,p_account uuid,p_student uuid)
returns boolean language sql stable set search_path=pg_catalog as $$
  select exists(select from public.students s
    join public.people p on (p.tenant_id,p.id)=(s.tenant_id,s.person_id)
    join public.student_accounts a on a.student_id=s.id and a.account_id=s.account_id
    where s.tenant_id=p_tenant and s.id=p_student and s.account_id=p_account
      and a.is_primary and a.relationship='Child' and s.is_minor is true
      and p.date_of_birth>(current_date-interval '18 years')::date
      and not exists(select from public.student_accounts b where b.student_id=s.id and b.account_id<>p_account)
      and not exists(select from public.students other where other.person_id=p.id and other.id<>s.id)
      and not exists(select from public.account_holders h where h.person_id=p.id)
      and not exists(select from public.tenant_memberships m where m.person_id=p.id)
      and not exists(select from public.instructors i where i.person_id=p.id))
$$;
revoke all on function public.parent_can_edit_child(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function public.save_parent_child(p_tenant uuid,p_login uuid,p_operation uuid,p_student uuid,p_before jsonb,p_fields jsonb)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
declare holder uuid; account uuid; person uuid; prior jsonb; birthday date; command jsonb; result jsonb;
begin
  if (p_operation is null)=(p_student is null) or (p_before is null)<>(p_student is null)
    or jsonb_typeof(p_fields) is distinct from 'object'
    or p_fields-array['first_name','last_name','date_of_birth','phone','email']<>'{}'::jsonb
    or nullif(btrim(p_fields->>'first_name'),'') is null or nullif(btrim(p_fields->>'last_name'),'') is null
    then raise invalid_parameter_value; end if;
  birthday:=(p_fields->>'date_of_birth')::date;
  if birthday>current_date or birthday<=(current_date-interval '18 years')::date
    or (p_student is not null and birthday is null) then raise invalid_parameter_value; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text,210004));
  select g.person_id,g.account_id into holder,account from public.parent_portal_grants g
    join public.account_holders h on (h.tenant_id,h.person_id,h.account_id)=(g.tenant_id,g.person_id,g.account_id)
    join public.people p on p.tenant_id=g.tenant_id and p.id=g.person_id
    where g.tenant_id=p_tenant and g.login_id=p_login and g.revoked_at is null for share of g,h,p;
  if not found then raise insufficient_privilege; end if;
  perform public.parent_login_schedule(p_tenant,p_login);
  if p_student is null then
    command:=jsonb_build_object('kind','child','relationship','Child','account_id',account,'fields',p_fields,'source','parent');
    if not exists(select from public.contact_family_operations where tenant_id=p_tenant and operation_id=p_operation)
      and exists(select from public.students s join public.people p on p.tenant_id=s.tenant_id and p.id=s.person_id
        where s.tenant_id=p_tenant and s.account_id=account and lower(btrim(p.first_name))=lower(p_fields->>'first_name')
          and lower(btrim(p.last_name))=lower(p_fields->>'last_name')
          and (birthday is null or p.date_of_birth is null or p.date_of_birth=birthday))
      then return false; end if;
    result:=public.change_contact_family(p_tenant,holder,p_operation,command);
    return result->>'saved'='true';
  end if;
  select p.id,jsonb_build_object('firstName',coalesce(p.first_name,''),'lastName',coalesce(p.last_name,''),
    'phone',coalesce(p.phone,''),'birthday',coalesce(to_char(p.date_of_birth,'YYYY-MM-DD'),''),'email',coalesce(p.email,''))
    into person,prior from public.students s join public.people p on p.tenant_id=s.tenant_id and p.id=s.person_id
    join public.student_accounts sa on sa.student_id=s.id and sa.account_id=s.account_id
    where s.tenant_id=p_tenant and s.account_id=account and s.id=p_student and p.id<>holder
    for update of s,p,sa;
  if not found or not public.parent_can_edit_child(p_tenant,account,p_student) then raise insufficient_privilege; end if;
  if prior is distinct from p_before then return false; end if;
  update public.people set first_name=p_fields->>'first_name',last_name=p_fields->>'last_name',
    phone=p_fields->>'phone',email=p_fields->>'email',date_of_birth=birthday,updated_at=clock_timestamp()
    where tenant_id=p_tenant and id=person;
  return true;
end $$;
revoke all on function public.save_parent_child(uuid,uuid,uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.save_parent_child(uuid,uuid,uuid,uuid,jsonb,jsonb) to service_role;
commit;
