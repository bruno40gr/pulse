# BandOS page flow — 11 December 2026

## What changed

- A band now opens as a full-page workspace in BandOS instead of a slide panel.
  The page uses the Events flow: `PageHeader` breadcrumbs (`BandOS / band name`),
  the band name as the h1, page-level tabs (Details, Members, Notes, Scheduling,
  Curriculum, Communications), a continuous canvas and the existing section cards.
- Communications for bands reuses the Events composition: `GroupedList` with a
  reserved results slot, the solid teal `TableContextActionBar` overlaying Select
  all band members, per-row SMS/email icon buttons, and the in-place composer.
- Member row menus now offer Send SMS and Send email, opening the same composer
  for that person and switching to Communications.
- Composing adds a third breadcrumb level (`BandOS / band / Compose message`),
  hides the tabs, and retains the draft. Browser Back, the band breadcrumb and
  Back to recipients all return to the recipient list.
- The Contacts quick view is unchanged: `BandSlidePanel` was not modified, so the
  panel path still exists where it is used today.

## Deliberate consequences to review

- The band Communications tab now offers individual delivery only, matching
  Events. The previous channel selector, Email delivery selector and its notices
  are no longer shown in this tab. Shared CC/BCC email remains available from
  Contacts. Keep this or restore the shared-email choice in the band tab — this is
  an owner decision, not an implementation detail.
- The panel's top Send SMS / Send email buttons are replaced by the tab's
  selection bar and the page header's Edit band action.

## Verification

- Security suite: 1,703 passed; `/tmp/bandos-suite.log`.
- TypeScript and scoped ESLint: exit 0, no warnings; `/tmp/bandos-types.log`,
  `/tmp/bandos-lint.log`.
- BandOS browser regression passed at 1440 and 390 against an isolated loopback
  host: single saved draft listing, draft save/resume, roster of five, instrument
  save/reload, Escape, no horizontal overflow, page breadcrumbs, the row messaging
  shortcut into the composer, and the in-place selection bar with a still row.
  Log: `/tmp/bandos-browser.log`; screenshots `/tmp/band-roster-*.png` and
  `/tmp/band-communications-*.png`.
- The crash found while wiring this is fixed: an incomplete recipient response now
  shows the existing "Could not load recipients" notice instead of white-screening
  the composer.
- The review host is a loopback copy at `/tmp/pulse-bandos-review` (port 3299) with
  a local-only middleware bypass. Its sidebar shows "Unable to verify signed-in
  user" because the synthetic fixture does not stub the identity endpoint; that is
  a review-host artifact, not a product change.

## Open

- Owner visual acceptance of the band page flow.
- Whether the band tab should keep shared CC/BCC email alongside individual
  delivery.
- No deployment, production writes or messages were sent.
