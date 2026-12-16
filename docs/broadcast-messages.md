# Broadcast messages

Status: **implemented behind `ENABLE_SMS_BROADCASTS` and reviewed locally.** The
owner reviewed the desktop row, detail and a two-contact campaign; the mobile pin
and recipients table were rechecked at 390 and now fit without page overflow.
Production enablement is the remaining step. Not reachable in an environment
until the flag is set.
Mockup: `/dashboard/design/broadcast-message` (linked from Design System).

## What it is

One message sent to a chosen set of contacts, with the replies gathered in one
place. The message is the identity: the row in Communications is the broadcast,
described by its own text. It is never titled with a band or group name, because
the same thing covers a rehearsal cancellation, a teacher absence for five
students, or a last-minute change to a class.

## Owner decisions

- Identity is the message, not a named group. No band name, no naming step.
- One row per broadcast. The pinned bubble in the broadcast view is that
  message, so "what started this" is unambiguous by construction.
- Cohorts (the band roster and later others) are a recipient shortcut in the
  picker. A cohort name does not title the row.
- Row → contact → the existing 1:1 conversation with the existing composer.
  Back returns to the broadcast, not the top of Communications.
- List icon: `Users`, a group of people. Not a megaphone.

## What can and cannot be known

- **Delivered:** yes. Twilio reports delivered, undelivered and failed per
  recipient, which is what "Not delivered" is.
- **Replied:** yes. An inbound message exists, or the row stays blank. No reply
  shows nothing, not a zero.
- **Unread:** yes, but it means the reply has not been opened in Odeon. It does
  not mean the parent read it.
- **Seen:** not possible. SMS and MMS have no read receipts; Twilio's `read`
  status applies to channels that support it (WhatsApp, RCS).
- The app already separates two states: `unread` (reply not opened) and
  `unattended` (awaiting your reply) in `conversationAttention`. Use that
  vocabulary; do not invent a third meaning for "unread".

## Reuse

- Communications list: the existing table (name, last contact). A broadcast row
  adds the `Users` icon and uses the message's first line as its label, with
  "N contacts" beneath.
- Broadcast view: one pinned bubble rendered by `PrototypeSmsConversation` with
  `hideReplyBar`, then the contacts table with name, state and last reply.
- Contact view: the existing thread, composer and phone preview.

## It is a campaign

Every broadcast already exists in the data as a campaign with one message row per
recipient (`ComposePanel` creates the campaign, `/api/campaigns/{id}/send` writes
the rows). The broadcast view is that campaign's reply view narrowed to one send.
So this shape needs no groups table: the only new convenience is saved cohorts for
picking recipients, and the band roster already provides one.

Decided (owner): a broadcast also appears under Campaigns. It is the **same
record**, not a copy — the Campaigns card, the Communications row and each
contact's thread are three views of one send. Opening from either place leads to
the same recipients and replies, and sending never creates two records.

## Presentation rules

- Every view is a page: `PageContainer` owns the inset and full width (no fixed
  max-width), `PageHeader` owns the h1, the back chevron to its left, and the
  right-hand meta slot. The same components the Communications page uses.
- The broadcast view's h1 is **Message to N contacts** — the count is the identity,
  not the message text, which would break the heading slot at any real length. The
  blue bubble below is the message, with its own timestamp and delivery line.
- Workspaces fill the width and the height by **measurement**, not a guess:
  `window.innerHeight - container.getBoundingClientRect().top - inset`, the same
  calculation the inbox uses. A hardcoded `calc(100dvh - 160px)` leaves dead space
  at the bottom of the page.
- One container per surface. The workspace is a single `SurfacePanel padding="0"`;
  the recipients table inside it is flattened (`border: none, borderRadius: 0`,
  as the band roster table already does) and separated by a
  `colors.borderLight` divider. No card inside a card, no double border.
- The contact view's h1 is the person, with the routed number and channel in the
  right slot. Back returns to the message.
- In the list every row reads the same way: icon, bold `PersonName`, muted meta.
  A broadcast row uses the `Users` icon with **Message to N contacts** as its name
  and the message in quotes as its meta, truncated to one line.
- Selected recipient labels sit above the recipient results table. The verified
  recipient list is the composer's recipient summary; do not repeat an
  **N recipients** line above it.
- Contacts stay represented by the broadcast row while the conversation has no
  gap over 24 hours. Both their replies and our replies reset the window. A
  message after a longer gap, any email history or a saved draft restores the
  contact's own row; silence alone does not create one.

### Reply-window correction — local, not deployed

