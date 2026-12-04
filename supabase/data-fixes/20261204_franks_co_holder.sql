-- Collin Franks is a co-account holder of the Franks family account together with
-- Jamie Franks. The Opus import created the account and the student but never wrote
-- the manager links, and the staged report rows for Aiden carry no manager columns,
-- so this relationship could not be recovered from the import and is recorded here.
insert into account_holders (tenant_id, account_id, person_id, is_primary, relationship)
select '00000000-0000-0000-0000-000000000001', '3ee704b6-aca6-4764-992d-29ddb4e51eec', '5be8b026-82b2-45ad-9a72-c3e956cb84b2', true, 'Account holder'
where not exists (
  select 1 from account_holders
  where tenant_id = '00000000-0000-0000-0000-000000000001'
    and account_id = '3ee704b6-aca6-4764-992d-29ddb4e51eec'
    and person_id = '5be8b026-82b2-45ad-9a72-c3e956cb84b2'
);
