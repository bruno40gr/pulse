# Linear blocks

One convention for how tickets are titled, routed and referenced. Agreed
2026-12-05, after the Odeon backlog was reorganised out of outcome-named
projects into domain blocks.

The board is the source of what is being worked on. This document is the source
of how it is arranged, so a session with no prior context can still add a ticket
that lands in the right place.

## Blocks

A block is a short, stable domain name someone can scan in one word. A block is
never a sentence or a benefit statement: `Billing` is a block, "Money that
reconciles" is a tagline that tells you nothing about where a ticket goes.

| Block | Owns |
| --- | --- |
| `Contacts` | Families, people, account holders, the contact table and its performance |
| `Calendar` | What a teacher sees: their day, their lessons, cover and attendance |
| `Scheduling` | Moving work around: reschedule, cancel, credits, rooms, rehearsal |
| `Billing` | Charges, invoices, plans, deposits, refunds |
| `Reporting` | Read-only school-wide reports, comparisons, reconciliation, exports and forecasts. Source blocks own records, policies and actions. |
| `Onboarding` | School setup and enrolment, including public signup |
| `Communications` | The inbox, approvals, follow-ups, messages to families |
| `Integrations` | Import, connectors, MCP surfaces |
| `Platform` | Architecture, audit, accuracy, performance, test health, tech debt |
| `Vision` | Ideas, not work — see below |

`Subscriptions` remains a named direction. Create its project with its first live ticket.

Odeon's original top-level project holds completed history only.

## Rules

1. **Titles start with the block.** `[Contacts] Open any family in under a second`.
2. **The prefix is routing, not decoration.** The prefix must equal the issue's
   project. If a title's prefix disagrees with its project, that is a defect to
   fix in the pass that touches the ticket. Read the titles, know the routing,
   open nothing.
3. **Every mention carries the block.** Write `Contacts › ODE-39`, never a bare
   `ODE-39` — in titles, descriptions, acceptance criteria, notes, comments,
   commit messages and conversation. A bare ID dies the moment a board is
   reorganised; the prefix keeps old references readable. Use `›`, never `v`:
   `Scheduling v ODE-52` reads as "versus" in a ticket about a merge.
4. **Blocks are created with their first real ticket**, never speculatively. An
   empty block is the same problem as an empty project: it looks like structure
   and holds nothing.
5. **Renames are atomic.** Renaming a block means renaming the project *and*
   rewriting every `[Old]` title in the same pass. Half a rename is worse than
   none.
6. **Retire deliberately.** When a block's work ships and nothing routes to it,
   move its issues to history, delete the project, and record the prefix in the
   closing comment so older mentions still parse.
7. **Bugs carry no project** unless launch-blocking; they take the `Bug` label.
   Minutia (under four hours) takes `Chore` or `Polish` and stays out of delivery
   blocks.
8. **Create a new block when capability appears.** A feature area, released
   capability or newly uncovered domain that fits nothing creates its project and
   label together, in the same pass as the issues.

## Altitude

- **Big rock** — multi-day or multi-week: a parent issue or a project, with its
  deliverables nested underneath. The parent carries the outcome; children carry
  the deliverable or the blocker.
- **Minutia** — under four hours: a sub-issue of its parent.

Never leave a big rock and a CSS tweak at the same level. If you cannot tell
which one a ticket is, it is probably a child that has not found its parent.

## Ticket body

Every delivery ticket uses three sections, in this order:

```
### Job to Be Done

> **When** [situation], **I want to** [motivation], **so I can** [outcome].

### Acceptance Criteria

- [ ] <testable, binary condition>

### Notes / Migrated Context

- <links, migrations, commits, flags, dependencies, out of scope>
```

Notes must not lose what makes the ticket executable: file paths, migration
filenames, commit hashes, feature flags, function and gateway names,
out-of-scope statements and owner decisions. A rewrite that reads beautifully and
drops the migration name costs the next person a day of rediscovery.

Rewrite the ticket, never the history. Done and Canceled tickets keep their
original titles and states.

## Vision

`Project: Vision`, label `Idea`, priority 0, no parent, no estimate.

- Body: Job to Be Done, then *Why it might matter*, *Block it would become*, and
  *Source* citing the document it came from. No acceptance criteria — a ticket
  with criteria is pretending to be committed work.
- Never scheduled, never blocks anything, never sits in a delivery block.
- An idea graduates by being rewritten as a normal ticket in the block that would
  own it, inheriting the `Source` line; the Vision ticket then closes with
  `Promoted to Scheduling › ODE-30`.

## Owner decisions

A ticket whose only remainder is a decision is not work. Record the decision as
a comment on the ticket it resolves (`Owner decision, <date>: <decision>`), then
close it. Do not leave decision-shaped tickets open and do not open a ticket to
hold a decision.

## Where this is enforced

- Linear: the top-level project description carries the block list and prefix
  rule, so the convention sits next to the issues it governs.
- Skill: `~/.agents/skills/linear-reorg/SKILL.md` holds the full procedure,
  including the audit, preview-table and verification steps.