The reply summary must follow that same continuous 24-hour window. Both inbound
and outbound messages extend it. A longer gap or a newer campaign ends the old
campaign's attribution permanently; later unrelated inbound messages neither
increase its awaiting count nor move its last-contact date. The original send
remains available in history. SMS cannot establish a reply's topic; this is a
time-and-destination rule, not content classification.

Enforced read-only production investigation found that the September 29, 2026
send has 70 stored outbound rows and 58 distinct destinations. Its three later
inbounds (December 1, 7 and 16) all fall after the documented window closed.
`smsBroadcasts` previously attributed every later inbound to the old send,
without any cutoff. The local correction excludes all three. No messages or
campaign records were edited. Tests cover the exact 24-hour boundary,
both-direction continuation, permanent closure and newer-campaign isolation.
Production verification remains pending release approval.

Across all three multi-destination SMS campaigns, two campaigns have seven
out-of-window reply attributions under the previous calculation. This is a
shared derivation correction, not a one-campaign data cleanup.

## Build status

Both phases are implemented behind the flag. The local flag is off; production
enablement and authenticated acceptance are the remaining steps.

**Access.** Owner/Admin only, enforced server-side in the route with
`requireAccountAdministrator`, after the `communicationsRead` check and before any
message is read. `communications.read` is deliberately not enough: a broadcast
reveals who was messaged and who has not replied. This is a route decision, not a
hidden row.

**Phase 1 — derivation.**

- `lib/inbox-broadcasts.ts` derives one broadcast per multi-recipient campaign:
  send time, per-destination delivery, replies, awaiting-reply count, and a
  `personalised` flag when per-recipient copy differs.
- `GET /api/inbox/broadcasts` returns 404 unless `ENABLE_SMS_BROADCASTS=enabled`.
- `scripts/security/inbox-broadcasts.test.cjs` — 8 tests.

**Phase 2 — the existing surface.**

- The row is added to the contact list already rendered by `RichDataTable` in
  `components/inbox/Conversations.tsx`: same columns, same sort, same search and
  date filters, same table preferences. No second list and no new panel.
- The detail replaces the list area in the same workspace: the shared
  `PageHeader` (title = `Message to N contacts`, back to Communications), one
  `SurfacePanel padding="0"` measured to the viewport, the pinned message from
  `PrototypeSmsConversation` with `hideReplyBar`, and the real
  `ResponsiveDataTable` (flattened) for recipients. The recipients table uses
  fluid columns with a fixed Status and Last reply width, so it fits at 390.
- The detail is a workspace history entry. Selecting a recipient pushes the
  existing contact view on top of it; the contact's Back control reads **Back to
  message** and returns to the broadcast, including browser Back. The detail's
  own Back returns to Communications.
- A Campaigns reply link uses `/dashboard/inbox?broadcast={campaignId}` and
  opens the same broadcast record. The one-time link is not re-opened after the
  reader closes it.
- Selecting a recipient opens that contact's existing thread, where replying
  already works. Nothing new sends a message.
- **Legacy campaigns.** Older sends stored no `contact_id` on the message row, so a
  recipient is resolved by id first and then by normalized phone
  (`resolveBroadcastRecipient`). A destination that still matches nobody is shown
  as a number marked "no thread" rather than as a row that opens nothing.
- The pinned message does not scroll to the end (`scrollToEnd={false}`) and the
  pane sizes to its content up to a maximum, so the first line is never clipped on
  a narrow screen.
- **A failure is not an empty result.** A response other than 404 or 403 keeps
  the last good list and shows an error notice with a retry; only the 404 that
  means "flag off" and the 403 that means "not permitted" are silent. The error
  action is **Try again**.
- States: the table keeps its existing loading skeleton; an empty result shows the
  existing "No communications match your filters."; a broadcast with no recipients
  shows "No recipients."; a failed read returns 503 with no message text or
  numbers.
- Tests: `scripts/security/conversation-broadcast-view.test.cjs` (9),
  `scripts/security/inbox-broadcasts-route.test.cjs` (4 — 404 with the flag off
  and no queries, 403 for a member who can read communications, owner payload,
  and a failure body free of message text and phone numbers).

**Verified:** the visible surface was reviewed at 1440 and 390 in the local
harness, including the silent 403, the 503/error retry, the Campaigns deep link,
recipient → Back to the message, browser Back, and the mobile recipients table.
Authenticated production review and owner acceptance remain pending. The suite
is not green — see ODE-25 for three pre-existing `school-setup` failures across
three files that this work does not touch.

## Screenshot review

