-- Minimal invitation and payer relations for the network-isolated rehearsals.
create table account_invitations(tenant_id uuid,id uuid,account_id uuid,person_id uuid,terms_version text,revoked_at timestamptz,accepted_at timestamptz,accepted_terms_sha256 text);
create table account_holders(tenant_id uuid,account_id uuid,person_id uuid);
create table terms_versions(tenant_id uuid,version text,body_md text,primary key(tenant_id,version));
create table service_invoice_payers(tenant_id uuid,account_id uuid,person_id uuid,verified_at timestamptz,revoked_at timestamptz);
create function seed_payer(t uuid,a uuid,p uuid,label text) returns void language plpgsql as $$
begin
  insert into people(id,tenant_id,first_name) values(p,t,label);
  insert into account_holders values(t,a,p);
  insert into service_invoice_payers values(t,a,p,'2019-01-01',null);
  insert into terms_versions values(t,'1','Test') on conflict do nothing;
  insert into account_invitations values(t,p,a,p,'1',null,'2019-01-01',encode(sha256(convert_to('Test','UTF8')),'hex'));
end $$;
