-- Synthetic, empty PostgreSQL fixture only. Roll back every change.
begin;
do $$
declare
 t uuid:=gen_random_uuid(); m uuid:=gen_random_uuid(); a uuid:=gen_random_uuid();
 p uuid:=gen_random_uuid(); i uuid:=gen_random_uuid(); k text:=repeat('a',64); r jsonb;
begin
 insert into public.tenants(id) values(t);
 insert into public.tenant_memberships(id,tenant_id,status) values(m,t,'active');
 insert into public.accounts(id,tenant_id,name) values(a,t,'Example');
 insert into public.people(id,tenant_id,first_name,last_name,email) values(p,t,'Example','Parent','family@example.test');
 insert into public.account_holders(tenant_id,account_id,person_id) values(t,a,p);
 perform public.publish_terms_version(t,m,'supabase','v1','First fictional agreement');
 perform public.publish_terms_version(t,m,'supabase','v2','Second fictional agreement');
 begin
   perform public.create_family_terms_invitation(t,m,'supabase',i,a,p,'other@example.test',k,'v1',24);
   raise exception using errcode='P0099',message='Address override allowed';
 exception when sqlstate 'P0001' then null; end;
 perform public.create_family_terms_invitation(t,m,'supabase',i,a,p,'family@example.test',k,'v1',24);
 begin
   perform public.accept_family_terms(k,'Test');
   raise exception using errcode='P0099',message='Unsent invitation accepted';
 exception when sqlstate 'P0001' then null; end;
 update public.account_invitations set delivery_id=gen_random_uuid() where id=i;
 update public.people set email='changed@example.test' where id=p;
 begin
   perform public.accept_family_terms(k,'Test');
   raise exception using errcode='P0099',message='Changed address accepted';
 exception when sqlstate 'P0001' then null; end;
 update public.people set email='family@example.test' where id=p;
 perform public.accept_family_terms(k,'Test');
 begin
   perform public.accept_family_terms(k,'Test');
   raise exception using errcode='P0099',message='Second acceptance';
 exception when sqlstate 'P0001' then null; end;
 r:=public.family_terms_review(t,m,'supabase','v1',0);
 assert (r#>>'{rows,0,accepted_at}') is not null and r->>'body'='First fictional agreement';
 r:=public.family_terms_review(t,m,'supabase',null,0);
 assert r->>'version'='v2' and (r#>>'{rows,0,accepted_at}') is null;
 assert not has_function_privilege('authenticated','public.family_terms_review(uuid,uuid,text,text,int)','execute');
 raise notice 'Family review checks passed';
end $$;
rollback;
