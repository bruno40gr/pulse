# Odeon MCP — ChatGPT read-only integration

**Review candidate. Disabled by default. No live connection, deployment or
production migration is approved by this document.**

## What a connected staff member can do

ChatGPT discovers domain capabilities, combines their results and interprets
questions. Odeon returns structured records and coverage, not conversational
answers. One endpoint represents one explicitly selected academy:

`https://<approved-host>/api/mcp/<academy-uuid>`

The server implements stateless Streamable HTTP JSON-RPC with initialize, ping,
tools/list and tools/call; notifications get HTTP 202. GET challenges missing
authentication and returns 405 for authenticated clients (no SSE stream).
Tool arguments reject unknown properties, invalid dates, unbounded ranges and
oversized requests. Records are paginated; summaries apply before pagination.
There is no generic database query, mutation, booking, messaging, payment or
conversational orchestration tool.

| Capability | Existing authority | Required Odeon permissions |
| --- | --- | --- |
| school_context | Saved school setup / timezone / reviewed horizon | staff.read |
| list_schedule | Operational calendar GET, including duties and events | staff.read + contacts.read |
| list_attendance | Finished scheduled lesson roster and native attendance marks | staff.read + contacts.read |
| list_staff | Native enrollment inputs, assigned qualifications and room catalogue | staff.read |
| list_enrollments | Saved enrollment/person rows; existing ended and booking exclusion rules | contacts.read + subscriptions.read |
| billing_payments | read_reporting_payments, buildPaymentsReport | billing.read + contacts.read |
| billing_income | read_reporting_income, buildIncomeReport | billing.read + contacts.read |
| billing_tuition | read_reporting_tuition, buildTuitionReport | billing.read + contacts.read |

Owner inherits the existing owner permission rule. Every request rechecks active
membership and role; the provider token does not confer a role. No family,
teacher-only or external parent account grant is implemented. School-wide
permissions are required. A staff availability configuration is not a validated
slot offer; a future exact-slot tool should reuse nativeAvailability and
bookingReason rather than ask the model to infer availability from calendar
gaps. Calendar range outside the reviewed horizon is unavailable. Native
attendance missing marks are unmarked, not no-shows. Native empty billing
sources are unavailable; partial reports partition their known partial summary
from total summary. Opus evidence stays historical/local to existing views.
Amounts remain in the native report currency (USD cents); a future other-currency
school must add verified currency semantics before financial exposure.

## Security boundary and OAuth provisioning

The resource server is intentionally separate from the native Agent. It uses
RFC 9728 protected resource metadata and RFC 7662 token introspection, not the
existing app cookie, legacy demo token, service key or a portable Supabase
access token. Supabase OAuth access tokens can grant the ordinary user’s Data
API access. Do not hand one to ChatGPT as an MCP credential. Use a dedicated
authorization server (or broker) issuing **resource-only** access tokens after
Odeon authentication and explicit academy consent. It must verify the user's
Odeon auth identity and return that immutable Auth UUID as introspection sub;
do not infer identity from an email or accept a client-supplied sub.

The authorization server and consent flow have **not** been provisioned or
implemented in the review branch. The following are release gates:

- HTTPS issuer with OAuth 2.1 authorization code + PKCE S256, exact ChatGPT
  callback URI, state binding, registered public/confidential client, refresh
  rotation/revocation, consent and discovery. Pre-register a distinct client
  for each academy, with only its resource URL and odeon.read. The issuer must
  enforce the RFC 8707 resource parameter and never return an ordinary Odeon
  Supabase token to the external client.
- Introspection over HTTPS with confidential resource-server credentials;
  return active, iss, exact aud (one resource), client_id, immutable Odeon
  Auth UUID sub, iat, exp (maximum 15 minutes) and scope (odeon.read).
  Revoked grants must return inactive immediately. Verify both the issuer and
  the client mapping with two populated staging academies, including direct
  Data API bypass attempts. A normal Odeon session is not an MCP grant.
- Configure a gateway limit per client/IP and size/time restrictions; provide
  persistent restricted log retention for the structured call audit. Do not
  log queries, records or tokens. Current app logs contain request ID,
  membership, academy, token fingerprint, tool name and outcome. No durable
  audit database or distributed rate limiter is included.
- Use a dedicated isolated preview with fictional data, never a production
  credential copied to staging. Provide a second test academy with overlapping
  names and different schedules. Test auth grant, role loss, expiry, token
  revocation, direct calls, tenant selection, data provenance, cross-tenant
  IDs, incomplete sources, and HTTP MCP client conformance. Review privacy
  disclosure/consent before allowing a third party to see school records,
  especially minors. Approval is required before production release.
- Existing business readers use service-role queries and tenant filters. The
  server isolates the selected academy through the verified grant, fresh
  membership, tenant predicates/RPC arguments and a private request-local
  context for existing GET handlers. This does not prove database-wide RLS for
  shared-database SaaS. Keep physical isolation for other real schools until
  the wider application/RLS review in the AI vision is complete.

Server-only environment configuration (no values checked in):

```
ENABLE_ODEON_MCP=false
ODEON_MCP_ORIGIN=https://<approved-host>
ODEON_MCP_ISSUER=https://<dedicated-authorization-server>
ODEON_MCP_INTROSPECTION_URL=https://<dedicated-authorization-server>/introspect
ODEON_MCP_INTROSPECTION_ID=<resource-server-client>
ODEON_MCP_INTROSPECTION_SECRET=<secret>
ODEON_MCP_CLIENTS={"<academy-uuid>":"<oauth-client-id>"}
```

