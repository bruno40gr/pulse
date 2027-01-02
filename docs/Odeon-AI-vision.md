# Odeon AI vision

Agreed direction: November 15, 2026. This is a product direction and proposed
sequence, not a claim that live agent operations already exist or are approved.

## North star

Humans own relationships, judgment and exceptions. Agents coordinate routine
work. One trustworthy academy operating system serves both.

Do not optimize for a human spending all day navigating every workspace. Do not
replace those workspaces with a chatbot over uncertain data either. Natural
language expresses intent; structured interfaces explain consequences, expose
business state and give people meaningful control.

## Next big rock

After completing the Beta integration safely, prove one authoritative operating
workflow end to end. Rescheduling is the recommended first slice, subject to
checking whether subscription administration is a larger real staff burden.

Build the foundation through that workflow, not an open-ended architecture
rewrite:

- Authoritative ownership of families, students, subscriptions, lessons,
  attendance, teacher/room availability and payments. Sample/browser state is
  not a live system of record.
- Explicit notice, credit, cancellation, capacity, eligibility and approval rules.
- Validated business actions that enforce permissions and policy. Agents do not
  improvise database edits or bypass the same checks used by humans.
- Conflict detection, duplicate-action protection, durable history and recovery.
- Deliberate data access and communication consent, including family/student
  isolation. Live impersonation needs permissions, audit and a mutation policy.

The model interprets and coordinates; application services enforce what is
allowed. Use deterministic automation for fixed rules and reminders. Use agents
where conversation, ambiguity or coordination justify them.

## First proposed workflow: scheduling concierge

Start in shadow/proposal mode, then staff approval, then narrowly bounded
automatic execution only after measured evidence supports it.

1. Identify the authorized family and affected lesson or recurring arrangement.
2. Clarify one-off versus ongoing changes.
3. Check teacher, room, service, capacity, notice and credit constraints.
4. Propose genuinely valid options and explain consequences.
5. Recheck availability before committing an approved action.
6. Apply the change without duplicate bookings, credits or notifications.
7. Notify the appropriate people and retain an attributable action history.
8. Escalate ambiguity, policy exceptions and cases with no valid option.

Success means the correct lesson moved, records agree, no resource was
double-booked and the family understood the result—not merely a fluent answer.

## Human/agent responsibility boundaries

| Area | Proposed agent role | Human ownership |
| --- | --- | --- |
| Subscriptions | Explain options, prepare changes, coordinate approved reminders | Disputes, unusual refunds, exceptions and policy |
| Marketing | Draft campaigns, suggest audiences, prepare follow-ups and summarize results | Positioning, consent policy, budget and approval |
| Engagement | Surface missed lessons, unanswered requests and incomplete onboarding; draft outreach | Sensitive conversations and relationship repair |
| Churn | Present observable warning signs and suggested interventions | Interpret the situation and make personal contact |
| Operations | Triage requests, gather missing information and coordinate routine tasks | Staffing, safeguarding and exceptions |
| Rescheduling | Gather constraints, find valid options and execute permitted moves | Overrides and ambiguous/high-impact cases |

Start churn work with explainable observations rather than unsupported prediction
scores. Financial actions, external messaging and sensitive decisions need
explicit limits; autonomy is earned per action/case type, not granted globally.

## Human experience

Evolve toward an operations inbox plus business visibility:

- Needs attention: exceptions, unresolved requests and relationship concerns.
- Ready for approval: proposed actions, checked policies and consequences.
- Completed automatically: attributable actions with outcomes and recovery paths.

Each item opens the real calendar/family/subscription context. Keep those
interfaces as inspection and exception-handling tools. Avoid creating a new
full-time job approving every trivial action.

## Delivery sequence and evidence

1. Finish the current integration and its actual release gates.
2. Select and make one live workflow authoritative end to end.
3. Introduce agent proposals and compare them with staff decisions.
4. Measure staff time per request, successful resolution, corrections,
   escalations, policy violations and family experience.
5. Expand autonomy by proven case type; then extend into subscriptions and
   engagement. Maintain repeatable evaluations and explicit stop/escalation paths.

No schedule, staffing replacement percentage or unattended-operation promise is
implied. Current sample-only workflows are not evidence of live readiness.

## Anti-over-polishing agreement

Call out over-polishing explicitly before proceeding when work is mostly a
cosmetic variation, repeated spacing/copy churn, another parallel component, or a
new screen without a demonstrated task need. Say what higher-value work it would
displace and recommend deferring it. The user retains the decision.

Keep investing where there is a concrete correctness, security, accessibility,
comprehension, consistency or task-completion benefit. Release regression fixes
are not cosmetic polish. Small design changes can be worthwhile when they remove
real friction; do not use this rule to dismiss usability problems.

Judge progress by work eliminated and operational trust gained, not screen count.

## Hosting, tenancy and selling

Agreed direction: December 7, 2026. This records what the code supports today and
the order we intend to sell in. It is not legal advice, and it claims no
certification we do not hold.

### Staying on Supabase

Selling the product does not change the database vendor. Supabase is Postgres and
the tenant columns are ordinary SQL. What changes is how many deployments exist.
Self-hosted Supabase, which runs the same schema unchanged, covers a customer that
demands a specific region or infrastructure. A dedicated instance covers growth
past shared compute. Neither is a migration away from Postgres.

### Three hosting models

