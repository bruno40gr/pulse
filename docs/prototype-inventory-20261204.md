# Prototype inventory — what production still runs

December 4, 2026. Every object below is prototype code that a **production** screen or API
route currently imports. Paths are absolute so you can open them; URLs are what you click.

**How to read the implication columns**

- **Migrate** = move the file into `lib/` or `components/`, keep the markup and behaviour
  byte-for-byte, repoint the imports. Users see no change. The cost is the import graph
  (circular imports, duplicated fetches), not design.
- **Sunset** = remove the surface. Users see it disappear, so this is a product decision and
  needs a replacement or an explicit loss you accept.

Nothing here has been changed. `setup-content`, scheduling policy, catalogue settings and
administrative duties already moved to `lib/` earlier today, which is why they are absent.

## 1. Screens that run prototype code

### Calendar and teacher day — the demo workspace

| Click this | What you'll see |
| --- | --- |
| `/dashboard/calendar` | Week/agenda calendar with filters, booking, lesson drawers |
| `/dashboard/teacher` | One teacher's day |
| `/odeon-demo?screen=calendar` | The same thing as a fictional school (also the BETA link in the sidebar) |

| Object | Size | Imported by |
| --- | --- | --- |
| [`beta-source/app/odeon-demo/AcademyCalendar.tsx`](/Users/brunowong/pulse/beta-source/app/odeon-demo/AcademyCalendar.tsx) | 998 | `/dashboard/calendar` |
| [`beta-source/app/odeon-demo/TeacherExperience.tsx`](/Users/brunowong/pulse/beta-source/app/odeon-demo/TeacherExperience.tsx) | 291 | `/dashboard/teacher` |
| [`beta-source/lib/academy-workspace-storage.ts`](/Users/brunowong/pulse/beta-source/lib/academy-workspace-storage.ts) | 61 | both screens + 2 API routes |
| [`…/academy-workspace-writer.ts`](/Users/brunowong/pulse/beta-source/lib/academy-workspace-writer.ts) | 85 | both screens |
| [`…/academy-workspace-projection.ts`](/Users/brunowong/pulse/beta-source/lib/academy-workspace-projection.ts) | 31 | both screens |
| [`…/academy-workspace-initialization.ts`](/Users/brunowong/pulse/beta-source/lib/academy-workspace-initialization.ts) | 16 | both screens |
| [`…/academy-family-preview.ts`](/Users/brunowong/pulse/beta-source/lib/academy-family-preview.ts) | 571 | teacher-day API + types |
| [`…/academy-makeup-preview.ts`](/Users/brunowong/pulse/beta-source/lib/academy-makeup-preview.ts) | 200 | types only |
| [`…/beta-academy-calendar.ts`](/Users/brunowong/pulse/beta-source/lib/beta-academy-calendar.ts) | 204 | `CalendarOccurrence` type, 3 places |

**Your call: leave it in Beta.** Recorded. The consequence to know about is not visual —
`/dashboard/calendar` is the demo component, so it can never be changed without touching the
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
| `/dashboard/staff` → open a person | Staff profile with working pattern, availability, duties |

| Object | Size | Note |
| --- | --- | --- |
| [`beta-source/app/content-studio-prototype/school-setup/TeacherSchedule.tsx`](/Users/brunowong/pulse/beta-source/app/content-studio-prototype/school-setup/TeacherSchedule.tsx) | 104 | availability grid |
| [`…/TeacherEditor.tsx`](/Users/brunowong/pulse/beta-source/app/content-studio-prototype/school-setup/TeacherEditor.tsx) | 73 | per-teacher exceptions editor |

**Implication.** Migrate later with the calendar group: both editors are already built on
`lib/school-setup-content`, which moved this morning, so this is now a small extraction.
Sunsetting them would remove staff availability editing, which the school settings screen
depends on.

### Staff avatars — you said yes, and it turned out to be a bug

| Object | Size | Imported by |
| --- | --- | --- |
| [`lib/staff-avatars.ts`](/Users/brunowong/pulse/lib/staff-avatars.ts) | 51 | 7 production files (`getStaffAvatarUrl`) |
| [`beta-source/lib/staff-avatars.ts`](/Users/brunowong/pulse/beta-source/lib/staff-avatars.ts) | 51 | 2 API routes (`staffAliasGroups`) |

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
| `/dashboard/contacts` → open anyone → **Account** | Profile header, family, subscriptions, contact details |
| … → **Edit Contact** | The inline editor for the account and its students |
| … → **SMS / Email** | The conversation composer |

