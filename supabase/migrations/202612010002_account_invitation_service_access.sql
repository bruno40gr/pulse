BEGIN;

-- The invitation API uses the service role for owner-authorized reads and
-- function calls. The original migration revoked all table access, which made
-- the terms list and invitation creation fail closed. Restore only the table
-- access those runtime paths require; anon and authenticated remain revoked.
GRANT SELECT, INSERT ON public.terms_versions TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.account_invitations TO service_role;

COMMIT;