`scripts/security/broadcast-review-browser.cjs` renders the real Communications
surface through a harness page with every `/api/**` call intercepted. It checks
the list, detail, silent 403, real 503 error/retry, Campaigns deep link,
recipient → Back to message, browser Back, and mobile overflow at 1440 and 390.

```
PLAYWRIGHT_MODULE=/absolute/path/to/playwright \
BROADCAST_REVIEW_URL=http://127.0.0.1:3000/temporary-broadcast-review \
node scripts/security/broadcast-review-browser.cjs
```

It expects a harness route that renders `<IdentityProvider><Conversations /></IdentityProvider>`
outside the dashboard layout; the route is not committed because it must stay
unauthenticated to be automatable.

What the reviews changed in the code:

- **First recipient row was hidden on mobile.** `ResponsiveDataTable` offsets its
  sticky header by 56px on narrow screens for the dashboard header, which does not
  exist inside this pane. The recipients table passes `stickyHeaderOffset={0}`.
- **The pinned pane kept ~90px of dead space.** The shared thread's history had a
  hard `minHeight: 180`; it is now a `historyMinHeight` prop (default unchanged,
  `0` for the pinned message) so the pane sizes to the message.
- **The quoted message wrapped to four lines on mobile.** It is still a single
  truncated line in the list, as agreed.
- **The recipients table clipped “Last reply” at 390.** It now uses a fluid
  contact column plus fixed Status and Last reply columns, and the unmatched
  destination is formatted as a phone number.
- **A teacher got an error banner.** 403 is now treated as “not permitted to see
  broadcasts,” like the 404 that means “flag off.”
- **Back skipped the message.** The detail is now a workspace history entry, so a
  recipient's Back returns to the broadcast and browser Back works too.

Screenshots from the final run: `/tmp/pulse-broadcast-{1440,390}-{list,detail,detail-return}.png`,
`/tmp/pulse-broadcast-1440-{denied,error,deep-link}.png`.

**Constraint for future edits to `Conversations.tsx`.** Existing tests slice the
file by string: `conversation-sms-polling.test.cjs` reads from `const loadSms =`
to the next `useEffect(() => { if (!tenantId) return`, and
`conversation-display.test.cjs` reads the list section up to the first
`columns={[`. New code must stay outside those windows — the broadcasts effect sits
after the poller effects, and the recipient columns are a `recipientColumns`
variable for that reason. My first attempt ignored this and broke both tests.

## Band panel

The panel is not affected by this shape. Its Communications tab keeps the existing
channel selector, member checklist and composer, and its
"each recipient gets a separate SMS" notice stays true.

- Recommended: leave it alone for now. A broadcast is a Communications row; the
  panel already has a working way to message the band.
- If the panel should surface past messages, the honest option is a short
  "Recent messages" list that **navigates** to the broadcast in Communications.
  Opening the broadcast inside the panel would nest a workspace in a drawer, and
  the row's own view is a page.
- Decided (owner): sending from the band panel keeps creating the same
  **Message to N contacts** row. One rule everywhere — any text sent to several
  contacts appears in Communications as its own row, with the replies under it.

## Email, same convention

Proposed (owner lean, not built): multi-recipient email gets its own row under the
same pattern, labelled by channel — **Message to 5 contacts** for a text,
**Email to 5 contacts** for mail — with the subject where the SMS row quotes the
message.

What each channel records today is why email costs more:

- **SMS:** one `messages` row per recipient with body, status and error. The row
  and its reply state are a local query.
- **Individual bulk email:** one `organisation_email_deliveries` row per
  destination with status (`sending`, `sent`, `failed`, `unknown`), but **no
  subject or body** — only a `content_hash`. A row could say who received it, not
  what it said, without a small additive migration or a Gmail read by
  `provider_message_id`.
- **Shared CC/BCC email:** **nothing is stored today.** No operation record
  exists, so there is nothing to build a row from.

Reply state differs too: a text reply lands in our database, an email reply lives
in the mailbox. Per-recipient "replied" for an individual email needs a mailbox
read per contact; for a shared email it can be genuinely ambiguous, as
`docs/conversations-integration.md` already notes.

So the convention fits, but email needs two things SMS did not: a stored record of
the send (subject, sender, count) and an on-demand reply lookup.

## Build order

Decided (owner): **SMS first.**

- In scope: the `Message to N contacts` row in Communications, its recipients
  table, the contact drill-down, and the Campaigns card pointing at the same
  record.
- Out of scope until the record exists: email rows. Shared CC/BCC sends leave no
  local record today, so an email row needs a stored send (subject, sender,
  count) and an on-demand mailbox reply lookup first.
- Not in scope at all: carrier group MMS, saved cohorts, changing how a message is
  sent.

