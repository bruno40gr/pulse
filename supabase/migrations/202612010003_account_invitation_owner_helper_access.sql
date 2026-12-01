BEGIN;

-- The invitation functions are SECURITY INVOKER and call this owner-check
-- helper. Grant service_role the missing helper execution permission so the
-- owner-authorized terms and invitation APIs can run. Table access remains
-- limited by the preceding migration.
GRANT EXECUTE ON FUNCTION public.operational_onboarding_owner(uuid, uuid, text) TO service_role;

COMMIT;
