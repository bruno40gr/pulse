# Prototype inventory — what production still runs

December 4, 2026. Every object below is prototype code that a **production** screen or API
route still imports. Screen names link to the real page; file names link to the file. There are
26 such modules across 41 import lines.

**How to read the implication columns**

- **Migrate** = move the file into `lib/` or `components/`, keep the markup and behaviour
  byte-for-byte, repoint the imports. Users see no change. The cost is the import graph
  (circular imports, duplicated fetches), not design.
- **Sunset** = remove the surface. Users see it disappear, so this is a product decision and
  needs a replacement or an explicit loss you accept.

Owner classification, 4 Dec: what remains is **safe — it does not interfere with main, leave it.**
`setup-content`, scheduling policy, catalogue settings and administrative duties already moved
to `lib/`, the content studio moved to `components/content-studio`, and staff avatars were
reduced from two copies to one, which is why they are absent below.

## Two different things, and only three of them are screens

The list below mixes two classes, which makes small plumbing look like a big rewrite. Split:

**Whole screens still living in the prototype tree — 3.**

| Screen | Where production calls it from |
| --- | --- |
| `AcademyCalendar` (998) | `SchoolWeekCalendar.tsx` line 151 **returns** it: the calendar view is this component |
| `TeacherExperience` (291) | `TeacherDay.tsx` line 65 **returns** it: the teacher day is this component |
| `DemoWorkspace` (374) | `/odeon-demo`, `/odeon-demo/school-setup` and **real onboarding at `/school-setup`** |

These are core experiences, not demo scraps. Nothing about them is fictional; they simply live
in a folder named `beta-source`. The folder name is the whole problem — and moving them buys
nothing user-visible, which is why the calendar stays put by your call.

**Pieces inside screens that already live in `components/` — 23.**

The contact panel's eight files, `WorkflowEditor` inside the band wizard, `TeacherSchedule` and
`TeacherEditor` inside the staff profile, `PrototypeSmsConversation` inside the SMS composer, plus
the data/state modules those pieces import (`academy-family-preview` 571, `beta-academy-calendar`
204, `academy-makeup-preview` 200, the four workspace modules 193, `academy-workflow-drafts` 108,
`academy-explorer` 103). Every one of these is a move inside your own codebase: same markup, same
behaviour, no user-visible change.

## 1. Screens that run prototype code

### Calendar and teacher day — the demo workspace