| Model | Isolation | Cost to reach | When it is right |
| --- | --- | --- | --- |
| One deployment and one database per school | Physical: a school's records are in their own database | What exists today; provisioning is manual | Now. First schools, sold as an installed product with hosting billed |
| One deployment, many schools | Logical: enforced by RLS or by every query filtering on tenant | Request-scoped tenant everywhere, branding from settings, credentials per tenant, onboarding, and re-verifying every service-role call site | Only after per-school deployments genuinely hurt |
| The school supplies its own database | Physical, on their infrastructure | Configuration, plus support burden for their environment | A district that requires residency or its own infrastructure |

Decision: sell model 1. "Your school's records live in your own database, not
mixed with other schools" is true, verifiable and easy for a cautious
administrator to accept.

### Where the code stands

Verified in the repository on December 7, 2026:

- 105 migrations, `tenant_id` present in 92 of them, 56 tables created, row level
  security enabled in 32 migration files.
- 75 API route files authorize through `authorizeTenantRequest`, which verifies a
  membership against the tenant named in the request and has no fallback.
- 148 files use the service-role client, which bypasses RLS. In practice tenant
  isolation is enforced by application code remembering to filter.
- Branding is Headliner's: the name appears in 54 files, and one Cloudinary cloud
  name is written literally in 31 places across 8 files.
- Four older routes fall back to `CRM_TENANT_ID` when no tenant is supplied.
- Schools are created by SQL outside this repository. There is no create-school
  flow, no self-serve signup and no tenant switcher beyond the client-side picker
  in `lib/tenant.ts` that exists for demo tenants.

### Rules if schools ever share a database

Do not combine a shared database with application-only isolation. Two schools'
students in one schema, separated by 148 call sites each remembering a filter, is
one forgotten `tenant_id` away from a data breach. Model 2 requires row level
security covering every tenant-scoped table, or a schema per school, before it
holds real records.

Model 1 costs nothing extra to keep these doors open later: keep per-school
settings in `tenant_settings` as the brand voice and writing rules now do, and
move the branding literals behind settings rather than editing 54 files per new
school.

### Data processing

Two directions, and only one needs a lawyer:

- Schools sign with us. They are the controller and we are the processor. A
  district or public school will supply its own FERPA school-official language and
  possibly a state student-privacy addendum; a private school needs our terms plus
  a DPA schedule. One reusable document, drafted once.
- We accept our vendors' published DPAs and list them as subprocessors. Current
  set: Supabase, Vercel, Cloudinary, OpenAI, Anthropic, Google and Twilio.

AI is a subprocessor for personal data, not only for marketing copy. The insight,
contact-insight, draft-message and field-inference routes send contact and family
records to the model provider, so the DPA has to say that plainly.

Gmail sync is a gate rather than a formality: restricted Gmail scopes require
Google verification and a security assessment before organisations beyond ours use
the integration. If email sync is part of the offer, start that early.

### Before the first sale

1. One set of terms and one DPA, produced by a lawyer, reusable per customer.
2. Vendor DPAs accepted and stored; a public subprocessor list with change notice.
3. A written answer to "how is one school's data separated from another's", tested
   against the 148 service-role call sites rather than asserted.
4. Retention and deletion policy, a restore actually performed, and breach
   notification.

We are not SOC 2 certified and must not be described as such. A security
questionnaire will ask, and the honest answer is the one above: physical
separation per school, encryption in transit and at rest, membership-checked
access, and a named subprocessor list.

## Immediate AI integration direction — January 2, 2027

The native Agent's conversational interface and orchestration are on hold.
Preserve its existing work. The immediate milestone is an authenticated
ChatGPT connection to Odeon's real operational data, capable of unfamiliar
questions without a new question-specific handler. ChatGPT interprets natural
language and composes reusable read tools; Odeon remains the authority on
records, business rules and calculations.

Build the MCP capability boundary for multiple academies from day one:
explicit resource/academy grants, fresh active membership and role permissions,
tenant-scoped readers, attributable calls, and no default academy. Begin with
scheduling, attendance, staffing, enrollment and billing. Distinguish missing
data from zero; never blend historical Opus evidence into native figures.
Keep the existing physical-isolation release rule for other real schools until
database-wide tenant isolation has been proven.

Future actions require separate approval, a structured proposal, consequences,
human confirmation, current policy and revision checks, idempotency, and a
verified outcome. No autonomous actions or changes to production are authorized
by this direction. The integration contract and release gates live in
[odeon-mcp-read-only.md](odeon-mcp-read-only.md).

### MCP staging connection gate

The first external assistant transport remains ChatGPT, with the native Agent
on hold. The isolated OAuth rehearsal uses fictional schools, preconfigured
academy-bound clients, explicit user consent, short-lived opaque tokens,
fresh membership/role checks, grant revocation, durable audit and rate
limits. It is intentionally pinned to the staging database. A public
staging-only endpoint and two claimed synthetic identities are prerequisites
for a signed-in ChatGPT acceptance test. Production OAuth/provider review and
real-school access require separate approval.

The hosted staging OAuth rehearsal subsequently passed actual login, consent,
PKCE, refresh/revocation, cross-academy rejection, role discovery and direct
permission denial with temporary fictional identities. Enrollment reads returned
verified results. Calendar/attendance/staffing and billing correctly reported
unavailable because the staging source is incomplete; do not fake native data
or production readiness. ChatGPT app registration and full native-data
acceptance remain outstanding. All temporary identities and grants were removed.