Once approved and provisioned, add the HTTPS resource URL as an OAuth MCP
connector in ChatGPT's developer settings. Enter the pre-registered client
details, authorize the selected academy, verify discovery and call
school_context, then compare unfamiliar multi-tool questions against the
actual Operational Calendar and Reporting. Do not declare the milestone complete
until the signed-in ChatGPT connection works and a role/tenant denial is observed.

## Test and rollout

Run `node --test scripts/security/odeon-mcp.test.cjs` and the full security
suite, clean-checkout TypeScript, scoped lint. The focused fixture exercises the
actual calendar reader against two populated fictional academies, tenant-bound
OAuth introspection, role permission filtering, expiry, revocation, invalid
arguments, notifications and read context isolation. It does not exercise
the real authorization server, hosted endpoint or ChatGPT UI.

Real-school read-only source checks were separately run with the authorized
database connector: calendar RPC, scoped enrollments/staff/attendance and
native billing RPC counts for all three existing tenants. Detailed aggregate
results remain outside the public repository and were not posted in Linear. No school records were changed. A de-identified calendar replay also ran through the actual MCP calendar reader and matched the independent aggregate. This is source and adapter evidence, not a signed-in endpoint acceptance test.

## Future assisted actions

A separate, explicit approval is required before exposing writes. Implement
proposal/review tools that return a stable action ID, exact effects, fees,
credit impact, current revision and expiry. Confirm through an authorized
human interaction that binds the actor, tenant, action, fingerprint and
idempotency key. Recheck membership, policy, ownership and conflict
constraints immediately before committing with existing business gateways;
verify persisted outcome and audit it. An explicit user utterance alone
is insufficient when financial, message or record consequences require
review. No write or confirm tool is exposed by this candidate.

## Isolated staging issuer (approved staging rehearsal)

The staging-only issuer uses the existing Odeon Supabase Auth login and an
explicit consent page. It is pinned to the fictional staging database and
requires both MCP flags. It does not expose Supabase access tokens. The OAuth
client is preconfigured per academy, with the exact ChatGPT callback, S256
PKCE, issuer identification, one-time two-minute codes, ten-minute opaque
bearers and a 24-hour absolute grant lifetime. Refresh rotates both tokens;
reuse of a consumed refresh revokes the grant. The server stores only hashes
and rechecks live academy membership on every MCP request. Rate counters and
tool audit rows are durable in the isolated database. These controls are not a
production OAuth-provider approval.

Apply `supabase/pending/mcp-staging-oauth.sql` **only** to the approved
fictional staging database. The pending SQL is intentionally outside the
normal production migration sequence. Configure only the staging deployment:

```
ENABLE_ODEON_MCP=true
ENABLE_ODEON_MCP_STAGING_ISSUER=true
ODEON_MCP_ORIGIN=https://<staging-host>
ODEON_MCP_ISSUER=https://<staging-host>
ODEON_MCP_CLIENTS={"<fictional-academy-uuid>":"<unique-public-client-id>"}
```

Use a predefined public OAuth client, not a Supabase JWT or API key. The
staging OAuth issuer does not offer dynamic client registration or accept
arbitrary callbacks. ChatGPT must use the exact stable callback advertised in
its connection settings. The authorization server documents issuer
identification; the resource metadata and returned authorization response
include that same issuer. Disable both flags to stop access. Before any
external acceptance test, require a public HTTPS staging-only hostname and
active fictional Auth memberships in both test academies. Do not remove
deployment protection from an existing project or share an automation-bypass
secret with ChatGPT. After acceptance, review rate limits (currently 60 calls
per member per minute), consent, audit access/retention and cleanup of expired
grants and counters before any separate production approval. No real data is
authorized for this staging issuer.

The staging deployment is limited to MCP and OAuth routes, with no legacy login,
dashboard or business mutation routes. The OAuth sign-in uses the same Supabase
Auth identity provider but accepts a verified email/password for the requested
academy; it never uses the existing legacy school password or assumes the
original academy. A distinct staging alias must receive a URL-scoped deployment
protection exception, never a project-wide exception or production credential.

## Hosted staging acceptance — January 2, 2027

An isolated rehearsal used the staging Auth Admin API to create three brand-new
fictional identities (an owner in each of two academies and a restricted staff
member). It executed the actual hosted OAuth login and consent page, callback,
PKCE token exchange and MCP HTTP requests. No real user was used or queried.

- All three completed sign-in, consent, token exchange, MCP initialization,
  tool discovery, and refresh.
- Incorrect PKCE verifiers, code replay, cross-academy code and bearer use,
  and arbitrary tenant tool arguments were denied. Rotating refresh credentials
  invalidated the old bearer; replay of the old refresh revoked the grant.
- Both owners discovered eight tools; restricted staff discovered four.
  Restricted staff billing was absent from discovery and a direct call was
  denied. Both owner enrollment reads returned a verified result.
- The other reads failed closed with source unavailable. The first staging
  workspace has no saved timezone or calendar coverage policy; the second is a
  demo snapshot with no reviewed coverage. Staging also lacks the native
  billing/lifecycle tables and the three reporting readers. Do not misrepresent
  these gaps as zero activity, substitute snapshot data for native records, or
  assert a commitments review that did not occur.
- Temporary grants and identities were removed after rehearsal. The one-time
  staging provisioning function is now a JWT-protected inert 410 response;
  its temporary ticket table and networking extension were removed. No legacy
  account, production schema, real contact, or production deployment changed.

This verifies the hosted OAuth and MCP authorization protocol end to end
against the real staging service, not the ChatGPT app's own connection flow.
A persistent fictional operator identity for that flow requires explicit
approval. A dedicated native-data staging rehearsal with reviewed coverage,
billing schema, and fabricated-but-persisted native business records (or a
separately authorized isolated test database) remains necessary for full domain
acceptance. Keep the native Agent on hold. Production issuer review, durable
audit retention review and separate production activation approval remain gates.