| Object | Size | Role |
| --- | --- | --- |
| [`…/students/AccountProfileLayout.tsx`](/Users/brunowong/pulse/beta-source/app/content-studio-prototype/students/AccountProfileLayout.tsx) | 9 | two-column profile frame |
| [`…/students/AccountProfileToolbar.tsx`](/Users/brunowong/pulse/beta-source/app/content-studio-prototype/students/AccountProfileToolbar.tsx) | 10 | call / SMS / email / actions row |
| [`…/students/MetadataRow.tsx`](/Users/brunowong/pulse/beta-source/app/content-studio-prototype/students/MetadataRow.tsx) | 7 | member since / birthday row |
| [`…/students/SubscriptionCard.tsx`](/Users/brunowong/pulse/beta-source/app/content-studio-prototype/students/SubscriptionCard.tsx) | 22 | one lesson subscription |
| [`…/students/AccountEditor.tsx`](/Users/brunowong/pulse/beta-source/app/content-studio-prototype/students/AccountEditor.tsx) | 61 | the Edit Contact canvas |
| [`…/students/InlineWorkspaceContext.ts`](/Users/brunowong/pulse/beta-source/app/content-studio-prototype/students/InlineWorkspaceContext.ts) | 5 | tells the editor it is embedded |
| [`…/students/StudentWorkspace.module.css`](/Users/brunowong/pulse/beta-source/app/content-studio-prototype/students/StudentWorkspace.module.css) | 84 | panel content layout |
| [`…/students/StudentCommunication.tsx`](/Users/brunowong/pulse/beta-source/app/content-studio-prototype/students/StudentCommunication.tsx) | 131 | `CommunicationCanvas`, the SMS/email surface inside the panel |

**Implication.** This is where migrating pays off. Seven of the eight are tiny and have no
behaviour of their own; only `AccountEditor` (61) and `StudentCommunication` (131) carry real
logic. `LiveFamilyManagement` already left this tree today, so the pattern is proven on this
screen. Sunsetting is not really on the table — every one of these is part of the contact
profile you use daily.

### Bands

| Click this | What you'll see |
| --- | --- |
| `/dashboard/bands` → **Form a band** | The band creation wizard (steps, participants, review) |

| Object | Size | Note |
| --- | --- | --- |
| [`…/event-explorer/WorkflowEditor.tsx`](/Users/brunowong/pulse/beta-source/app/content-studio-prototype/event-explorer/WorkflowEditor.tsx) | 191 | shared workflow shell; events use it too |
| [`beta-source/lib/academy-workflow-drafts.ts`](/Users/brunowong/pulse/beta-source/lib/academy-workflow-drafts.ts) | 108 | draft shape + resume |
| [`beta-source/lib/academy-explorer.ts`](/Users/brunowong/pulse/beta-source/lib/academy-explorer.ts) | 103 | offering catalogue used by the wizard |

**Implication.** `WorkflowEditor` is genuinely shared with events, so it should move once,
not be forked. `lib/band-creation-draft.ts` already keeps a **type-only** import of
`WorkflowDraft`, so there is no runtime dependency on the prototype here — only a compile-time
one. Migrate as one job or leave the whole band wizard alone; splitting it would fork the
wizard.

### SMS composer

| Click this | What you'll see |
| --- | --- |
| `/dashboard/inbox` → compose, `/dashboard` → compose, contact panel → **SMS** | The SMS thread + composer |

| Object | Size | Note |
| --- | --- | --- |
| [`beta-source/components/inbox/PrototypeSmsConversation.tsx`](/Users/brunowong/pulse/beta-source/components/inbox/PrototypeSmsConversation.tsx) | 80 | rendered unconditionally by `components/campaigns/ComposePanel.tsx` (line 533) |

