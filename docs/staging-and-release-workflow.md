# Staging and release workflow

## Standing decision — November 23, 2026 (Pacific)

Persistent staging is **optional, not a required development or release gate**.
Do not rebuild or populate it merely to satisfy a Preview checklist. Do not ask
the owner to debug fictional school workflows or supply credentials already held.
Staging is a purpose-specific safety tool, not a second product or a substitute
for the real school's workflows.

This restores the standing policy to the active checkout for discoverability.
The original full decision is preserved at
`fe41cf9:docs/staging-and-release-workflow.md`; it supersedes blanket staging and
manual Preview requirements in older handoffs.

## Default workflow

1. Work on the existing active release line; follow the branch/worktree rules.
2. Own local type, regression and browser validation. Synthetic checks are
   engineering evidence, not owner acceptance or production compatibility.
3. Verify real schema and relationships through an **enforced read-only**
   production connection. Use minimal/aggregate queries. A write-capable
   service-role key with a promise not to write is not enforced read-only access.
   Never copy customer records, identities or production credentials into tests.
4. Prepare a bounded release: exact changes, configuration/schema prerequisites,
   known limitations, application rollback and migration-specific recovery.
   Keep unfinished paths unavailable. A commit or push is not release acceptance.
5. Obtain explicit approval before production promotion, configuration changes,
   migrations or write tests. Continuing development does not authorize them.
6. After approved deployment, verify read-only behavior first. Write tests need
   approved records/actions, expected results and cleanup/recovery. Give the owner
   one concise handoff rather than a debugging checklist.

Use disposable local database rehearsals for high-risk database, auth, import or
billing questions. Do not connect unfinished Preview code to production with
write-capable keys. Do not alter staging infrastructure or deployment automation
without separate authorization.