| Click this | What you'll see |
| --- | --- |
| [/dashboard/calendar](https://app.headlinerma.com/dashboard/calendar) | Week/agenda calendar with filters, booking, lesson drawers |
| [/dashboard/teacher](https://app.headlinerma.com/dashboard/teacher) | One teacher's day |
| [/odeon-demo?screen=calendar](https://app.headlinerma.com/odeon-demo?screen=calendar) | The same thing as a fictional school (also the BETA link in the sidebar) |

| Object | Size | Imported by |
| --- | --- | --- |
| [`beta-source/app/odeon-demo/AcademyCalendar.tsx`](../beta-source/app/odeon-demo/AcademyCalendar.tsx) | 998 | [/dashboard/calendar](https://app.headlinerma.com/dashboard/calendar) |
| [`beta-source/app/odeon-demo/TeacherExperience.tsx`](../beta-source/app/odeon-demo/TeacherExperience.tsx) | 291 | [/dashboard/teacher](https://app.headlinerma.com/dashboard/teacher) |
| [`beta-source/lib/academy-workspace-storage.ts`](../beta-source/lib/academy-workspace-storage.ts) | 61 | both screens + 2 API routes |
| [`…/academy-workspace-writer.ts`](../beta-source/lib/academy-workspace-writer.ts) | 85 | both screens |
| [`…/academy-workspace-projection.ts`](../beta-source/lib/academy-workspace-projection.ts) | 31 | both screens |
| [`…/academy-workspace-initialization.ts`](../beta-source/lib/academy-workspace-initialization.ts) | 16 | both screens |
| [`…/academy-family-preview.ts`](../beta-source/lib/academy-family-preview.ts) | 571 | teacher-day API + types |
| [`…/academy-makeup-preview.ts`](../beta-source/lib/academy-makeup-preview.ts) | 200 | types only |
| [`…/beta-academy-calendar.ts`](../beta-source/lib/beta-academy-calendar.ts) | 204 | `CalendarOccurrence` type, 3 places |

**Your call: leave it in Beta.** Recorded. The consequence to know about is not visual —
[/dashboard/calendar](https://app.headlinerma.com/dashboard/calendar) is the demo component, so it can never be changed without touching the
demo, and it drags the four workspace modules and the two preview modules with it. Migrating
would mean extracting a 998-line component plus its state projection; there is no user-visible
payoff, so it stays.

Cheap pieces hiding in this group, if you ever want to shrink it:

- `beta-academy-calendar` (204) and `academy-makeup-preview` (200) are consumed as **types
  only** — moving them to `lib/` is a rename, no risk.
- The four workspace modules (193 lines total) are pure read/write helpers and could follow
  the same pattern as this morning's move.

### Staff profile

| Click this | What you'll see |
| --- | --- |
| [/dashboard/staff](https://app.headlinerma.com/dashboard/staff) → open a person | Staff profile with working pattern, availability, duties |

| Object | Size | Note |
| --- | --- | --- |
| [`beta-source/app/content-studio-prototype/school-setup/TeacherSchedule.tsx`](../beta-source/app/content-studio-prototype/school-setup/TeacherSchedule.tsx) | 104 | availability grid |
| [`…/TeacherEditor.tsx`](../beta-source/app/content-studio-prototype/school-setup/TeacherEditor.tsx) | 73 | per-teacher exceptions editor |

**Implication.** Migrate later with the calendar group: both editors are already built on
`lib/school-setup-content`, which moved this morning, so this is now a small extraction.
Sunsetting them would remove staff availability editing, which the school settings screen
depends on.

### Staff avatars — you said yes, and it turned out to be a bug

| Object | Size | Imported by |
| --- | --- | --- |
| [`lib/staff-avatars.ts`](../lib/staff-avatars.ts) | 51 | 7 production files (`getStaffAvatarUrl`) |
| [`beta-source/lib/staff-avatars.ts`](../beta-source/lib/staff-avatars.ts) | 51 | 2 API routes (`staffAliasGroups`) |

**Done.** Production already had its own copy in `lib/` — so the problem was not "bring it
into production", it was that **two copies existed** and had drifted: the `lib/` version was
missing `staffAliasGroups()`, which is why `staff/identity-map` and `academy/workspace/link`
still reached into Beta. Add a photo to one copy and the other silently disagrees.

Fixed by moving the missing export into `lib/staff-avatars.ts`, pointing both routes at it, and
leaving `beta-source/lib/staff-avatars.ts` as a re-export so the prototype screens keep
working. One photo table, one matcher.

Still open, and a decision rather than a move: the file serves fabricated portraits when
`NEXT_PUBLIC_SUPABASE_URL` is the old staging host. That branch is fixture scaffolding by its
own comment ("illustrative only, not the fictional users' identities"). Deleting it is a
behaviour change on staging, so it needs your word.

### The contact panel — busiest screen, most prototype parts

| Click this | What you'll see |
| --- | --- |
| [/dashboard/contacts](https://app.headlinerma.com/dashboard/contacts) → open anyone → **Account** | Profile header, family, subscriptions, contact details |
| … → **Edit Contact** | The inline editor for the account and its students |
| … → **SMS / Email** | The conversation composer |

| Object | Size | Role |
| --- | --- | --- |
| [`…/students/AccountProfileLayout.tsx`](../beta-source/app/content-studio-prototype/students/AccountProfileLayout.tsx) | 9 | two-column profile frame |
| [`…/students/AccountProfileToolbar.tsx`](../beta-source/app/content-studio-prototype/students/AccountProfileToolbar.tsx) | 10 | call / SMS / email / actions row |
| [`…/students/MetadataRow.tsx`](../beta-source/app/content-studio-prototype/students/MetadataRow.tsx) | 7 | member since / birthday row |
| [`…/students/SubscriptionCard.tsx`](../beta-source/app/content-studio-prototype/students/SubscriptionCard.tsx) | 22 | one lesson subscription |
| [`…/students/AccountEditor.tsx`](../beta-source/app/content-studio-prototype/students/AccountEditor.tsx) | 61 | the Edit Contact canvas |
| [`…/students/InlineWorkspaceContext.ts`](../beta-source/app/content-studio-prototype/students/InlineWorkspaceContext.ts) | 5 | tells the editor it is embedded |
| [`…/students/StudentWorkspace.module.css`](../beta-source/app/content-studio-prototype/students/StudentWorkspace.module.css) | 84 | panel content layout |
| [`…/students/StudentCommunication.tsx`](../beta-source/app/content-studio-prototype/students/StudentCommunication.tsx) | 131 | `CommunicationCanvas`, the SMS/email surface inside the panel |

**Implication.** This is where migrating pays off. Seven of the eight are tiny and have no
behaviour of their own; only `AccountEditor` (61) and `StudentCommunication` (131) carry real
logic. `LiveFamilyManagement` already left this tree today, so the pattern is proven on this
screen. Sunsetting is not really on the table — every one of these is part of the contact
profile you use daily.

### Bands

| Click this | What you'll see |
| --- | --- |
| [/dashboard/bands](https://app.headlinerma.com/dashboard/bands) → **Form a band** | The band creation wizard (steps, participants, review) |

| Object | Size | Note |
| --- | --- | --- |
| [`…/event-explorer/WorkflowEditor.tsx`](../beta-source/app/content-studio-prototype/event-explorer/WorkflowEditor.tsx) | 191 | shared workflow shell; events use it too |
| [`beta-source/lib/academy-workflow-drafts.ts`](../beta-source/lib/academy-workflow-drafts.ts) | 108 | draft shape + resume |
| [`beta-source/lib/academy-explorer.ts`](../beta-source/lib/academy-explorer.ts) | 103 | offering catalogue used by the wizard |

**Implication.** `WorkflowEditor` is genuinely shared with events, so it should move once,
not be forked. `lib/band-creation-draft.ts` already keeps a **type-only** import of
`WorkflowDraft`, so there is no runtime dependency on the prototype here — only a compile-time
one. Migrate as one job or leave the whole band wizard alone; splitting it would fork the
wizard.

### SMS composer

| Click this | What you'll see |
| --- | --- |
| [/dashboard/inbox](https://app.headlinerma.com/dashboard/inbox) → compose, [/dashboard](https://app.headlinerma.com/dashboard) → compose, contact panel → **SMS** | The SMS thread + composer |

| Object | Size | Note |
| --- | --- | --- |
| [`beta-source/components/inbox/PrototypeSmsConversation.tsx`](../beta-source/components/inbox/PrototypeSmsConversation.tsx) | 80 | rendered unconditionally by `components/campaigns/ComposePanel.tsx` (line 533) |

**Implication — worth flagging.** `ComposePanel` is imported by the inbox, the dashboard, the
contacts page, the staff page, the bulk composer and the card composer. So the SMS compose
surface everywhere in production is this prototype component. It is small (80 lines), which
makes migration cheap, but it is also the widest-reach item after the calendar.

### The sample school

| Click this | What you'll see |
| --- | --- |
| [/odeon-demo](https://app.headlinerma.com/odeon-demo) (the sidebar's yellow **BETA — Academy preview** links to `?screen=calendar`) | The fictional school workspace |
| [/school-setup](https://app.headlinerma.com/school-setup) (and [/dashboard/school-setup](https://app.headlinerma.com/dashboard/school-setup) redirects here) | School onboarding |

| Object | Size | Note |
| --- | --- | --- |
| [`beta-source/app/odeon-demo/DemoWorkspace.tsx`](../beta-source/app/odeon-demo/DemoWorkspace.tsx) | 374 | one workspace, two entry points (`account onboarding` prop) |

**Implication.** Two different jobs share one component: the sandbox and **real school
onboarding**. Onboarding is not a demo, so it cannot be sunset with the demo; if `/odeon-demo`
ever goes, `/school-setup` needs its own shell first.

## 2. Prototype routes still standing

| URL | What it is | Reachable? |
| --- | --- | --- |
| [/odeon-demo](https://app.headlinerma.com/odeon-demo) | Fictional school sandbox | Sidebar BETA link |
| [/school-setup](https://app.headlinerma.com/school-setup) | School onboarding | Yes — real feature |
| [/dashboard/website-content](https://app.headlinerma.com/dashboard/website-content) and `/[view]` | Content studio — **now `components/content-studio`** | Yes — real feature |
| [/dashboard/inbox/prototype](https://app.headlinerma.com/dashboard/inbox/prototype) | Inbox prototype | URL only, nothing links to it |
| [/content-studio-prototype](https://app.headlinerma.com/content-studio-prototype) | Content studio prototype root | URL only |
| [/content-studio-prototype/enrollment](https://app.headlinerma.com/content-studio-prototype/enrollment), `/navigation` | Prototype sub-screens | URL only |
| [/beta](https://app.headlinerma.com/beta) | Redirects to [/odeon-demo](https://app.headlinerma.com/odeon-demo) | Legacy entry point |

[/dashboard/website-content](https://app.headlinerma.com/dashboard/website-content) matters: the content studio is **already a production screen**,
which is why it no longer lives in the prototype tree. The screen is
`components/content-studio/ContentStudio.tsx`, the model is `lib/content-studio.ts`. The old
[/content-studio-prototype](https://app.headlinerma.com/content-studio-prototype) URL still
renders the same component, so that route is now only an alias — deleting it is a Tier 3
decision, not part of this move. Moving it changed no markup, no class names and no draft
storage key, so saved website drafts keep loading.

## 3. Dead files — three deleted, one was not dead

Checked every importer across `app`, `components`, `lib`, `beta-source` **and `scripts`**. That
last one matters: my first pass skipped it and wrongly called a test fixture dead.

| File | Lines | Verdict |
| --- | --- | --- |
| `components/staff/ConnectedStaffWorkProfile.tsx` | 42 | **Deleted.** Superseded by `StaffProfile.tsx` in `f6e75b94`, "staff profile as a page with tabs". |
| `beta-source/app/dashboard/staff/StaffWorkProfile.tsx` | 51 | **Deleted.** Only reachable through the file above. |
| `beta-source/app/content-studio-prototype/school-setup/ResourceBlocks.tsx` | 30 | **Deleted.** Nothing referenced it; its `CalendarFilter`/`CalendarBookingModal` imports stay in use elsewhere. |
| `beta-source/lib/academy-enrollment-hub-fixtures.ts` | 60 | **Kept.** `scripts/academy/beta-enrollment-drafts.test.cjs` loads it. Not dead. |

The staff work profile was checked properly rather than assumed. `StaffProfile.tsx` fetches the
same `/api/staff/work-settings` URL, saves hours, and assigns duties through
`adminResponsibilityIds`, so nothing was lost when the wrapper went: the feature moved into the
staff profile page. The delivery control note that says "leave to `ConnectedStaffWorkProfile`" is
a record of a November drill, not a live path.

### Two uncalled API routes — half of a feature, not leftovers

`app/api/staff/admin-duties` and `app/api/staff/identity-map` have no caller. They are **not**
dead weight, and both should stay. Correction to my earlier note that offered them for deletion.

**The duty flow, as built.** Creating the duties catalogue and selecting duties are two halves,
and only one half has a screen:

- **Selecting — wired.** `/dashboard/staff/[personId]` reads `setup.adminResponsibilities` from
  `/api/staff/work-settings`, renders a checkbox per active duty, and saves
  `adminResponsibilityIds` through the same route.
- **Creating — no UI.** `setupAreas` in `lib/school-setup-content.ts` is school, locations, plans,
  services, group types, event types, teachers, policies. No duties section. The onboarding
  teacher editor is rendered with `showAdminDuties={false}`. Nothing in `app/` or `components/`
  writes `adminResponsibilities`; the only implementation is `/api/staff/admin-duties`.

So the live symptom of the missing half is the staff profile's own empty state:
**"No admin duties are set up yet."**

**Before wiring a duties screen, confirm which store is authoritative.** `admin-duties` writes
`academy_workspaces.state.setup.adminResponsibilities` through `save_authorized_academy_workspace`.
`work-settings` reads `setup` through `operational_onboarding_gateway`, and
`save_staff_work_settings` validates chosen duties against the `operational_admin_assignments`
table. If those are not the same store, a duties editor would create duties the staff profile
cannot see. That is the one thing to prove first — not a UI problem.

**Why `identity-map` matters.** It is read-only: it reports `alreadyLinked`, `wouldLink` and
`needsYou` for teacher records that do not match a staff/instructor identity. `work-settings`
*refuses to save* with 409 "Saved teacher identities must be reconciled before adding staff work
settings" when that mismatch exists, and `identity-map` is the only code in the repo that can name
the mismatched teacher. With no screen calling it, that blocker is currently unactionable.

## 5. The administrative-time screens exist, on an unmerged branch

Owner: "I'm pretty sure we built an admin duty creator inside school onboarding." Correct. It is
not lost and not deleted — it has **never been on `main`**. `wip/working-tree-20261130` is `main`
plus one commit, `67eb03ab` "wip: preserve working tree left behind by interrupted sessions", and
that commit carries the whole feature: six files, ~452 lines.

| File | Lines | Role |
| --- | --- | --- |
| `beta-source/…/school-setup/AdministrativeTimeSettings.tsx` | 68 | **The duty catalogue creator.** Table of duties, Add, Delete, modal, dirty guard, discard confirm, saves via `saveAdministrativeDuties` |
| `components/staff/StaffAdministrativeTime.tsx` | 61 | Page shell: loads the catalogue from `/api/staff/admin-duties`, renders the editor, renders the assignment calendar |
| `components/calendar/OperationalAdminCalendar.tsx` | 163 | The other half: scheduling people onto those duties |
| `app/api/academy/admin-assignments/route.ts` | 57 | Assignment API |
| `lib/operational-admin.ts` | 56 | Assignment logic |
| `lib/use-school-navigation-guard.ts` | 47 | Unsaved-changes guard for the page |

**Where it was mounted.** Not in onboarding. `app/dashboard/staff/page.tsx` gained a page-header
button labelled **"Administrative time"**, shown when `canManageAdmin`, which swapped the staff list
for `StaffAdministrativeTime`. So it is a staff-section screen that lives in the `school-setup/`
folder — which is why it reads as onboarding.

**What is on `main` instead.** The selection half only: `/api/staff/work-settings`, the
`adminResponsibilityIds` column on staff settings, and the staff-profile checkboxes. The catalogue
API `/api/staff/admin-duties` **is** on main — orphaned, because its screen stayed on the branch.
That is exactly the "half a feature" above, now explained rather than mysterious.

**To restore it:** bring the six files across, re-mount the "Administrative time" entry point on
the staff page (that is the only visible change), and set `ENABLE_OPERATIONAL_ADMIN_ASSIGNMENTS=true`
alongside `ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS` — the route 404s without both.
The store question in section 3 still has to be answered first: `admin-duties` writes
`academy_workspaces`, `work-settings` reads through `operational_onboarding_gateway`.


## 4. Suggested order, and what is already done

1. **Content studio — done.** It was a product screen importing itself from a prototype folder;
   it now lives in `components/content-studio` with its model in `lib/content-studio`.
2. ~~**Move `staff-avatars` into `lib/`**~~ — **done.** It was already there; the real problem
   was a drifted second copy, now removed.
3. ~~**Delete the dead files**~~ — **done.** Three deleted; the fourth was a live test fixture.
4. **Move the contact panel group** — seven small files plus `AccountEditor` and
   `StudentCommunication`. Proven pattern, busiest screen, highest payoff.
5. **Leave the calendar and teacher day in Beta** — your call, recorded above. If the group is
   ever migrated, do the four workspace modules and the two type-only preview modules first;
   they are cheap and they are the reason the calendar feels entangled.
6. **Ask you again about the SMS composer and the sample school**, because both are used by
   real screens ([/dashboard/inbox](https://app.headlinerma.com/dashboard/inbox), [/school-setup](https://app.headlinerma.com/school-setup)) and neither can be sunset on its own.

Two things I would not do without you looking first: deleting the
[/content-studio-prototype](https://app.headlinerma.com/content-studio-prototype) route (it
still renders the live editor), and touching `ParentFamilyGroup` — the live family panel
stopped using it today, but prototype pages still render it.

Three API routes still import prototype code at runtime (`academy/teacher-day/student`,
`academy/workspace`, `academy/workspace/link`). That is why the ODE-41 title — "server code
stops importing a prototype" — is not yet true, even though the modules it named are moved.

