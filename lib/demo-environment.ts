/**
 * The public demo deployment serves fictional schools from the demo database.
 * Demo-scoped sessions and sample-data saves are allowed there, but only when the
 * deployment is provably pointed at that database: the flag alone is not enough,
 * because a flag on a production-hosted deployment would open real school records.
 */
export function demoEnvironmentActive(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.DEMO_ENVIRONMENT !== '1') return false
  const expected = (env.DEMO_SUPABASE_HOST || '').trim().toLowerCase()
  if (!expected) return false
  try {
    return new URL(env.NEXT_PUBLIC_SUPABASE_URL || '').hostname.toLowerCase() === expected
  } catch {
    return false
  }
}