**Implication — worth flagging.** `ComposePanel` is imported by the inbox, the dashboard, the
contacts page, the staff page, the bulk composer and the card composer. So the SMS compose
surface everywhere in production is this prototype component. It is small (80 lines), which
makes migration cheap, but it is also the widest-reach item after the calendar.

### The sample school

| Click this | What you'll see |
| --- | --- |
| `/odeon-demo` (the sidebar's yellow **BETA — Academy preview** links to `?screen=calendar`) | The fictional school workspace |
| `/school-setup` (and `/dashboard/school-setup` redirects here) | School onboarding |

| Object | Size | Note |
| --- | --- | --- |
| [`beta-source/app/odeon-demo/DemoWorkspace.tsx`](/Users/brunowong/pulse/beta-source/app/odeon-demo/DemoWorkspace.tsx) | 374 | one workspace, two entry points (`account onboarding` prop) |

**Implication.** Two different jobs share one component: the sandbox and **real school
onboarding**. Onboarding is not a demo, so it cannot be sunset with the demo; if `/odeon-demo`
ever goes, `/school-setup` needs its own shell first.

## 2. Prototype routes still standing

| URL | What it is | Reachable? |
| --- | --- | --- |
| `/odeon-demo` | Fictional school sandbox | Sidebar BETA link |
| `/school-setup` | School onboarding | Yes — real feature |
| `/dashboard/website-content` and `/[view]` | Content studio — **renders `app/content-studio-prototype/ContentStudio`** | Yes — real feature |
| `/dashboard/inbox/prototype` | Inbox prototype | URL only, nothing links to it |
| `/content-studio-prototype` | Content studio prototype root | URL only |
| `/content-studio-prototype/enrollment`, `/navigation` | Prototype sub-screens | URL only |
| `/beta` | Redirects to `/odeon-demo` | Legacy entry point |

`/dashboard/website-content` matters: the content studio is **already a production screen**,
so `app/content-studio-prototype/*` is not spare material sitting in a corner. Whatever ships
there is what the school uses to publish its website.

## 3. Already dead — safe to delete, nothing imports them

These are the "some of those should already be gone" you suspected. I checked every importer
across `app`, `components`, `lib` and `beta-source`:

| File | Lines | Why it's dead |
| --- | --- | --- |
| [`components/staff/ConnectedStaffWorkProfile.tsx`](/Users/brunowong/pulse/components/staff/ConnectedStaffWorkProfile.tsx) | 42 | nothing imports it |
| [`beta-source/app/dashboard/staff/StaffWorkProfile.tsx`](/Users/brunowong/pulse/beta-source/app/dashboard/staff/StaffWorkProfile.tsx) | 51 | only used by the file above |
| [`beta-source/app/content-studio-prototype/school-setup/ResourceBlocks.tsx`](/Users/brunowong/pulse/beta-source/app/content-studio-prototype/school-setup/ResourceBlocks.tsx) | 30 | no reference anywhere |
| [`beta-source/lib/academy-enrollment-hub-fixtures.ts`](/Users/brunowong/pulse/beta-source/lib/academy-enrollment-hub-fixtures.ts) | 60 | no reference anywhere |

Deleting these four removes one of the 27 production imports and 183 lines, with no visible
change. Worth confirming first that the staff work profile really was superseded — if
something was meant to open it and doesn't, that is a bug, not dead code.

## 4. Suggested order, with your two calls recorded

1. **Delete the four dead files** — no user impact, one import gone.
2. ~~**Move `staff-avatars` into `lib/`**~~ — **done.** It was already there; the real problem
   was a drifted second copy, now removed.
3. **Move the contact panel group** — seven small files plus `AccountEditor` and
   `StudentCommunication`. Proven pattern, busiest screen, highest payoff.
4. **Leave the calendar and teacher day in Beta** — your call, recorded above. If the group is
   ever migrated, do the four workspace modules and the two type-only preview modules first;
   they are cheap and they are the reason the calendar feels entangled.
5. **Ask you again about the SMS composer and the sample school**, because both are used by
   real screens (`/dashboard/inbox`, `/school-setup`) and neither can be sunset on its own.

Two things I would not do without you looking first: deleting anything under
`app/content-studio-prototype/*` (the website editor is live), and touching
`ParentFamilyGroup` — the live family panel stopped using it today, but prototype pages still
render it.

