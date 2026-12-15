# Persistent brand sources (GitHub)

Status: **schema prepared, not applied; API and interface not built yet.** The existing
`/api/brand-settings/sources` remains a one-shot import (GitHub file, upload, paste,
website) and stores nothing but `tenant_settings.brand_source`.

## Approved direction

- GitHub App with repository-scoped, short-lived credentials; one installation association
  per tenant. No token, private key or PAT is stored in the database.
- Many documents per scope: `writing` and `visual identity`.
- Original clickable GitHub links, last synchronisation dates, manual **Sync**, review
  before applying, and conflict protection.

## Schema

`202612140001_brand_sources.sql` (prepared, not applied):

| Table | Purpose |
| --- | --- |
| `tenant_brand_sources` | One row per document: scope, provider, label, URL, parsed repo/ref/path, last applied hash, `checked_at`, `applied_at`, state, order |
| `tenant_brand_source_versions` | Fetched content awaiting review, with hash, status (`pending`, `applied`, `discarded`) and timestamps |
| `tenant_brand_source_installations` | Tenant → GitHub App installation, account login, repository selection |

All three are service-role only, RLS enabled, no access for `anon` or `authenticated`.
Limits mirror the product: 50,000 characters per document, 2,048-character URL, 100 sources
per tenant, 100 positions.

## Sync flow (to build)

1. `POST …/sources/:id/sync` — user initiated; the server mints an installation token,
   fetches the file (ETag/If-None-Match where available) and compares `content_sha256`.
2. Unchanged: update `checked_at` only and answer "no changes".
3. Changed: insert a `pending` version and return a block diff for review.
4. `POST …/versions/:id/apply` — writes the composed `brand_markdown` (writing) or the
   supported visual fields, stamps `applied_at`, updates `content_sha256`.
5. `POST …/versions/:id/discard` — keeps the source and its applied content untouched.

**Conflicts:** if `brand_markdown` changed since the last apply, applying is blocked and a
three-way diff (applied source, current manual edit, incoming) is shown. Nothing is
overwritten by a sync.

## Visual identity

Text cannot describe colours and fonts safely. Sync applies only a machine-readable
`brand.tokens.json` produced by the design-system repository (separate, reviewable change).
Fields Brand can store — colours, `extraColors`, palettes with roles/percentages,
expressive/serious/body faces, type roles, kerning, visual guidelines — are applied and
diffed. Tokens Brand cannot store (alpha colours, spacing/radius, page archetypes) are
reported as "not imported", never dropped silently.

## GitHub App configuration

Server environment: `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY` (or slug + client secret for
the installation callback), `GITHUB_APP_WEBHOOK_SECRET`. The installation callback stores
`installation_id` and the account login per tenant. Tokens are minted per request with a
short expiry and never logged.

## Not done yet

- API routes (`GET/POST` sources, `sync`, `apply`, `discard`).
- Source list, sync action and review interface in Brand.
- Installation callback and webhook handling.
- `brand.tokens.json` exporter in the design-system repository.

These are the next change set and need the migration applied to a staging database first.
