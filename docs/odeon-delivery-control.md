### Integrations › ODE-27 · ChatGPT read-only MCP review — 2 January 2027

The native Agent is held; do not expand its interface or orchestration.
The first external MCP resource server is on `feature/odeon-mcp-read-only`.
Eight structured reads reuse the existing calendar, enrollment and native
report calculations. The server is off by default, with explicit academy
grants and current role checks. A dedicated OAuth issuer/consent flow, live
ChatGPT connection, durable audit retention and deployment approval remain
release gates. No production configuration or records changed. See
[the integration contract](odeon-mcp-read-only.md).

The focused HTTP and security fixtures exercise two populated fictional
academies. A separate de-identified, read-only Headliner calendar replay
through the actual adapter matched the independent aggregate; detailed
source counts remain outside the public repository. Native attendance and payment/income source
coverage is limited. This is not authenticated live endpoint acceptance.

### Contacts › ODE-120 · Parent Portal migration under review

The main app owns the shared portal. Beta supplies its fictional actions and data to that composition. The earlier two-tab schedule and staff approval workflow are superseded. See [the portal review](parent-portal.md) for verified boundaries and remaining connections. Keep Beta available during migration. Local implementation, release and owner acceptance are separate.

### Billing migration and import readiness — 19 December 2026 (local only)

- Release package: `3662bdf7` on `integration/contact-ui-billing-20261217`
  passed 1,936 security tests, TypeScript, scoped lint (0 errors) and the
  production build. The branch is pushed; no merge or deployment has occurred.
- Billing migration rehearsal passed in a disposable, network-isolated
  PostgreSQL container. It restored the stored 5 December production
  schema-only baseline, applied 56 post-baseline migrations, then strictly
  applied `202612150001_contact_billing.sql` and
  `202612160001_contact_invoice_workspace.sql`, followed by
  `scripts/security/contact-billing.sql`. Both rollback-only assertion blocks
  passed. All three billing tables have RLS enabled; `anon` and `authenticated`
  have no table access; both functions are executable only by `service_role`;
  the declared composite foreign keys are present. Logs:
  `/private/tmp/pulse-billing-current2.out` and
  `/private/tmp/pulse-billing-current-26756.log`.
- This is still a historical clone, not a refreshed production schema
  comparison. `.env.local` supplies an API service-role credential, not a
  database credential, and no current production schema dump is available.
  Production catalog presence and compatibility remain unverified.
- `202612140001_brand_sources.sql` is not strictly replayable: its
  `(tenant_id, source_id)` foreign key references `(tenant_id, id)` without a
  matching unique constraint. The migration is marked prepared and unapplied;
  it was excluded from the clean billing rehearsal and is unrelated to this
  billing release. Do not include it in a production batch without correction
  and a new rehearsal.
- Owner clarification: keep Headliner’s processing expense with the payment
  for reconciliation. Omit fee annotations from receipts and Transactions.
  Only an explicit customer charge appears as an ordinary invoice line.
  A missing or blank surcharge is unknown, never zero.
- `BillingTransaction.surchargeCents` is optional and separate. No
  balance, paid, remaining, allocation or outstanding calculation includes it.
  The source review fixture exercises a fictional $3.00 fee on one $52.50 split
  payment. Historical screenshots before the fee annotations were removed:
  `/private/tmp/billing-surcharge-{1440,390}.png` and
  `/private/tmp/billing-surcharge-transactions-390.png`.
- Full security suite: 1,938/1,938 pass; TypeScript and scoped lint pass (0
  errors, one existing `img` warning).
- Local importer `work/opus-billing-dry-run` commit `ec234b5f` now accepts a
  transaction export without a `Surcharge` column, preserves a reported value
  with the payment, and flags a negative surcharge, a surcharge larger than the
  payment, or successful payments exceeding a known invoice total. Its focused
  suite passes 10/10. It does not write payment records or import balances.
- The real exports now parse: `invoice_report_November_27,_2026_12_00_PM_PST.csv`
  and `transactions_report_December_2,_2026_4_06_PM_PST.csv` produced 580
  invoice rows and 216 transaction rows, with 210 matched successful card
  payments. The transactions file has no surcharge column, so the summary keeps
  it unknown. It still held 78 invoices with missing totals, 3 transactions
  whose invoice was absent from the export, one unexpected payment amount, one
  unverified payment type and one pending/reversed payment; exit 2, opening
  balances blocked. Summary:
  `/private/tmp/opus-billing-dry-run-real-after.json`.
- December 19, 2026 Headliner snapshot: 39 open invoices, 10 source payers,
  $4,839 original less $296 in matched partial payments = $4,543 remaining.
  Owner confirmed lesson makeup credits only; monetary adjustment $0.
- Next gates: obtain a current production schema-only dump, reconcile the
  historical exceptions and verify all 10 payer mappings to Pulse before any
  opening-balance import. No production writes, migrations, charges, imports
  or deployment occurred.


### Contact and lead header actions — 16 December 2026

- Owner approved the screenshot's action hierarchy in existing Odeon styles:
  secondary contact actions in header overflow, visible communication actions,
  no newly invented contact status badge; Leads current-status dropdown beside
  overflow and Close. Existing contact badges remain unchanged.
- Local implementation reuses OverflowMenu, SlidePanelHeader and Select. Shared
  overflow adds optional icons, disabled items and a separated destructive action;
  keyboard navigation skips disabled items. Contacts retains edit/delete permission
  gates and deletion confirmation. View as still opens the existing Impersonate
  Coming soon response, not a working impersonation session. Invalid saved phone
  or email disables its actions and displays the approved inline validation copy.
- Leads preserves saved status, Lost-reason confirmation, band-enrollment routing,
  and conditional Send enrollment request (now in the header menu). Mobile controls
  wrap below identity rather than squeezing the name. No backend/write scope added.
- Local review uses the existing Contacts experience at
  `http://127.0.0.1:3320/subscription-experience` and the actual LeadDetailPanel at
  `http://127.0.0.1:3320/lead-header-review`, with isolated fictional data only.
  Desktop/mobile checks cover menus, edit/cancel, delete confirmation, Lost-reason
  selection/save and page overflow. No deployment or owner acceptance claimed.

### Subscription-card direction — 16 December 2026

- Owner decision: current subscriptions appear by default; ended subscriptions
  remain accessible behind **Show ended**. Include instructor names in both.
  Retain the quiet card direction, optional separate payment information and
  existing action menu. Do not add another status tracker. The owner's subsequent
  clarification requests an Active badge beside the title, superseding the
  earlier no-Active-badge decision.
- Correction: Opus import code is not authority for this work; nothing is being
  brought in from Opus. The earlier Active/Pending/Ended recommendation is
  withdrawn as a product requirement. Pending has no verified native meaning.
- Decision recorded only. The subscription previews remain local examples;
  this entry does not establish shared-card implementation, live ended-history
  support, deployment, or visual acceptance. Verify the native read/write path
  before wiring history or status. The owner subsequently requested the full
  connected local experience; this authorizes local implementation, not deployment.
- Local implementation now uses the existing Contacts panel and SubscriptionCard:
  Active beside the title when saved as active, compact lesson/schedule/instructor
  details, instructor contact navigation, and Show/Hide ended. Separate
  `profile_ended_enrollments` preserves the current-only list/filter contract;
  tenant-local linked former instructors remain readable on historical cards only.
  No subscription status is written or inferred from student classification.
- Local review: `http://127.0.0.1:3320/subscription-experience` uses the real Contacts
  table/panel with existing Beta seed records through an isolated data adapter and
  one explicit ended-history fixture for Sophie Kim. It is not live account data.
  No payment details are fabricated. Existing Add/Manage and other Coming soon
  features remain unimplemented; this change does not connect subscription writes.
- Desktop 1440px/mobile 390px browser checks passed title badges, history
  reveal/hide and instructor navigation; screenshots inspected. Existing mobile
  tab crowding remains outside this card change. TypeScript passed; the security
  suite passed 1,878 tests before the additional historical-instructor assertion.
  No deployment or owner acceptance claimed.

### Family phone visibility and duplicate holders — December 2026

Owner correction on Platform › ODE-80: preserve each person's saved phone and show
family members' own numbers in the existing account-holder panel. R1–R5 in
`AGENTS.md` remain authoritative; this changes no delivery routing or consent.

- Cause: the table used messaging routing to hide personal numbers. The profile's
  Family members section omitted them. Multi-holder families left the table
  parent unresolved when `account_holder_person_id` was null despite an explicit
  primary in `account_holders`, allowing the header person to repeat as a member.
- Fix: read the person's own saved phone for member cells and family-panel fields;
  use the explicitly saved primary holder for the table header. Never infer a
  person from names or phone numbers. No database writes or family merges.
- Production read-only scope: 29 students had their own number with holder routing;
  38 accounts had multiple holders. The owner-confirmed personal number was already
  stored, so no restoration or backfill was necessary.
- Local verification: 1,873 security tests pass; TypeScript passes; scoped lint has
  no errors (one existing unused-prop warning). Actual Contacts table and panel
  exercised with fictional data at 1440px and 390px: one primary/co-holder row,
  each own number visible, missing phone stays missing, no provider writes.
- Production deployment and signed-in Tallman UI acceptance remain unverified.
  Existing mobile-density edits and the earlier teaching-profile commit are separate.

### Contact row alignment and compact card hierarchy — December 15, 2026

- Shared parent/detail rows now center their cells consistently; family-edge
  spacing belongs to the group instead of offsetting its first/last row contents.
  Explicit top-alignment overrides remain available. Selection and routing are unchanged.
- Shared card headings use 1rem; read-only metadata labels use 0.8rem/500.
  Family-panel column labels remain visible but scroll with the panel, preventing
  the sticky header from overlaying the first person. Moving headings outside cards
  and removing column labels remain owner decisions.
- Local fictional Contacts/panel checks passed at 1440px and 390px: cell centers,
  heading/label styles, scrolling, saved personal phones, no writes or page errors.
  Desktop/mobile screenshots reviewed. All 1,878 security tests pass; scoped lint
  has no errors and retains one existing unused-prop warning. Live acceptance pending.

### Shared page-header density — December 15, 2026

- Owner requested 1.6rem page titles and less space above breadcrumbs/headings.
  Shared page titles retain Baloo 2 and tight line spacing; the page top inset is
  14px (previously 28px), and the reserved breadcrumb row is 32px (previously 44px).
  Side/bottom insets, complete trails, root alignment and navigation are unchanged.
- Local fictional showcase checked at 1440px and 390px: title size and insets
  verified, long trails/titles wrap without horizontal overflow, ancestor callbacks
  work, and desktop/mobile screenshots reviewed. Production acceptance is pending.

### Studio and Events release preflight — December 2026

The combined feature line includes `2d02fbb5` and `5f0eec73`. The latter centers
Refine and Approve below the image, protects approved versions and keeps generated
drafts resumable. Older artwork without review metadata retains its prior export
access. Staging save, reload, resume and approval preserved the original. The
earlier slow save's database cause remains unknown.

- Production read-only catalog: Events tables and `band_profiles.logo_url` exist.
  Studio brand, photo and allowance tables and the asset crop binding were absent.
  Do not replay the Events migrations or infer installation from numeric IDs:
  five Studio files share version numbers with Events.
- Rehearsed the six Studio files in order: `202612090006_brand_portal`,
  `202612090007_student_photo_library`, `202612090008_headliner_flyer_photo_edits`,
  `202612090009_headliner_ai_usage`, `202612090010_brand_portal_review`,
  `202612110301_website_studio_artwork`. The private single-transaction SQL at
  `/Users/brunowong/odeon-private/studio-preflight.0gMDLj/studio.sql` has SHA-256
  `7ba250fb3335437563dca1484a5cdf88c71fe86979f7862534597e156c84ba68`.
  Docker on the December 5 schema baseline passed rollback, strict application,
  RLS, role access and service reads. The separate 134-file replay passed its
  public-object check. Neither run installed anything in production.
- The last staging HTTP 400 has no stored reason or usage estimate. The configured
  model was listed. Future JSON rejections log only fixed diagnostic labels plus
  attempt and HTTP status. No automatic retry. A live success remains unverified.
- Hold promotion until Vercel access is restored, production configuration is
  verified (Events, Studio flags, provider and private storage), live generation
  is checked, and the exact production migration and release scope are authorized.
  Recheck schema before applying. Roll back the transaction on error. After commit,
  retain private assets, approvals and usage records; rehearse a targeted forward
  repair if necessary. For an app regression restore the previously verified
  production deployment, then check its domain and read paths. No blanket SQL push.

### Studio: the artwork is composed at the output's own ratio — 12 December 2026

This replaces the padding fallback described in the two entries below. Those notes stay as
the record of what was wrong; they no longer describe what the app does.

**Why the bands existed.** The provider was asked for one of its three fixed shapes, so a
4:5 or 9:16 request came back as 2:3. `fillArtworkFrame` then fitted that into the target and
filled the leftover with a flat field sampled from the artwork's edges, which is the purple
strip, and the logo was composited onto the padded frame rather than the artwork.

**What it does now.** The provider accepts any canvas whose sides are multiples of 16 and
returns that exact size, so generation asks for the output's own ratio: 1080×1350 is composed
as 1088×1360 and 1080×1920 as 864×1536, then scaled to the exact pixels. The model composes
edge to edge, nothing is cropped, stretched or padded, and the logo is placed inside the
finished composition. A render of any other shape is refused rather than filled in, so a
banded export cannot be produced at all.

**Verified on staging with two live generations** (about $0.17): portrait and Story/Reel were
generated, saved and downloaded. The downloads were `edge-to-edge-portrait-1080x1350.jpg` and
`edge-to-edge-story-1080x1920.jpg` at exactly those pixels, and both were opened and checked:
the cream field and the photo reach all four edges, the headline, supporting line and call to
action are complete, the children and their instruments are whole, and each file carries one
HEADLINER logo in the top-left inside the composition. Edge measurement of the 6-pixel border
reads 86–99 on the photo edges; the uniform values on the top (0.4–0.5) are the design's own
flat field reaching the edge, not a filler strip.

1756 tests pass; TypeScript and changed-file lint are clean.

### Studio: a fixed size, export actions and a polish retry — 12 December 2026

**A generated design keeps its size.** Its Dimensions section shows the platform and
placement as read-only text; there are no size controls in the editor. Changing the size of a
finished poster is what let the settings drift from the picture. The measured case: version 2
shows "Platform · Instagram" and "Placement and size · Square feed · 1080 × 1080" with zero
select elements in that panel.

**Export offers two actions.** Download exports the stored artwork. Create another size
carries a platform and placement of your choosing, saves a separate version with the photo
and copy, and waits for Generate. Measured: choosing Story/Reels cover (1080 × 1920) and
pressing Create another size made **0** generation requests and opened the new version in
setup with the chosen size and Generate, no Regenerate.

**A failed AI Polish keeps your copy, and a retry applies it.** With the polish request
refused: the alert read "AI Polish could not finish. Try again." and the headline, supporting
text and call to action were byte-for-byte what had been typed. The same button pressed again
then applied polished copy. The earlier failure is still unexplained; a later success is not
evidence about it. The route writes nothing when a polish fails, and both the flyer and
article polish fields only apply text after a successful, validated response.

**Padding is unresolved.** The poster fits on screen and is fully visible; the composition is
still unfinished because of the edge-sampled bands. Those are two separate judgements, and
fit-to-screen does not fix the second. This pass does not change the treatment.

**An empty version shows as a draft.** Create another size saves a version with no artwork, so
Designs marks it **Draft**, with **Continue** to reopen it and **Remove** to take it out of the
list. Generated designs keep Export, Save as new version and Open design, and carry no Draft
badge. Removing a design reports "Draft removed." rather than claiming it left the website.

### Studio: output settings, whole-poster preview and another size — 12 December 2026

**The shape buttons above the preview are gone.** Square/Portrait/Story-Reel/Custom read as
preview modes and implied the artwork had been resized. Output selection now sits in one
**Dimensions** section with Platform and Placement, before and after generation. Choosing a
platform, placement, size or template issues no generation request: a scripted pass over
both selects, twice, plus a template change made **0** requests.

**The preview shows the whole poster.** The saved file is fitted inside the preview width
and height, so all four edges and the call to action are visible together. Measured with the
existing artwork: 1080×1920 shown at 304×541 (1366×768) and 379×673 (1440×900); 1080×1350 at
433×541 and 539×673. Shown ratio matched the file's own ratio exactly (0.563 and 0.8), the
left column kept its own scroll, and the page never overflowed. Preview scaling changes
neither the stored image nor the export resolution.

**Create another size** saves a separate version that keeps the photo, copy, template and
design direction and carries no artwork, so the original keeps its own file. Measured:
0 generation requests, the original unchanged, a new design at version 2 with no artwork, the
editor in setup with Generate and no Regenerate. A generation made to fail left the new
version without artwork and the original intact. One live generation then produced the new
size: instagram/square saved with its own artwork, master, raw and attempt, the original
still instagram/vertical, and the download was `story-ratio-review-1080x1080.jpg` at
1080×1080, byte-identical to the stored file.

**Nothing is cropped by the pipeline.** For both saved designs the delivered file was
compared with the provider's raw output: version 1 fitted 1024×1536 into 1080×1920 with
150px bands and a mean difference of 0.55 levels (worst 5 on the outer two pixels); version 2
fitted 1024×1024 into 1080×1080 with a mean difference of 0.67 (worst 7). The branded file
differs from the master on 0.27% and 0.37% of pixels, the logo area. Both artworks were
opened and show all four edges and the complete CTA. The remaining band is the accepted
padding fallback, still unaccepted as a composition treatment.

**AI Polish** now fails with "AI Polish could not finish. Try again." The longer advice that
nobody asked for is gone. A successful call afterwards does not explain the earlier
failure; the retry behaviour is covered in the next entry.

Live cost this round: two successful image generations at 96,190 micros each (about $0.19)
and one failed attempt that returned no provider status and no price. Allowances and
production are unchanged.

### Studio: the wait state and the sign-in prompt — 12 December 2026

**The wait state now shows the editor that is coming.** While a design generates, the
waiting screen carries the panels the finished design will show — Template with a
thumbnail, Photo, Logo, Content, Design direction — and the Preview keeps the chosen
shape (the placeholder measured 0.563, the 9:16 Story/Reel ratio). The dimension row
appears once, at the top of the setup column, and the generic "Generating your design"
card is gone. The preview stayed out of the setup column's second grid row, which had
been squeezing the panels.

**The sign-in prompt was a hostname change, not a lost session.** The review server names
itself `localhost` internally, so a request to `127.0.0.1` is redirected to
`localhost/login`. Cookies are per hostname, so a session made on one address is not sent
to the other and the reviewer is asked to sign in again. Setting the redirect to the
browser's own host does not survive the dev server: with the middleware setting the host
explicitly, `127.0.0.1` was still rewritten to `localhost`, while another host such as
`example.invalid` was kept. That change was reverted rather than shipped (`54bfbdf3`).
Use `http://localhost:3294` and sign in once there.

### Studio: the dimensions question, private files and Studio uploads — 12 December 2026

**What the 1080×1920 question actually was.** The attempt in the first note
(`4bbcd7a5`) recorded `{"platform":"custom","use":"website","width":1080,"height":1350}`
as its saved output, sent exactly that in the generation request, and produced a
1080×1350 file that downloaded as `approved-flow-review-1080x1350.jpg` with 1080×1350
pixels. The Story/Reel click happened earlier in the same run and the script then chose
Portrait again before pressing Generate, so no attempt ever asked for 1080×1920 and got
1080×1350. The wording of the first note implied otherwise; that wording was the error.

**A real defect found while checking it.** A saved design came back from storage with its
JSON keys in a different order (`jsonb` sorts them), and the "needs regeneration" check
compared the snapshot as text. After a save and reopen, every design therefore looked
stale: export refused with "Regenerate to include your latest changes before exporting."
and Save was disabled for a change nobody made. The check now compares the snapshot by
value. `1e37e0ec` fixed the private files and the upload path; this fix follows in the
same batch.

**Live Story/Reel evidence** (design "Story ratio review"): Story/Reel chosen in the
dimensions control left Platform on Instagram with `Story / Reels cover · 1080 × 1920`; the
generation request carried `{"platform":"instagram","size":"vertical"}`; the saved output
matched; the stored artwork decoded to 1080×1920; the download carried the same pixels.
The provider answers 9:16 requests with its own 1024×1536 file, which is fitted to the
selected size — that fit is the padding still listed as unaccepted.

**Private working files cannot leave the building.** The logo-free master and the raw
provider output are uploaded to their own folder (`odeon/studio/<tenant>/<id>`, Cloudinary
`type: authenticated`). Publishing removes all three private fields from the snapshot, a
draft may not store one as the picture it shows, and public delivery refuses any file in
that folder even if a saved record points at it. Tests cover the publish strip, the draft
guard, the folder refusal next to a delivered artwork that still loads, and the public
projection that never names them.

**Studio uploads answer to Studio access.** `POST /api/student-photos?action=studio` is
authorised by the same access that opens Studio, records the four Studio approvals itself,
and can only add a new photo. Uploading no longer requires Brand Settings, so the design
path no longer depends on a settings permission. Editing an existing photo stays a Brand
Settings action, which keeps restricted library records restricted. Live: the Studio
upload and its crop both returned 201 with no approval prompt. Fixtures: an admin with no
settings permissions can upload and the stored record carries all four uses; a staff role
is refused; a Studio upload that tries to edit a record is refused.

**Cost.** Four live image generations in total for this work, about $0.36 estimated, of
which one was lost when a run ended before saving.

### Studio editor: the agreed changes are built — 12 December 2026

Owner-approved work, implemented on `feature/operational-events` and left running for
review at `http://localhost:3294`. Production is unchanged.

**The seven editor changes**

1. The Template panel shows the selected template's own thumbnail and name with a small
   Change action. The regeneration explanation is gone.
2. A compact Dimensions control (Square 1080×1080, Portrait 1080×1350, Story/Reel
   1080×1920, Custom) sits above the preview and above the first Generate. It changes the
   pixel size only: the chosen platform, placement and intended use are kept, and a
   placement without that shape becomes a custom size at the same use instead of
   switching platform.
3. Manual styling and its uppercase toggle are removed. Brand rules stay behind generation.
4. Include logo is its own panel between Photo and Content.
5. The prompt field is Design direction, with the agreed example placeholder, beside the
   Generate/Regenerate action.
6. The “Artwork regenerated.” line is gone; the updated preview is the signal. Loading and
   error states remain.
7. Choosing a template keeps the copy and photo, selects the new reference and waits for
   Generate/Regenerate. The regenerate prompt appears and Save is disabled until then.

Platform and placement remain selectable in Details alongside Dimensions.

**Logo-free master, raw output and the link between them**

- Generation returns the branded artwork plus a private logo-free master and the
  provider's own raw output. Master and raw are stored through the existing private asset
  path, bound to the approved source crop that produced them.
- The design records `artworkImage`, `artworkMaster`, `artworkRaw` and `artworkAttempt`.
  All four survive save and reopen; only a stored asset of the same tenant is accepted.
- Revisions send the master as the previous artwork, so the official logo never re-enters
  generation. A different template starts a fresh composition instead of revising the old
  layout.
- The accepted framing fix (`3bc41760`) is untouched. Padding is still the unaccepted
  fallback and target-ratio composition remains an open decision.

**Studio uploads record their own approval**

Uploading a photo in Studio writes the approval for website, print, social and advertising
use, with the note “Uploaded in Studio and approved for website, print, social and
advertising use.” Generation, artwork storage, revision and export therefore never ask the
owner to approve the same photo again. Existing library photos keep the approvals they
already carry: a record approved only for website is still refused for another placement.

**Verification**

- Fixtures: 1,727 security tests pass on the committed tree, including the new coverage for
  the master, raw storage, the attempt link, save/reopen, revision source, template change,
  dimension mapping and Studio upload approvals. TypeScript and changed-file lint are clean.
- Live staging at 16:52–16:57 UTC: one upload, a Website → Story/Reel dimension change
  (custom 1080×1920, use preserved), Generate, Save, a template change with zero generation
  requests, a logo-off revision and Download. The revision carried
  `previous = <artworkMaster>` and `includeLogo: false`. Reopening showed the stored artwork
  with the logo still off. The download was `approved-flow-review-1080x1350.jpg` and was
  byte-identical to the stored artwork (sha256 `50010532c842dece`).
- The first generation's branded file and master are both 1080×1350; the top-left pixel is
  the school's red logo in the branded file and artwork in the master.
- Desktop 1440px and mobile 390px show every change with no horizontal overflow.
- Cost: three live image generations (two needed, one lost when a run ended before saving)
  at 84,670 + 84,670 + 96,366 estimated micros, about $0.27. The $0.30 reservation and the
  existing daily/monthly allowances are unchanged.
- Private evidence: `/Users/brunowong/odeon-private/studio-flow-*` and `/tmp/studio-flow-*.log`.

**Still open**

- Padding remains a flat field sampled from the artwork edges, as before.
- A Studio upload still requires Brand Settings access, because the upload endpoint is the
  photo library endpoint. A reviewer without that permission cannot upload.
- Staging carries two artifacts from this pass: a photo titled “Origin probe” (approved for
  website only, from an origin-header check) that the service role may not delete, and the
  review design “Approved flow review”.
- Real-photo quality acceptance, the earlier migration-history reconciliation and release
  approval remain outstanding. Nothing was deployed.

### Studio editor: agreed changes not yet built — 13 December 2026

Owner-approved, ordered. None of these is implemented yet:

1. Template panel shows the selected thumbnail and name with a small Change action;
   drop the regeneration explanation.
2. A compact dimensions control sits above the preview: Square, Portrait, Story/Reel,
   Custom, each with its pixel size. Replace the short/long wording.
3. Remove the Manual styling section and the uppercase toggle. They overlap with
   prompting and imply precision the image model does not guarantee; brand rules
   stay behind generation.
4. Move Include logo to sit below Photo and above Content.
5. Rename the prompt field to Design direction with a placeholder such as “More
   playful, darker background, more room around the headline…”, kept beside
   Generate/Regenerate.
6. Remove the “Artwork regenerated.” status line; the updated preview is the
   success signal. Keep loading and error states.
7. Changing templates keeps the entered content and photo, selects the new reference,
   and waits for Generate/Regenerate.

Still open from the previous note: the logo-free revision master, raw output
persistence, and any decision on target-ratio composition. Padding remains an
unaccepted fallback.

### Studio framing fix accepted — 13 December 2026

`3bc41760` keeps the whole artwork at every output ratio: the fitted image is centred
using horizontal and vertical offsets from its own dimensions, with no `cover` fallback
and no near-ratio shortcut. A synthetic-marker test covers 4:5, 9:16, square, landscape
and a near-matching ratio, asserting exact output size, all four corner markers and
left-edge text. Suite 1718 passing, `tsc` and lint clean. Pushed; the review server on
port 3294 serves it.

Still unfinished and not to be treated as accepted:
- Padding: leftover frame is a flat field sampled from the artwork edges. It is a
  temporary fallback; the target-ratio composition approach is a separate decision.
- Logo-free revision master: revisions still send the composited artwork, so the
  official logo can re-enter generation. Plan: return the logo-free framed buffer
  alongside the branded one, store it on the draft, and send it as `previous`.
- Raw provider output is not persisted. Plan: upload the raw bytes from `decode()`
  through `uploadContentImage` and record the asset id for diagnosis.

## Studio handoff — session limit, 13 December 2026

State: branch `feature/operational-events`. The running review server (port 3294,
worktree `/private/tmp/pulse-studio-generate`) was serving code revision `5bf3fa9e` at
handoff; `a0b6bb03` (real download file type) and the handoff commits `68f33d19` and
`1df9a982` are newer. `68f33d19` and `1df9a982` are documentation only and change no
runtime behaviour. Suite 1716 passing,
`tsc` clean. Production untouched; staging allowances raised earlier (80 edits/day,
$15 monthly) and not raised again.

Measured, not hypothesis:
- The export screen re-drew the design with `FlyerCanvas`, which re-flows copy and
draws its own logo. That is a confirmed defect and a possible contributor to the
clipped text/CTA and the second logo in exported files; the remaining clipping cause
stays unresolved until raw-versus-processed comparison proves it. `5bf3fa9e` renders the stored artwork and downloads that file
directly; `a0b6bb03` names the file with its real type (stored JPEG downloads as
.jpg, not .png).
- Framing places a 900×1350 artwork inside 1080×1350 with 90px side bands; a test
proves the inner region matches the source (the earlier failure was the test reading
RGBA as RGB).
- Previous build encoded twice at q90 with 4:2:0. Now framing and logo work on PNG
buffers with one final q95 4:4:4 encode. The claim that this fixes muted color is
unproven: no before/after of one generation exists.

Not built (authorized, unfinished):
1. Persist the raw provider image privately. In `lib/studio-artwork-server.ts` the raw
   bytes exist in `decode()` before `fillArtworkFrame`; store them through the
   existing asset path. No schema change expected.
2. Logo-free revision master. Revisions still send `artworkImage`, which already has
   the composited logo. Store the master before `placeBrandLogo` and send that as
   `previous`.
3. Target-ratio composition with explicit safe margins (keep the selected output
   ratio; padding remains a fallback).
4. One real verification run: raw → processed → preview → downloaded file, checking
   dimensions, complete text/CTA, safe margins, one logo; then a revision from the
   master. Export filename/type is now correct but unverified live.

Open cause: the repeated left-edge clipping is not fully explained. Compare raw vs
processed for the same attempt once (1) exists.

# Odeon delivery control

## Billing reconciliation — December 17, 2026 (local, release blocked)

- Active checkout: `/Users/brunowong/pulse`, branch
  `integration/contact-ui-billing-20261217`. Reconciles fetched billing tip
  `24598158` with local documentation `197e758e` and preserved profile work
  `04e28f18`. Nothing merged into main, pushed or deployed.
- Full-screen Manage billing entry and return stay intact. Normal Contacts no
  longer exposes the obsolete Billing tab; funding-only keeps its separate tab.
  Direct `initialSection="billing"` opens the full-screen workspace. Shared page
  container, compact subscription identity/details, authoritative Active badges,
  instructor contact links and separate ended history are integrated. Student
  entry starts scoped to that student. Existing profile/header permissions remain.
- The existing Show/Hide ended treatment is retained provisionally; the proposed
  Include ended checkbox remains unapproved and unimplemented.
- Backup: `/Users/brunowong/pulse-backups/billing-reconcile-20261217-124130/`
  contains all-ref bundle (verified), tracked patch and untracked archive. Original
  local-only commit is also protected by `backup/contact-ui-before-billing-20261217`.
  No branch/worktree was deleted. An initial dirty-tree checkout was refused by Git
  with no changes; integration then proceeded after preserving all work in a commit.
- Verification: security suite 1,888/1,888 before an additional navigation
  regression; TypeScript passed; scoped lint no errors, one pre-existing
  `openingContact` warning. Desktop 1440px/mobile 390px isolated browser checks
  passed entry, all five sections, badges/history, unavailable balances, return
  and no page overflow; screenshots inspected. Review uses existing Beta people
  plus an explicit history fixture, intercepts all fetches, rejects mutations and
  has no production credentials. This is presentation evidence only.
- Both billing migrations applied successfully to disposable Docker PostgreSQL 17
  with minimal synthetic prerequisite tables; `scripts/security/contact-billing.sql`
  passed both rollback-only blocks. This does not establish compatibility with
  production schema or imported financial data.

### Billing continuation and release blockers

Current local direction (Billing › ODE-14): the contact Billing tab opens
Overview, Invoices, Transactions and Billing arrangements. This supersedes
the earlier Manage billing button, subscription duplication and embedded
Funding subsection. Arrangements shows the student’s program, coverage and
status only. Funding case management stays in its dedicated workspace.
Review uses fictional intercepted requests on port 3320. No release or
operational acceptance implied.

Previous reconciliation (Billing › ODE-14): fetched and verified incoming
`origin/billing/contact-actions` at `98d85956`; reconciled its full-screen layout,
manual-payment modal and owner-approved placements with local source safeguards,
Funding, arrangement/editor draft behavior and isolated persistence. This
supersedes the cash-recording toolbar placement described immediately below.
Incoming migration was not copied/applied; production gates remain off.
1,919 security tests and 34 focused tests pass; desktop/mobile browser and visual
evidence and exact remaining limitations are indexed in
`docs/billing-source-ui-scaffolding.md`, “Current: reconcile owner-refined payment
flow from 98d85956”. Working tree remains uncommitted; no push/deployment,
production writes or Linear mutation.

Owner follow-up prioritizes finishing the existing UI experience before backend
connections (Billing › ODE-14). Local payment-recording pass replaces misleading
Pay now with Record cash payment, adds entry points in Invoices/Transactions,
retains navigation during entry and previews earliest-due allocations. It does
not complete card/ACH collection, account credits, cash-payer identity or the
whole billing experience. Existing layout/components and live-write gates remain.
Evidence and remaining gaps: `docs/billing-source-ui-scaffolding.md`,
“Owner follow-up: payment UI first”. No production write, release or owner
acceptance is implied; no Linear mutation was made.

December 17 continuation evidence (local only):

- Added `scripts/diagnostics/billing-read-only.mjs` with a separately tested
  fail-closed transport in `scripts/security/billing-read-only.cjs`. Only named
  table GETs, fixed columns, an explicit tenant and ordered pagination are allowed;
  mutations, RPCs, other destinations, schema overrides and redirects are blocked.
  This protects this diagnostic only. The integrated app remains unprotected and
  was not opened with actual data. No production writes were performed.
- Production API reads for the configured tenant returned 239 accounts, 277
  holder links, 309 students and 555 enrollments. Across those returned records,
  38 accounts have multiple holders; no account lacks an explicit holder, no
  student lacks a valid account and no enrollment lacks a student. These are
  paginated reads, not a transactionally consistent snapshot or verified UI.
- All three new billing tables returned HTTP 404 / `PGRST205`. This proves API
  unavailability only; physical catalog absence and imported financial compatibility
  remain unverified. Financial totals remain unavailable. No totals were invented.
- Docker rehearsal strictly applied both pending billing migrations against the
  stored December 5 production schema-only baseline. The SQL assertions initially
  failed because the synthetic fixture omitted required tenant/person records;
  the fixture now supplies them with real foreign keys retained. Both rollback-only
  assertion blocks then passed. This baseline is historical, not a refreshed
  December 17 schema comparison. Restore logs include platform-schema conflicts.
- Security suite: 1,892/1,892 pass; TypeScript passes; the three new JavaScript
  files pass scoped lint. No UI files changed and no new browser evidence is claimed.
- Still required: enforced integrated-app mutation blocking, current production
  catalog comparison and imported-finance reconciliation, draft retention, the
  ODE-14/50/100 audit and populated/error/delayed browser checks. Database credentials
  for direct catalog access were not supplied by `.env.local`; its service-role
  credential is an API credential. Do not open the actual-data app on that basis.

1. Verify actual account holders/co-holders/students, enrollments, imported
   finances and account/student totals through enforced read-only production
   access. `.env.local` is production. Before opening an integrated actual-data
   app, enforce mutation blocking; never rely on browser intent or a service-role
   key with a promise not to write. No production access occurred in this pass.
2. Compare actual schema against `202612150001_contact_billing.sql` and
   `202612160001_contact_invoice_workspace.sql`; rehearse with an actual schema
   baseline. Production application requires separate approval.
3. New billing tables/RPCs do not yet reconcile imported financial records.
   Payers/payment methods are unavailable; no actual-data end-to-end verification
   or populated invoice/payment browser checks are claimed. Add/Manage subscription
   and View as remain Coming soon. Missing balances must remain unavailable.
4. Audit ODE-14/50/100: subscription-level payer/method, one active invoice per
   charge, multiple payments/payers, draft duplicate warnings, no reinvoicing paid
   charges, drafts excluded from outstanding and legitimate repeat purchases.
   Current cash allocation supports repeated receipts, but payer identity and
   subscription charge linkage remain absent. Stripe stays in Cohen's workstream.
5. Invoice/payment forms now retain browser-memory drafts across billing close and
   reopen while the same contact panel stays mounted (see restoration evidence
   below). Entire-contact close, reload and cross-device persistence remain absent.
   No additional confirmation workflow was introduced.

### Actual account data readiness — December 17, 2026 (local only)

Latest owner direction: importer already exists at local `work/opus-billing-dry-run`
commit `dbbad6be`; reference read without switching branches. Do not rebuild it.
UI/backend display scaffolding and fictional source cases are recorded in
`docs/billing-source-ui-scaffolding.md`. Shared overview/invoice balances now handle
unknown explicitly; source receipts preserve two distinct $52.50 card payments for
the $105 fixture, failed attempts stay outside paid totals, source line items/payer
ownership are not invented. Operational billing writes are now off by default via
server opt-in, independently of review mode. No live source adapter or importer
execution. Opus1 remains authoritative pending verified amounts owed, payer
ownership and carryover credits. Browser assertions passed at 1440/390; desktop
partial/mobile split screenshots inspected. No production writes or deployment.

Owner follow-up identifies two Opus1 CSVs: join Invoices.Invoice to Transactions.Invoice
Id; Transactions.Id is the source transaction key. Contract and remaining inputs:
`docs/opus-billing-import-contract.md`. Preserve payment metadata, exclude failed
attempts from receipts, and never relabel card/ACH/PPL as cash. Invoice export does
not establish line items or remaining balance. Opening balances require verified
partial payments, unpaid-invoice payer ownership and unused payer credits. Exact
redacted $105 split fixture and CSV header/value contract remain needed; no files
received/imported/sent, production access or importer implementation in this step.

Owner authorized starting real-information work with a read-only boundary, not
production writes. Implementation and bounded database evidence are recorded in
`docs/account-data-read-only-review.md`. Explicit-tenant table GET audit found 239
accounts, 309 students, 277 account-holder links and 555 enrollment records, with
no missing/unmatched IDs for the relationships checked. One funding case and no
funding invoices were returned. The three contact charge/cash tables returned
404/PGRST205; authoritative invoice/payment history remains unresolved. Financial
readiness is not claimed and no empty tables were installed.

Opt-in application review blocks mutations before middleware bypasses and in
shared Supabase transports, disallows RPCs and limits API reads. Production defaults
are unchanged. This supersedes the earlier "mutation blocking unfinished" statement
only for this restricted local implementation; actual-data browser verification,
business reconciliation and write-enabled delivery remain unfinished. No UI change,
actual-data app opening, production writes, migrations or deployment in this step.

### Populated billing restoration — December 17, 2026 (local only)

Subsequent owner screenshot correction: Invoices now uses a selectable three-column
list beside a single detail document, rather than expanded documents in the list.
Status filtering (including empty results), student scoping, selected-row treatment,
paid/overdue/draft badges, payment history and separate total/paid/balance are present.
Tabs/student filter share the upper row; status/Create invoice share the next row.
The exact screenshot composition was not found in retained Beta files searched;
`ContactInvoices` is an explicitly new shared composition of canonical primitives,
not a claim of recovered Beta source. Desktop columns stack on mobile, with table
scrolling internal. Fictional fixture amounts/records remain those of the existing
review adapter; screenshot sample records were not copied into operational data.
No new payment backend, production access, push or deployment was introduced.
Browser checks: `/private/tmp/billing-split-browser.cjs`; screenshot evidence:
`/private/tmp/billing-reconcile-{1440,390}-split-invoices.png`.
Security suite after this correction: 1,897/1,897 pass; TypeScript and scoped lint pass.

Owner follow-up: Create invoice now appears only inside Invoices. The selected
invoice uses a white, square-edged document sheet on a neutral preview canvas,
with school name when supplied and the retained Beta document's ruled table
composition/styles, rather than a rounded data-table card inside another card.
Selection, payment arithmetic, filters and form persistence contracts are unchanged.
Desktop/mobile rendered screenshots inspected; selected document stays within the
viewport and table scrolling stays internal. Evidence:
`/private/tmp/billing-document-browser.cjs` and
`/private/tmp/billing-reconcile-{1440,390}-document-preview.png`.

Further owner direction: normal student contact Funding is now a Billing subsection,
reusing FundingContactDetails and its existing actions. Legacy direct funding entry
opens that subsection; contacts without a billing account and the isolated funding-only
workspace retain their existing entry so funding does not become inaccessible.
The Funding subsection hides the account-wide student selector because the existing
funding case belongs to the current contact, not every sibling on the billing account.
Font audit at 1440/390: DM Sans, root 16px, table/buttons 14px and tabs 15px.
New preview totals had inherited 16px and its heading was 24px; corrected to 14px
document text/totals and the shared 18px heading, with 18px section gaps and 22px
page padding. No global font/control-size change. Browser evidence:
`/private/tmp/billing-funding-browser.cjs` verifies Funding empty/loading completion,
compact computed sizes, split payments and no clipping. Populated operational funding
actions were preserved by component reuse, not exercised against production.

- Shared `ContactBilling` now includes the two-column overview with next scheduled
  invoice, recent invoices/View all and compact subscription cards; subscription
  payer/method summaries; expandable invoices with paid dates and split-payment
  details; transactions with payer/method/reference; and arrangement columns for
  payer, method, frequency and next invoice. Existing instructor links and history
  controls remain. Show/Hide ended remains provisional.
- The existing invoice form now presents a document/editor composition, line-item
  table, optional bill-to selection, custom fields and multiline message. Existing
  create/draft/issue and cash-allocation contracts are retained. This extends the
  current shared workspace using canonical panels, fields, table and disclosure;
  it does not claim unchanged reuse of the older retained AccountWorkspace editor.
- Optional payer/arrangement capabilities default off. Production route does not
  expose them. Only the isolated localhost adapter supplies capabilities and handles
  those actions in memory. `lib/academy/contact-billing-review.ts` reuses existing
  Beta family identities and provides fictional invoices and receipts; no operational
  route imports it. Account holders exclude student payers in this fixture.
- `LiveContactPanel` owns drafts, keyed by tenant/account/entry student, with further
  account/student scope inside billing. Invoice/payment fields and request IDs survive
  billing close/reopen, cancel/re-entry and retries. Successful writes clear that
  form's draft. No localStorage, production draft writes or new confirmation flow.
- Isolated harness: `/private/tmp/breadcrumb-review/app/billing-reconcile-review/page.tsx`,
  served at `http://127.0.0.1:3320/billing-reconcile-review`. All intercepted billing
  writes apply an in-memory reducer; other mutations/external requests are rejected.
  `?unavailable`, `?error` and `?delay` exercise unavailable, failed and delayed reads.
  Harness changes remain outside the repository; fixtures and shared UI are tracked.
- Browser evidence at 1440px and 390px: populated overview, all five sections,
  expandable split invoices, arrangement edit/save, invoice draft save, partial cash
  payment, invoice/payment draft retention across billing return, and no page-wide
  overflow passed. Unavailable totals never displayed `$0.00`; delayed billing showed
  the skeleton without false empty data. Desktop/mobile overview, editor and
  arrangements screenshots inspected; table horizontal scrolling stays internal.
  Scripts/logs: `/private/tmp/billing-restoration-browser.cjs`,
  `/private/tmp/billing-restoration-browser.log`,
  `/private/tmp/billing-restoration-states.cjs`,
  `/private/tmp/billing-restoration-states.log`. Screenshots:
  `/private/tmp/billing-reconcile-{1440,390}-restored-*.png`.
- Verification: full security suite 1,896/1,896; focused billing regressions 11/11;
  TypeScript passes; scoped lint has no errors and one existing unused
  `openingContact` warning; `git diff --check` passes. Full suite preceded the final
  scope/document-table refinements; rerun recorded with final local verification.
- Remaining gaps: invoice-specific cash allocation is absent; cash still allocates
  by account/student. Production payer/method/arrangement persistence, Stripe,
  entire-contact/reload draft retention, schema/import reconciliation and enforced
  actual-data app mutation blocking remain unfinished. No actual-data app opened,
  production writes, migration, push, main merge or deployment occurred. Original
  screenshot parity and owner acceptance are not claimed by these checks.

## Events poster and shared People Picker — December 10, 2026

- Local implementation: Details and edit Review share the read-only poster (title/type, image, description, Where, When, Taught by). Staffing controls live in Edit event. Final edit Review uses Save & close without Continue.
- The shared `ParticipantPicker` now owns the optional Classes are for this person switch, adopted by Events and Bands. Off chooses a separate student. Drafts/selections survive toggles; contact-only creation does not manufacture a student. Search uses the same h2 treatment as Contact details. Relationship-only family pickers retain their existing behavior.
- Events exposes one Interested option alongside Waitlisted and Confirmed. Legacy Prospect rows display Interested, and legacy status writes normalize to interested. No data migration is required or applied.
- Contact creation and roster enrollment remain separate operations; roster failures retain the canonical student for retry. This flow does not establish family/account relationships. Staffing assignments continue saving immediately through the existing staffing API, independently of configuration Save & close.
- Verification: 1,622 security tests pass; TypeScript, changed-file lint and whitespace checks pass. Synthetic desktop/mobile (1440/390) checks exercise poster controls, staffing edits, final save exit, Calendar reopening, tenant/access restrictions, contact/student toggles and draft retention, contact-create failure and roster retry without duplicate identity creation. Screenshots reviewed in `/tmp/events-picker-screens`; browser/suite/type/lint logs use `/tmp/events-picker-*`.
- The original final-step loop was not reproduced before or after these changes; no causal fix is claimed. Database booking behavior is covered by existing transaction contracts and synthetic API/browser tests here, not a new production booking rehearsal.
- This remains local, unpushed implementation pending owner review. No deployment, migration or production writes are authorized by this pass. The isolated host is `/tmp/pulse-book-staff.M18KMc`, loopback port 3289. Its inherited shell has a missing logo asset; this pass preserves shell branding and does not claim that asset is repaired.

Canonical current index — December 7, 2026 (Pacific).
Repository authority: `/Users/brunowong/pulse/docs/repository-map.md`.

## Current owner outcome and boundaries

### Studio: the layout follows the photo — December 13, 2026 (local only)

- The template is no longer fixed: the composer can set `flyerPhotoShare` (25–65)
  to give the photo more or less of the artwork, and the canvas reflows the text
  around it. Stored designs validate the same range.
- The composer may ask for the photo itself to be extended when the subject does
  not fit its area; that request runs the existing image edit, and the extended
  photo replaces the current one.
- Alt text is gone from the design flow, including the export check and the AI
  field that wrote it.
- Commit `4b261e51` is local; the full suite, TypeScript and changed-file lint
  pass. Live at that commit, "Give the photo more space and keep the whole person
  in view." returned `flyerPhotoShare: 45` with `flyerPhotoY: 30` and the preview
  reflowed.
- Still missing: a subject cut-out, so a head cannot sit over the colored panel;
  `imageLayout: overlay` puts the whole photo behind the text instead. There is
  also no free zoom — showing more of a photo means generating an extended one.

### Studio composition sees the photo — December 13, 2026 (local only)

- The compose request now carries the selected photo crop. The route resolves it
  for the tenant, renders it to 768px, and attaches it to the model call at high
  detail, so framing, layout, text panel and focal X/Y are chosen from the
  picture. A crop from another school is never attached, and the rules forbid
  describing or identifying anyone in it.
- The model is asked to keep heads, faces and instruments whole and to set a real
  focal point rather than defaulting to the centre.
- The first Generate no longer reports "Regenerated: …"; it says
  "Your design is ready." Changed-field summaries are reserved for later runs.
- Commits `1972df5d` and `b81520c1` are local; 1,700 security tests, TypeScript
  and changed-file lint pass. Live at `b81520c1`: generating with a portrait photo
  returned `flyerPhotoY: 15` and the preview kept the whole head in frame, where
  the previous centred crop cut it. The status line read "Your design is ready."
- Limit: the renderer offers a focal point and a separate/overlay photo band, but
  no zoom. A picture whose subject does not fit the band can still be cropped, and
  the model cannot ask for more of the photo. Adding a scale control (for example
  100–140%) is the next step if framing still disappoints.

### Studio: manual styling as instructions — December 13, 2026 (local only)

Owner direction: manual styling is not an instant style edit, it is "the prompts
given to the regeneration". Regenerate must apply the prompt, the presets and
the photo change together, and the screen must say what it did.

- Manual styling now holds pending values. Choosing art style, spacing, a
  background or an accent color changes nothing on the canvas until Regenerate;
  the panel says "Applied when you regenerate." Those pending values are sent as
  plain instructions beside the prompt, and only the values the user changed are
  forced on the returned design, so AI keeps the rest.
- Regenerate requires something to act on. With no prompt and no changed
  styling it explains that instead of spending a request; a first Generate always
  composes from the setup. A regression in `aec3832e` applied the regenerate guard
  to the first Generate and blocked it with "Describe a change or adjust the
  manual styling, then regenerate."; `bdae3975` limits the guard to regeneration
  and was checked in the browser, where the first Generate now sends its request.
  After a successful
  run it reports what changed, or that AI kept the design.
- The photo joins the same regenerate. The composition schema gained a
  `photoChange` instruction that never lands on the draft: when the model decides
  the request changes what the photo shows, the editor runs the existing
  image-edit path and saves the result under the source photo's existing
  approvals. The per-edit consent checkbox, photo naming, before/after previews
  and approval note are gone, so a photo now reaches OpenAI under the approval
  recorded at upload.
- Template: Change template stays available after generating and triggers a
  regenerate. Details/Platform sits directly below Template. The call-to-action
  footer-band checkbox is gone; placement is the model's choice. The headline
  option now reads "Uppercase headline with the last line in the accent color",
  which is what the renderer does.
- Alt text is written by AI from the flyer copy after a successful regenerate
  (new `flyerAlt` field, 160 characters); the photo pixels are still not sent.
- Commit `aec3832e` is local. 1,699 security tests, TypeScript and changed-file
  lint pass. Browser review at that commit: the pending presets do not move the
  preview, "Applied when you regenerate." shows, Edit photo and the CTA band
  checkbox are gone, and an empty regenerate explains itself instead of calling
  AI.
- Not verified: a real regenerate, photo change or alt prefill on this build.
  The staging tenant's daily flyer AI allowance is spent, so the compose route
  answers `429 This school has reached its daily flyer AI allowance`. That
  message is what the owner saw as "nothing happened" on the earlier build.
- Review unblock: the pilot limit is 10 AI flyer actions per school per day
  (global singleton `headliner_ai_limits`). Staging's demo tenant had used 11, so
  a per-school override was written for that tenant only
  (`headliner_ai_school_limits`: daily_suggestions 40, daily_edits 15). Revert by
  deleting that row. The 10/day default still applies to pilot schools and is a
  product setting to review.
- After the override, the live loop was verified at `6598115d`: Generate produced
  a design, alt text filled itself from the copy, a prompted regenerate and a
  preset-only regenerate both returned 200 and reported what changed. No photo
  edit ran, because those prompts did not ask to change the photo.
- Open: owner confirmation that photo edits may run under the upload approval;
  whether manual styling should only appear after the flyer is approved; moving
  platform sizes into an export step with several platforms.

### Studio generate flow follow-up — December 13, 2026 (owner-directed, local only)

Supersedes parts of the section below: setup layout, photo actions, alt text,
copy polishing and the refinement controls.

- Setup is one centred column with no preview and no side panel. Templates are
  chosen inline as cards; choosing one no longer opens a drawer. The template
  cannot be changed after a design is generated.
- The photo panel drops the upload-approval sentence and keeps a single Replace
  photo action once a photo exists. Alt text belongs to the finished flyer, so it
  appears in the generated editor rather than at upload, and uploading no longer
  fills it. Student photos are never read by AI for a description; the suggest
  route refuses student-photo crops by design.
- One AI Polish button reads the headline, supporting text and call to action
  together through the new `flyerContent` field on the generate route, with the
  house writing rules (sentence case, no exclamation points, no urgency) and
  100/240/140-character limits. A reply that drops supplied copy is refused.
- Generate is one large button; while it runs the form is replaced by a loading
  panel. A large Regenerate button sits under the prompt in the generated
  editor and composes from the settings already chosen.
- Regenerate was reported as doing nothing. The cause was the button being
  disabled until the prompt had text; it now runs with an empty prompt.
- Art style and text spacing use named presets (Straight/Balanced/Playful,
  Tighten/Balanced/Widen) instead of range sliders. Platform details sit behind
  Edit platform details after generation.
- Commits `5257f791`, `efe8f8f5`, `26075ba1`, `b4a51eff`, `58da878b` are local.
  1,697 security tests, TypeScript and changed-file lint pass. Staging review at
  commit `58da878b`: setup and generated layouts render as described; Generate,
  AI Polish and Regenerate each returned 200; Regenerate is enabled with an empty
  prompt; the Tighten preset reports a pressed state; mobile has no horizontal
  overflow.
- Still open: the live polish reply has not been re-read since the house rules
  were added; this staging brand still has no palette colors, so the Colors step
  is hidden; the owner has not accepted the screens; nothing is exported,
  published, pushed or deployed.

### Studio design flow — December 13, 2026 (owner-directed, local only)

The owner rejected the template-first entry and the always-visible refinement
rail. A new design now opens directly in the editor in setup order: Template,
Colors, Platform details, Photo, Content, then one **Generate** button. New
designs carry `flyerGenerated: false`; older saved designs without the flag are
inferred from template, photo and headline so they reopen in the editor rather
than setup.

- Setup shows no live preview, no manual styling, no art-style or individual
  color controls, no photo-position sliders and no text-spacing controls. The
  headline and supporting text use the existing AI Polish path, which already
  reads saved brand voice; the `generate` route now accepts `headline` and
  `supportingText` with 100/240-character limits.
- Photo upload shows the shared `LoadingSkeleton`, then a thumbnail with Replace
  and Remove. Photo-content editing stays in the separate, explicit,
  consent-gated Edit photo flow and is offered only after generation.
- After Generate the editor shows the preview, Refine design with a prompt,
  Manual styling (art style, individual background and accent colors),
  Headline emphasis and spacing, and Edit photo.
- Generate runs the existing budgeted `compose` action: it arranges the uploaded
  photo, copy and template. It does not create a new photographic image.
- Commits `e940827d`, `76ffcf64` and `1cb4462b` are local. 1,694 security tests,
  TypeScript and changed-file lint pass.
- Staging review on loopback 3294 (commit `1cb4462b`, staging database, private
  env): setup rendered without a preview; template choice, photo thumbnail and
  Generate worked; Generate returned 200 in 3.7s and switched to the generated
  editor; Save then Open design reopened the generated editor with the saved copy
  and no Generate button. Desktop and 390px mobile had no horizontal overflow.
- Gaps: this staging brand has no usable palette colors, so the Colors step is
  hidden and Manual styling offers only the current white background and brand
  accent. A real palette needs the school's Brand colors. Generate requires a
  template, a valid size, a photo and a headline. Browser review created three
  synthetic photo records and one saved test design in the staging demo tenant,
  and there is no delete path for those photos. The private review env needed
  `HEADLINER_FLYER_AI_ENABLED=1` and the OpenAI key added locally.
- Outstanding: owner UX acceptance, exported artwork of a generated design in
  this slice, and any publication of the new flow.

### Owner Events unified list and focused editing — December 10, 2026 (local only)

- Owner approved navigation-free create/edit, reusing EnrollmentLayout and the
  existing dashboard navigation suppression. Five steps, Save & close, validation,
  failed-save retention and unsaved-navigation guard remain. Existing-event saves
  reopen refreshed Details; draft saves return to the list.
- One Events table contains saved events and drafts with clickable names and
  Open/Continue. Current stored lifecycle is Scheduled/Cancelled plus Draft;
  Live/Enrolling requires separate lifecycle semantics and is not fabricated.
  Draft summary API currently omits type/dates, so those cells remain blank.
- Readable ordinal date ranges and 12-hour schedule summaries preserve selected
  weekdays. Saved overview uses rounded image corners, larger medium-weight
  description and responsive two-column metadata. Owner review description has
  three sentences. Counts align with Add participant, with responsive wrapping.
- Ages/capacity reuse NumberStepper; blank age limits remain unrestricted until
  edited, with suggested 3/10 placeholders and first-click values. Opening or
  saving an old event does not silently add age restrictions.
- Instructor selector labels now target their buttons. Editor shows configured
  event staffing target and selected instructor avatar/removal; it preserves one
  instructor per session in the saved configuration. Existing database behavior
  validates named staff against event availability and uses event-wide assignment.
  Multiple-per-session editing and session-specific staffing are not implemented.
- Calendar event reopening and teacher-slot Event entry are within the local
  review harness; other booking APIs fail closed. A missing tenant in an unsupported
  review request now returns an error instead of crashing the browser adapter.
  This is synthetic event-booking evidence, not general lesson/payment integration.
- Working-tree suite: 1,616 passing tests; TypeScript and changed-file lint pass.
  Initial 1440/390px browser workflows and owner fixtures pass. Final and committed
  evidence follows separately. Logs: `/tmp/events-unified-{suite,types,browser}.log`;
  screenshots: `/tmp/events-unified-screens`. Existing missing review logo remains.
  No hosted access, migration, production writes, deployment or push authorized.

- Implementation `733d48a3` verified in clean detached checkout
  `/tmp/events-unified-committed`: all 1,616 tests and TypeScript exit 0.
  Changed-file lint and whitespace checks pass. Committed browser runner records
  both 1440/390px workflow and owner-fixture PASS, including draft-name editor
  entry, focused layout, saved-event return, readable schedule and Calendar entry.
  Desktop/mobile overview, session, unified-list and participant screenshots
  inspected separately; `/tmp/events-unified-final-browser.log` also exits 0.
  Evidence: `/tmp/events-unified-committed-{suite,types,browser}.log` and available
  `.exit` files. Review Chrome ready in `/tmp/events-unified-owner.log`.
  Session check confirms this commit is unpublished. No acceptance or release
  claimed. Draft type/dates remain unavailable in list summaries; session staff
  selection is one person per session and does not replace the event-wide roster.

### Owner Events layout review — December 10, 2026 (local only)

- Owner requested breathing room throughout saved details and the five-step
  editor; image/description together, event name first, Replace image with inline
  file requirements, shared staff dropdown, aligned instructor avatar/removal
  rows, capacity increment/decrement, inline room additions, free-event toggle,
  stronger payment and policies/forms hierarchy, and an unboxed Participants tab.
- Operational editor field stacks depended on a prototype-shell CSS variable
  absent from the operational host. Editor sections now use spacing tokens
  directly. Existing schedule, validation, save/resume and failed-save behavior
  remain; no schema or booking-authority changes are part of this pass.
- Saved-event staffing uses the canonical MultiSelect and Avatar. Multiple
  assignments save sequentially using each returned revision. Successful earlier
  assignments stay visible if a later assignment fails; unsaved choices remain
  selected. Session configuration still stores one teacher and the selector
  preserves that limitation; session-specific staffing remains unfinished.
- Bands and Events share ParticipantPicker. Events remains existing-student,
  single-select; Bands additionally supports new contacts and multiple selection.
  This pass does not claim complete parity between those adapters.
- Owner fixture adds three event types, confirmed/waitlisted/prospect/interested
  participants, a real local image and a resumable draft only in its intercepted
  window. Production catalogues and identities remain unchanged.
- Draft saving/resuming already exists. Owner also requested event deletion;
  cancellation/reservation release, roster/payment consequences and audit-history
  retention need a bounded decision before a destructive action is implemented.
  Payments and public publishing remain gated. The proposed separate schedule
  card is deferred; existing schedule structure is preserved.
- Working-tree checks: 1,614 security tests, TypeScript and changed-file lint
  passed. Desktop/mobile browser workflow passed at 1440/390px; final adjusted
  owner fixture and committed-tree checks are recorded separately below when run.
  Evidence: `/tmp/events-ui-{suite,types,lint,browser}.log`; screenshots:
  `/tmp/events-ui-screens`. Owner acceptance and release authorization remain open.
  No push, deployment, hosted access, production migration or production writes.

- Exact implementation commit `23fa5d27`: clean detached checkout at
  `/tmp/events-ui-committed-check` passed all 1,614 tests and TypeScript (both
  recorded exit 0). Changed-file lint and diff whitespace checks pass. Browser
  runner from that commit passed 1440/390px workflows and owner-fixture checks
  against the isolated host with the same changed components. Desktop/mobile
  screenshots inspected for overview, sessions, staffing and participants.
  Evidence: `/tmp/events-ui-committed-{suite,types,browser}.log` and `.exit` files.
  Review Chrome relaunched successfully; `/tmp/events-ui-owner-localhost.log`
  records LOCAL REVIEW READY. File requirements wrap on narrow mobile screens;
  they stay beside Replace image where width permits. Existing isolated-host
  missing logo remains outside this batch. Session check confirms the commit is
  local and unpublished; no issue is closed or owner acceptance claimed.

### Event service-role and full-state rollback verification — December 9, 2026 (local only)

- Added direct service-role saved-edit checks without granting the role direct
  event/draft table updates. The test reads saved configuration through the real
  draft authority and saves through the real editing authority; successful edits
  retain both confirmed participants. Earlier owner-executed edit assertions stay
  as additional checks, with this new role-specific coverage recorded separately.
- Both booking and saved-edit availability checks leave every public application
  table's rows unchanged, including timestamps, draft/event/staffing audit history,
  reservations, participants and identity records. A temporary fixture-owner
  snapshot helper supplies assertions only; writer calls execute as service_role.
  No extra runtime grants or product changes were made.
- Rejected staff-availability, capacity, stale-revision and reader-permission edits
  preserve the same full application image. A successful edit preflight followed
  by a separate intervening room booking is rejected on save, with full-state
  equality against the post-intervention snapshot. Save independently revalidates;
  preflight holds no reservation. This sequential interleaving check does not
  claim coverage of simultaneous database sessions.
- Reproducible command: `node scripts/security/check-event-editing-migration.cjs
  pulse-rehearse-68613 event_actions_verified_1209`. Expanded integration passes
  both before and after the existing function-only recovery/reinstall rehearsal.
  Evidence: `/tmp/events-role-atomicity.log`. Existing Docker container uses bridge
  networking; these checks use only docker exec against synthetic fixtures and
  do not load environment credentials or connect to a hosted database.
- Remaining visible Calendar chooser-verdict and Prospects changes need an
  owner-approved interaction scope. This test-only batch does not implement
  session-specific registration/staffing, change UI, enable checkout/publishing,
  establish hosted compatibility or authorize release. No production access,
  migration, write, deployment or push.

### Event migration safety and Calendar entry review — December 9, 2026 (local only)

- Reproduced an installation defect in migration 011 using a changed synthetic
  booking predecessor: its INSERT fragment drifted, the migration succeeded, and
  the generated edit function lacked the confirmed-roster capacity guard.
  Migration 011 now requires every replacement fragment exactly once, correct
  boundary order, and both deferred-room fragments supplied by migration 010.
  This is a changed migration artifact; previous hashes/approvals do not apply.
- Docker-only runner: `node scripts/security/check-event-editing-migration.cjs
  pulse-rehearse-68613 event_actions_verified_1209`. It clones the synthetic
  template and reconstructs the actual 009 booking function plus 010 changes.
  Missing 010, nine changed fragments and a repeated fragment reject atomically;
  installed function definitions/grants remain unchanged after rejection.
  Canonical install/reinstall, unchanged booking authority, restricted execution,
  pinned search path, and the complete service-role event integration pass.
  Evidence: `/tmp/events-safety-migration.log`.
- Instructor-column Calendar entry passes at 1440px and 390px: open an available
  teacher slot with the keyboard, choose Event, retain tenant/instructor context
  in main-app Events, select the saved event and see that instructor preselected
  in staffing. Existing Calendar reopening and save/remove staffing checks still
  pass. This proves navigation/selection, not automatic assignment or prefilled
  event dates/times, and does not close the broader chooser-verdict criterion in
  Calendar › ODE-77. Product UI is unchanged. Evidence:
  `/tmp/events-safety-calendar-browser.log`. All 1,614 security tests and changed
  script lint/syntax checks pass (`/tmp/events-safety-suite.log`).
- **Migration-specific recovery:** before a separately authorized installation,
  capture exact installed booking/update/check definitions, owners and grants,
  migration-ledger state and fresh recovery evidence. Apply only reviewed
  prerequisites and this exact artifact inside the approved transaction. A
  predecessor rejection requires rollback and review; never bypass the guard or
  rewrite an installed predecessor merely to satisfy it.
- **After commit:** hold event-edit/availability callers before recovery. Prefer a
  reviewed forward correction. If 011 was newly installed and removal is required,
  the rehearsed schema-only path drops check then update by exact signature,
  without CASCADE; preserve all event/draft/roster/staffing/session/audit tables,
  the booking authority and earlier migrations. If functions predated installation,
  restore their captured definitions/owners/grants instead of dropping them.
  Reconcile any ledger entry explicitly. Docker removal/reinstall and integration
  rerun passed. This does not undo successful event edits or prove hosted recovery;
  recover affected records only under a separately reviewed plan. Application
  rollback must retain 010 deferred-room compatibility and must not replay bookings
  or discard saved configurations.
- Owner-review batch: saved-event edits and failed-save retention; deferred room
  assignment and conflict rejection; Calendar instructor-column entry and saved
  event reopening; identity-preserving event opportunities. Existing Prospects
  presentation gaps below remain disclosed, without UI changes. Event-wide
  registration/staffing remains the supported scope; session-specific operations,
  checkout and public publishing remain excluded. Production compatibility,
  approved recovery scope, deployment/migration approval and owner acceptance
  remain open. No push, deployment or production access/write in this batch.

### Events follow-up verification — December 9, 2026 (local only)

- Contacts › Prospects displays an enrolled student's event interest under
  Service inquiries with the existing Enrolled badge. The actual list/detail
  handlers resolve the canonical person; opening the opportunity preserves
  lesson enrollment and performs no write. Existing-student event interests
  contribute to inquiry totals without creating a net-new-contact notification.
  New regressions cover separate event scopes, foreign-tenant exclusion, closed
  opportunities and unavailable identity verification. Creation deduplication
  remains covered separately by the event SQL integration checks; the new browser
  test starts from saved opportunities and does not prove creation persistence.
- The complete sample Bands membership workflow passes at 1440px and 390px:
  band formation, participant Actions menu, enrollment, simulated subscription,
  confirmed membership and student record projection. The previous blockers were
  stale browser selectors: the final action is Form a band, and lesson scheduling
  now uses the shared bookable-slot surface and inline teacher selector.
  Paid and pay-later lesson bookings also reach the sample family portal at both
  widths. No product UI was changed to repair the harness.
- Saved-event edit/deferred-room browser checks were rerun at both widths.
  Screenshots are in `/tmp/pulse-events-followup-screens`; event-editor and
  Prospects screenshots were inspected. Prospects retains presentation gaps:
  the active shared detail panel has no canonical Contacts link or enrolled-record
  attribution, source attribution displays the raw source-form value, and mobile
  shows duplicate Previous/Next footer controls. These are recorded for owner
  review; this verification batch does not approve or change that UI. The isolated
  review host also retains its missing logo asset.
- Evidence: `/tmp/events-followup-{suite,full-v3,events,prospects-v2}.log`.
  New reproducible checks: `operational-event-prospects.test.cjs` and
  `operational-event-prospects-browser.cjs`. Synthetic data and local checks are
  engineering evidence; owner acceptance and production compatibility remain open.
  No push, deployment, production migration or production write. Checkout stays
  gated under **Billing › ODE-90**; session-specific registration/staffing and
  migration 011 predecessor/release review remain outstanding.

### Saved Events editing — December 9, 2026 (local implementation)

- Staff can open **Edit event** from a saved scheduled event and use the same
  five-step editor. Save & close and Save & return update the booked event;
  failures retain entered values. Rooms may remain **To be assigned**, be assigned
  later, or be changed through that editor. No replacement form was introduced.
- Migration `202612090011_operational_event_editing.sql` adds revision-checked
  updates under the existing scheduling locks. Room conflicts, closures and
  assigned-staff availability are revalidated transactionally. A failed edit
  retains the previous configuration, room reservations, staffing and audit state.
  Participant identities, registrations, enrollment and prospect history remain.
  Capacity cannot drop below the confirmed roster count. Existing staffing targets
  remain the booking's saved target; changing catalogue defaults does not reset it.
- Event-details edits trigger a debounced availability preflight using the same
  writer in an always-rolled-back subtransaction. No preflight draft, reservation,
  assignment or audit writes persist. The check takes scheduling locks briefly;
  there is no recurring polling. Save always checks again. Configured combined
  room capacity produces an early warning; it does not redefine roster capacity.
- Staffing remains event-wide. Existing assignments follow schedule/location edits
  and retain their identity. Removing staff uses the established staffing controls;
  unchanged editor teacher values do not restore an instructor removed there.
- Local checks: 1,609 security tests, TypeScript and changed-file lint passed.
  Docker integration checks passed for deferred assignment, room-conflict rollback,
  stale/unauthorized edits, preflight rollback, assigned-staff rescheduling and
  unavailable-staff rejection, confirmed-capacity protection, roster/prospect
  preservation and retained instructor removal. Synthetic browser flows passed at
  1440px and 390px, including saved-event editing and failed-edit draft retention.
  Screenshots were inspected at both sizes; the isolated host has a pre-existing
  missing logo asset. These are local engineering checks, not owner acceptance.
- No push, deployment, production migration or production write. Migration 011
  follows 009/010 and is Docker-only so far. Contacts Prospects presentation and
  full Bands menu workflow acceptance remain open; the earlier broad harness
  blockers have not been resolved by this batch. Checkout stays gated under
  **Billing › ODE-90**. Session-specific registration/staffing remain unfinished.

### School setup, and one design system — December 6–7, 2026

Shipped to `main` across the day: the Services screen became a table grouped by lesson
format with multi-class editing, a class can carry its own price per length, ages are
"All ages" unless a range is chosen, and a school's lesson lengths are set once in
School details (`lib/school-setup-content.ts:184`) and read by both the service editor and
the plan editor. `components/academy/ui` now holds **54 files, all re-exports**: no
component in the estate exists twice.

- **Platform › ODE-69** is finished in code and closed as Done on 7 December. Its gate,
  `scripts/security/shared-ui-single-source.test.cjs`, fails on a new copy and on a stale ledger
  line, and the ledger (`KNOWN_COPIES`) is empty. The four behavioural differences it stopped on
  — `SlidePanelHeader`, `SlidePanel`, `DataGridTable`, `NotesSection` — converged in `f0d6e25`,
  `2737c99` and `f14f0f0`. Measure it: 54 files, 54 shims, 0 duplicates, 0 without a counterpart.
- Verified locally on the committed tree: `node --test scripts/security/*.test.cjs` runs
  **1,492 tests, 1,491 passing** (measured at `08f91eb`, which added two Contacts tests). The single
  failure is `website-content.test.cjs`, which imports `/headliner-app/src/lib/websiteContent.js` —
  a separate checkout absent here. It failed identically before this work, so it is an environment
  gap, not a regression. **Not verified: any screen in a browser, and no deployment.**
- **Enrolment promotion and `Platform › ODE-70` landed together** (`401e4ac`). The prototype
  composer (303 lines) and the third copy that owned its own noindex route (159 lines) are gone;
  four prototype screens now render `components/enrollment/StaffEnrollment`, which uses only
  `@/components/ui` and the real schema through `/api/academy/enrollments`. The rules module has
  one owner, `lib/enrollment/academy-staff-enrollment.ts`, with the prototype path reduced to a
  re-export. `scripts/security/enrollment-single-source.test.cjs` keeps it that way, and it was
  checked by restoring a copy and watching three of its four tests fail. `tsc` clean; suite
  **1,496 tests, 1,495 passing**. **Not verified: the demo in a browser** — the four screens now
  render the newer composer, and two error strings say "account holder" rather than "parent or
  guardian".
- Fixed earlier the same day, and worth not repeating: `84ceea3` grew the demo timetable to four
  months, which seeded November–December lessons itself, so `expandPreviewCalendar` no longer
  minted the `demo:enrollment-1:calendar:2026-11-16` ids that eleven tests hard-coded. `85f518b`
  resolves lessons by meaning and checks the refusal contract where it now lives.

Open, precisely:

- **Onboarding › ODE-68** has three assumptions left, all in the preview path. The enrolment
  length dropdown still offers 30/45/60 when the school's services have not loaded
  (`components/enrollment/StaffEnrollment.tsx:314`, and its beta-source twin), and the preview
  validators hardcode the same three (`lib/academy/academy-family-preview.ts:462,476`,
  `lib/enrollment/academy-staff-enrollment.ts:16`, beta-source twin). Configured services already
  validate against their own `durations`, so the product is right and the fallback is what remains.
- **Onboarding › ODE-64** criteria 1, 2 and 4 hold: the editor shows the switch and the two
  inputs, and a class with no range reads `All ages`. Criterion 3 — the range visible wherever a
  service is shown to a family or quoted by an assistant — has no consumer at all; nothing
  outside the setup editor reads `minAge`/`maxAge`.
- **Scheduling › ODE-30** stays where its own comments put it: the calendar reads real lessons from
  `operational_calendar_occurrences` while every reschedule writes to the workspace blob, so the
  first step is the owner's decision that the database is authoritative, not code.
- **Contacts › ODE-39** got its read pattern fixed and its real gap named. The family endpoint
  ran seven independent reads as four, then three in series, and it counted archived funding
  cases as funding where the flat endpoint does not, so the two views could disagree. Both are
  fixed and tested (`scripts/security/contact-family-page.test.cjs`, 27/27). What remains is
  criterion 2: the route still reads the whole tenant and slices a page in memory, because the
  filters read enrollments and the search is fuzzy in JS. Moving that into a database function
  needs a live database and a Docker rehearsal, neither of which exists in this checkout.
- `academy-staff-enrollment.ts` exists twice and the copies have drifted (`lib/enrollment/` carries
  `levelId`, takes the configured services and validates against their `durations`;
  `lib/academy/` has neither and falls back to 30/45/60). **Resolved 7 December**: one owner
  module, the prototype path is a re-export, and `Platform › ODE-70` is closed. The hardcoded
  30/45/60 that `Onboarding › ODE-68` objects to now has a single home instead of three.

### Family panel delivery — December 4, 2026

Shipped to `main`: the family group opens from one family read instead of two roster
downloads, a saved account holder appears on the profile card without reopening it,
and the family group is a real table rather than the `ParentFamilyGroup` prototype.

- `/api/contacts/family?account=…` returns the family's own members with the
  relationship each was saved with (`student_accounts`), so the panel no longer falls
  back to `/api/contacts`. `/api/contacts/search` gained `students=1` and returns
  `student_id`/`family_revision`, so `ParticipantPicker` searches server-side and the
  roster never leaves the database.
- The profile card takes the row from the save response (`personId`) and drops it on
  removal; no refetch.
- `LiveFamilyManagement` renders `ResponsiveDataTable` (name, relationship for
  dependents, three-dot actions) and no longer imports from `beta-source`.
- Verified locally: `npx tsc --noEmit`, `npx next build`, and 1,662 tests on the
  committed tree in a detached worktree. **Not verified: any deployment.** There is no
  Vercel CLI or token in this environment, so the built deployment has not been seen;
  the project is `prj_OO09YuAkOCsoKP5iVmcrbYyoBf2q` (team
  `team_yN0JZtYeEhxuTqYCBl30BWV8`).

Open: the section header keeps the shipped `Add student` and `Manage account
holders` entry points — the owner reviewed the table and chose to leave them as
they are, so no student-or-holder chooser was added.

### What December 4 taught — rules that outlived the bugs

Each of these cost hours today and would cost them again.

1. **A filter chooses which rows match; it must never decide which people exist.**
   Account holders have no student row, so filtering rows before grouping deleted both
   adults from the family they hold. The family fell back to its child as the header and
   the co-holder vanished from the list. Filters and searches narrow the *result*; the set
   used to group, resolve a parent or display a member is the whole family.

2. **Store what a person says; derive what the system concludes.** `relationship` is a
   description staff read (Child, Spouse, Friend). "Dependent of the holder" follows from
   the account and must not be a stored value competing with it. I collapsed the field to
   two words, which would have thrown the description away — the same mistake as inventing
   one.

3. **One value, one declaration.** The same relationship list existed in five places
   (panel, leads, API gate, database function, importer) with four different vocabularies.
   They did not drift because anyone was careless; they drifted because nothing forced
   them to agree. One `lib/` declaration now feeds all of them, and a test fails if they
   diverge.

4. **Never merge a narrower payload over a list row.** The single-contact endpoint carries
   no holder link. Merging it wholesale emptied the family behind the panel the moment a
   name was clicked. When patching a row from another endpoint, keep the fields the list
   owns unless the payload actually supplies them.

5. **A guard in front of a route is not evidence about the route.** I "confirmed" a
   deployment had an endpoint from a 401 that middleware returns for every `/api/` path.
   Presence and absence are proven by the handler's own answer, never by the thing standing
   in front of it — the same lesson as searching for a keyword and concluding a feature is
   missing.

6. **Data repairs follow one procedure, or they create a second mess.** Classify, hold the
   ambiguous back for a human, guard every statement, then re-run the classifier and expect
   zero. It worked twice today (Opus guardians, 57 headless families). The one time I
   drafted deletes before inventorying every reference, fourteen child links would have
   been orphaned.

7. **A classification rule is a hypothesis.** `(2nd Card)` looked like import debris and is
   a real Opus workaround for paying different lessons with different cards. Confirm a rule
   against the owner's world before it deletes anything.

**Pending owner action:** `20261204_empty_account_shells.sql` (19 shells),
`20261204_tallman_smith_merge_and_shells.sql` (two households, five shells), and
`202612041300_one_relationship_list.sql` — which must be applied *before* the app deploy,
or *Grandchild* and *Friend* are refused by the installed function.

### The Rudha family is one account — December 4, 2026

Two accounts were both named "Lorena Rudha", so the family was in two pieces: one held
Lorena (primary) and Bruno Wong (co-holder) with Lorena's own enrolment, the other held
Lorena alone with Noah (a minor). `family_account_links` was empty, so nothing tied them
together and the table showed Noah's account, where Bruno was never written.

Merged by the owner from `supabase/data-fixes/20261204_merge_duplicate_lorena_account.sql`
— one guarded transaction: Noah's student row and its `student_accounts` link move to the
account that already has both adults, his relationship is written as `Dependent`, the
duplicate's holder row and account are removed, and the family's phone moves across
because the surviving account had none. Verified after: one Rudha account, holders
{Lorena (primary), Bruno (co)}, students {Noah (Dependent, minor), Lorena (Dependent)}.

Two rendering faults had hidden this even before the merge:

- `families` sent `account_holders: []` for an account with no holder rows, which the
  table reads as "there are no adults" — so a family whose adult was never created drew
  only its student.
- Only display-only holder summaries became rows, so a co-holder who exists as a person
  was never listed at all. A person-backed co-holder now gets a row.

What the table renders from the merged rows, using the page's own member logic:

```
family row: Lorena Rudha
   [account holder] Bruno Wong  <bruwong@gmail.com>
   [student]        Noah Wong
```

Open: Lorena's own `student_accounts.relationship` still reads `Dependent` while she is
the account's primary holder. It does not affect the list — she is the family row — but
it is wrong wherever that field is shown. `Self` is what the enrolment path writes for a
contact who is their own payer; not changed here because the owner only ruled on Noah.

### The headless families get their adults — December 4, 2026

Run by the owner from reviewed SQL: `supabase/data-fixes/20261204_headless_family_holders.sql`
(57 calls, generated by `scripts/migrations/repair-headless-family-holders.mjs`).
Accounts with a holder went **167 → 224**; accounts with nobody on them went **102 → 45**,
and those 45 are exactly the ones the classification held back (24 with no students on
the account, 16 named after their own student, 5 import debris such as
`Kerry Blagg (account)`). 55 people were created with `custom_fields.source` =
`family-repair`; 2 existing people were linked.

The families now read the right way up, checked against live rows with the real
grouping code rather than asserted:

```
"cecilia gutierrez" → Cecilia Gutierrez   parent=Cecilia Gutierrez
   members: Cecilia Gutierrez, Ava Gutierrez
"karla wells"       → Karla Wells         parent=Karla Wells
   members: Karla Wells, Evelyn Wells, Oliver Wells
```

These were the families whose adult existed only as a name, email and phone on the
account: the roster import created the account from its account-holder columns and never
attached anybody, so the table drew the student as the family row and the adult beneath
it as a display-only holder. Search by the adult's name therefore went through the
assistant, which is where the ten-second waits came from.

The adult-only trigger refused nothing, and the adult-only rule is unchanged. Demoting
or replacing one of these holders stays possible; installing a learner does not.

### A roster import arrives with its adult — December 4, 2026

The CSV roster import created the family `accounts` row from its account-holder
columns and never wrote `account_holders`, so every family it created arrived with
nobody on it — the same shape the Opus backfill had to repair by hand.
`app/api/contacts/route.ts` now collects the families its file names and, after every
row exists, links each adult through `ensure_family_guardian`: exact email first, else
the exact normalised name, never a near match; it only creates what is missing and
links, never repoints or updates.

- A file with no account-holder columns is unchanged. That account is the student
  themselves, and no adult is invented for them.
- Collected and linked after the row loop, so an adult who also appears in the same
  file is matched to the person the file created rather than duplicated.
- A holder the database refuses (a minor can never hold an account) is logged and the
  import still completes; the students in the file are already saved.

Verified locally: `npx tsc --noEmit`, `npx eslint` on the route and the test, the six
guardian tests including the new roster one, the 113 tests that read this route, and
`node --test scripts/security/*.test.cjs` at 1,447 passing with `npx next build` clean.

Open: families created by past roster imports are still headless. This stops new ones
and is not a backfill — repairing the existing ones needs the same dry-run-then-review
treatment the Opus accounts got.

`202612041000_fix_ensure_family_guardian_email.sql` is installed on production — the
owner checked the live function definition on December 4 and it carries the renamed
`v_email`. Both imports can pass an address, so the adult is matched by email rather
than falling through to the `account holder not linked` warning.

The `account_holder_must_be_adult` trigger is also installed on `account_holders`
(confirmed the same day), so a minor cannot hold an account through any path —
imports, pickers, the family panel or hand-written SQL.

### Prototype decoupling, Tier 1 — December 4, 2026

Inventory of what remains, with the owner's two calls recorded (leave the Beta calendar,
bring staff avatars into production): `docs/prototype-inventory-20261204.md`.

The server layer no longer reaches into the prototype tree. `setup-content`,
`academy-scheduling-policy`, `academy-catalogue-settings` and
`administrative-time-duties` moved to `lib/` (`school-setup-content`,
`scheduling-policy`, `catalogue-settings`, `administrative-time-duties`); the Beta
paths remain as re-exports so every prototype importer is untouched. `lib/`,
`app/api/**` and the ten routes that consume them now import from `lib/`. One
type-only import remains (`lib/band-creation-draft.ts` → `WorkflowDraft`), which
carries no runtime dependency; `staff-avatars` in `identity-map` is a separate
surface and is not part of this tier.

### Delivery priority — school settings only (November 29, 2026)

Owner correction: the agent expanded ODE-18, not the owner. Linear's current
description now restores the original save → leave → reopen settings boundary.
Recurring subscription changes, main Contacts/Calendar integration, pupil-review
placement and migration 016 provisioning are not additional ODE-18 closeout gates.
Preserve their work/evidence without automatically expanding ODE-19 or ODE-6.
Existing issue statuses and dependencies remain unchanged.

The owner then directed us to stop the small-case audit and move toward delivery.
Do not resume isolated materials/PDF cases or adjacent integration as the next
step. No application change was made for the newly reproduced PDF-read race;
that finding is not a newly approved delivery gate.

Next work is a bounded school-settings release selection, compatibility and
recovery review, followed by explicit release and named signed-in write acceptance
approval. The broader historical release proposal below is not the scope authority.
A settings-only static inventory selects the existing school route, app/dashboard
layouts, workspace API and candidate 003, without Staff/Calendar HTTP roots or
duty qualification/catalogue SQL. It has no unresolved imports or reported
unapproved-Staff import blocker. This removes the earlier broad inventory's Staff
blocker from this narrower selection; it does not certify an artifact or runtime
exclusion. Shared DemoWorkspace still brings conservative dependencies.

Evidence: `/private/tmp/pulse-ode18-settings-only-inventory.json` (575 files,
one SQL input). This is not an immutable application build, hosted predecessor
check or permission to install candidate 003. Existing booked-work protections,
direct-write risk, exact recovery and production approval still apply. The
41 focused settings persistence/identity/logout tests passed this continuation;
no new signed-in acceptance, deployment, commit, push or hosted access occurred.

### Implementation issues and standing corrections — November 29–30, 2026

Recorded because the same mistakes repeated across releases. Each entry is a symptom, its cause,
and the rule that now applies. These are engineering corrections, not product decisions.

1. **Settings page crashed with "Application error".** A `useMemo` was added below the shell's
   loading `return`, so the first render used one hook fewer than the next (React #310). Cause:
   hooks placed after an early return while wiring calendar availability. Rule: hooks stay above
   any conditional return, and every render-path change needs a loading → loaded render check.
   Two earlier "fixes" (partial-setup normalisation, error surfacing) were attempted before the
   error message was captured; one is retained as genuine robustness, neither was the cause.
   Rule: obtain the actual failure before changing code.
2. **The account editor displayed "Beta · Sample data".** The short-lived `demo` flag controlled
   both the sandbox disclaimer and the brand, so suppressing the notice swapped Headliner for the
   Odeon mark. Rule: sample/preview flags must not silently change branding or account copy;
   separate the notice from the brand, and verify both.
3. **Two navigation bars and a large gap.** The onboarding editor owns its sidebar and workspace
   switcher; nesting it inside the dashboard layout produced a second shell. It now renders at
   `/school-setup`, protected by the existing middleware, as its own page.
4. **Teacher section showed a variant nobody chose.** The corrected teacher editor (level sliders,
   no availability in school configuration) lived in the working tree but was excluded to "keep the
   release narrow", shipping the older copy instead. Rule: preserve the owner's current composition;
   narrowing scope may exclude unfinished work, never the approved experience.
5. **Booking rules / self-booking appeared in school configuration.** Availability and booking
   policy belong to the main app. They are now hidden here through explicit props rather than by
   editing shared layout. Rule: gate a section in the caller, do not fork the component.
6. **Clean builds failed twice (missing module, prop mismatch).** Local type-checks validated the
   dirty working tree while Vercel built the commit. Rule: validate a clean checkout of the exact
   commit (`git worktree add --detach <sha>` + symlinked node_modules) before pushing.
7. **Production code existed only on one laptop.** Upload-based deploys plus uncommitted work meant
   production could not be rebuilt. The Vercel upload quota forced the switch to git deploys;
   production, `main` and the release branch are now the same commit.
8. **Staging credentials were mistaken for production.** Both `.env.local` files point at the
   dormant staging project, so a probe reported a function "missing" while production was a different
   database. Rule: never report a local-credential probe as a production result.
   **Superseded 5 December 2026:** `.env.local` now resolves to the Odeon production project
   (`jbrntsxmibfldocsuslt`) and the demo project (`xpnygavujqmzkdmcktdm`) moved to
   `.env.local.staging-backup`. The lesson stands and now cuts the other way: a local write is a
   production write.
9. **The teaching-level slider overflowed its card.** Grid columns used `minmax(180px, 32%)` with no
   `min-width: 0` on the child and a slider input sized `calc(100% + 20px)`. Fixed with containment
   only: zero minimums, input inside the track, no new components or literals.

10. **Declared a capability missing because I searched for the wrong word.** Production has a
   complete correction path — `operational_calendar_gateway`, preview fingerprint, reservation
   validation — but the code calls it *correction*, not *reschedule*. Two separate searches for
   "reschedule" returned nothing and I reported "production has no way to move an occurrence".
   Rule: absence of a keyword is not absence of a feature. Search the domain vocabulary the
   codebase uses, and list the schema's functions before concluding anything is missing.

11. **Designed, rehearsed and nearly shipped a duplicate of working production code.** With the
   correction path already installed, I wrote an eight-argument
   `apply_operational_calendar_correction`. The real one takes nine and requires a preview
   fingerprint; Postgres would have accepted both by argument count, letting an eight-argument
   caller skip the review gate entirely. The migration's own preflight refused to install it —
   `read_operational_calendar_series` takes three arguments, not four — which is the only reason
   production was not weakened. Rule: extend the gateway, never overload it; and make every
   migration assert the dependencies it assumes, so a wrong assumption fails closed.

12. **Proposed a retired environment as the safety gate.** I asked for the migration to be run on
   staging, which `docs/staging-and-release-workflow.md` retired on November 23 in favour of
   disposable local rehearsals plus enforced read-only production checks. The policy was
   referenced by `AGENTS.md` but absent from this checkout, so the file has been restored.
   Rule: read the release policy before proposing an environment.

13. **An issue's context section is a claim, not evidence.** ODE-30 was rewritten three times in
   one session — "no write path", then "here is the write path", then "that write path already
   exists". Each version was plausible and each was wrong; the schema settled it. Rule: verify a
   capability against the schema or the running system before writing it into a ticket.

14. **A setting existed, was editable, and was read by nothing.** School Setup carries cancellation
   notice hours, timely/late makeup outcomes and a makeup expiry. Searching for any consumer of
   `values.notice` returns one hit: a hardcoded `"more than 24 hours notice"` string in demo data.
   A school could set 20 hours and no behaviour would change anywhere, including the preview.
   Rule: a setting is not implemented until something reads it and a test proves the value changes
   the outcome. Wire it or remove it; never ship a control that implies behaviour it does not have.

These were cheap to catch because the work was rehearsed and the preflight failed loudly. The
rehearsal also surfaced two real defects in my own migration — a preflight still demanding a table
the corrected code no longer used, and grants that assumed Supabase roles exist — neither of which
a type check or a code review would have found. Rule: rehearse database changes against the real
constraints, and prefer a loud preflight failure to a silent success.

Standing rules that follow: prove the failure before fixing it; validate the committed tree; keep
hooks above returns; never let preview flags change branding; never nest a shell that owns its
sidebar; prefer gating over copying a component; and keep layout fixes to tokens and shared
primitives.

**Backlog, not part of the current milestone:** general spacing/alignment polish for school
onboarding and the calendar (card gutters, heading rhythm, full-width rows for long selects), the
fixed sample anchor still used to build the booking-conflict window, removing the temporary error
message once the page is stable, and retiring the staged preview credentials.


The agreed order assumed a calendar already existed in the product for the "which teacher and
room can really take this lesson" job. It does not: production has no `/dashboard/calendar`
route and no operational calendar component. 2.1 therefore had nowhere to be tested on real
data, and only the BETA preview (sample data) exercised the rules. Per the Beta principle,
that preview is engineering evidence, never acceptance.

Correction, November 30, 2026: `/dashboard/calendar` now exists on main and is linked in
Operations. It renders the school's 190 operational series and shared-session rosters from
the reconciled enrolments. The reviewed calendar policy is not required; the scheduling
gate protects only active teaching commitments, not duty or roster edits.

Revised order, to be reflected in Linear only with explicit owner approval:

1. **2.1a — See my school's week in the real app.** The existing calendar composition rendered
   inside the dashboard for the signed-in school: real teachers, rooms, services, configured
   blocks. Protected route, existing controls, no new screen, nothing resembling the rejected
   OperationalCalendar/PupilExceptionReview surface.
2. **2.1b — Know who can really teach.** Availability rules on that surface: working hours,
   qualifications, room capacity, existing commitments. Acceptance for ODE-19 happens here,
   on the school's own data.
3. 2.2 families and 2.3 enrolment stay as agreed; lessons appear once bookings exist.
4. 3.1 becomes refinement of an existing calendar, not "build the calendar".

Expectation set with the owner: the first real calendar will show a genuine week with the
school's own teachers and rooms and an empty grid until lessons exist — correct behaviour, not
a defect. Linear tickets are unchanged; this note is the current order authority until the
owner approves the ticket edits.


- Shipped as production `dpl_DZYboGeGSzyY6kTr6TomUydQxEBN`, built from the **downloaded live
  production source** (1,412 files) plus only the settings unit: 14 files changed
  (12 editor/persistence files + 2 test helpers), 6 new workspace modules, 3 migrations,
  **0 files deleted**. TypeScript passes on that tree. The live route calls
  `save_authorized_academy_workspace`.
- Database: candidate `202611280003_operational_workspace_safe_settings.sql` was applied by
  the owner in Supabase. It could not be verified from this machine (see staging note).
- **Odeon staging is the showcase dataset, not a gate.** Hosted project `xpnygavujqmzkdmcktdm`
  holds the seeded demo academies (Cobra Kai, Kumon) that the showcase environments serve, pointing
  at the owner's portfolio. It is populated on purpose: rebuilding or deleting it destroys those
  showcases. It is not production evidence, and it is now referenced only by
  `.env.local.staging-backup`, because `.env.local` points at production. Two preview deployments
  carry those credentials through Vercel's Preview environment; changing or removing them needs
  explicit owner approval, as does deleting the hosted project.
- Local writes are production writes (superseded 5 December 2026 - see item 8 above). Never report
  a local probe as evidence about another environment.
- **No customer-facing entry existed before this release attempt.** The live dashboard's
  "School onboarding" item (added in commit `195932d`, not owner-designed) linked to
  `/odeon-demo/school-setup`, whose title was "School onboarding sandbox" and which rendered
  without a tenant, so the editor fell back to browser storage and never reached the school
  account. That is now superseded by `/dashboard/school-setup`; the sandbox route remains for
  preview only and must not be offered as acceptance evidence.
- **Owner decision — entry point.** The editor in question is the existing `SchoolSetup`
  experience (School details, locations and rooms, services/programs, plans and discounts,
  curriculum and materials, teachers, policies/agreements) — the "school onboarding"
  experience, not a new screen. For now it is reached inside that onboarding experience and
  must load the signed-in school rather than the sandbox or browser storage. At release it
  must be reachable from the **workspace dropdown**. No redesign, rename or new workflow.
- **Accepted — November 29, 2026 (Pacific):** the owner signed in to the live school account,
  changed a setting in the School onboarding editor, saved ("Saved to school account"), left,
  and reopened it unchanged. Production `dpl_J1B6r5AmgNepMgSaov1YBDCAwwSh` serves
  `/dashboard/school-setup` (protected route, resolves the signed-in school, no tenant
  parameter). Acceptance is the owner's statement; no separate hosted write test was run by
  the agent.
- Remaining follow-ups, not part of this acceptance: (1) at release the entry must be the
  workspace dropdown (it is currently the School onboarding area); (2) the deployed source is
  not yet committed, so production is not reproducible from git; (3) staging stays dormant;
  (4) the two temporary preview deployments carrying staging credentials can be removed.
- Rollback if needed: `dpl_DZYboGeGSzyY6kTr6TomUydQxEBN` (settings save, old entry) or
  `dpl_Dmn77ft93GVQRxiSWcSvecCepJU9` (before the settings unit).

Historical integration claims and next steps below are superseded where they
conflict with this settings-only boundary.


### Latest local continuation — duty-list saves survive recovery

**Owner rejected the exposed experience — supersedes the completion claims below:**
The port-3318 preview exposed the separate `OperationalCalendar` /
`PupilExceptionReview` engineering workflow, including technical explanation,
source identifiers and unapproved preview/apply/reload controls. The owner
explicitly rejected this as not the agreed customer experience. Existing code,
shared primitives and passing persistence checks are not UI approval or complete
experience reuse. The preview has been stopped; its disposable database is retained,
not deleted. Do not relaunch or offer this screen as the customer test journey.

The database adapter/checks below remain engineering evidence only. They do NOT
establish completion of the approved school-settings → Staff/Calendar → pupil
journey. Resume by tracing the chosen actual customer compositions and existing
actions, then connect persistence there without inventing controls, explanatory
copy or alternate save steps. Do not merely relabel or cosmetically simplify this
rejected screen. ODE-18 remains In Progress; no hosted changes or owner acceptance.

**Historical engineering preview (stopped; not approved customer UI):** the existing loopback preview now accepts
a PostgreSQL adapter and routes pupil-review requests through the actual API
handlers. `--connected-review` installs the bounded school-settings and Calendar
packages in one network-isolated Docker database and seeds one fictional bound
pupil lesson once, not per request. Original room Save/reopen, Calendar signed
preview/apply/reopen and pupil review preview/apply/history reload/reopen all pass
at 1440/390px against that same committed database. Staff table → profile →
qualifications/availability also opens against its saved setup. No product UI
files changed. Existing prototype copy is unchanged; its “not shared” disclaimer
does not describe this adapter's shared local database. Identity/contact listing
remain synthetic, not real-account acceptance or an authenticated Next server.

Historical preview address, now stopped (not an owner testing recommendation):
`http://127.0.0.1:3318/dashboard/calendar?tenant=00000000-0000-0000-0000-000000000001`.
Fixture lesson is December 1, 2099, 15:00 America/Los_Angeles, subscription
`review-sub`. Page reloads/tabs share committed saves while the preview/database
remain running; this is not disk-backed restart persistence. Runner command:
`PULSE_REVIEW_PORT=3318 PULSE_ESBUILD_MODULE=/Users/brunowong/Portfolio/node_modules/esbuild PULSE_GLOBAL_CSS=/Users/brunowong/pulse-main/.next/static/css/app/layout.css node /Users/brunowong/pulse/scripts/security/check-staff-duty-qualifications-postgres.cjs /Users/brunowong/pulse-main --connected-review`.
Stop the recorded process and its explicitly named `pulse-duty-qualifications-<pid>`
container to discard the fictional school. Evidence:
`/private/tmp/pulse-connected-{review,pupil-browser,school-save}.log`, desktop/mobile
screenshots `/private/tmp/pulse-connected-pupil-{1440,390}.png`. This supersedes the
earlier simulated-only browser/persistent-integration gap for this bounded local
journey. Hosted compatibility/release, initial 016 provisioning and post-use
history-preserving recovery remain open; ODE-18 remains In Progress. No hosted
writes, deployment, commits or pushes.

**Calendar database setup assembled:** an offline builder now produces a single
install/recovery/manifest package for owner Calendar choices and pupil approvals,
using retained 010–013/015 plus only 014's private choices reader and the bounded
service projection/owner-gateway addition. No administrator permission expansion,
016 initial provisioning, seeds or feature-flag changes. It commits successfully
on disposable PostgreSQL without rewriting settings/assignments; exact function,
owner and permission recovery passes. Repeat installation and unexpected recovery
dependencies refuse atomically. Recovery refuses any saved approval/history rows
rather than discard them; post-use forward recovery is still a release gap.

Builder: `/Users/brunowong/pulse/scripts/releases/calendar-school-package.cjs`.
Artifacts: `/private/tmp/pulse-calendar-school-package/{install.sql,recover.sql,manifest.json}`;
run the disposable runner with `--calendar-release-package` and explicit
`PULSE_CALENDAR_PACKAGE_DIR`. Artifact guards bind the synthetic local predecessor,
NOT the real school. Hosted read-only compatibility, integration with the wider
school-settings package and persistent browser flow remain open. No hosted
installation, release approval or deployment. Focused disposable install/recovery,
lint/syntax/whitespace only; no broad test rerun.

**Approval saves now refresh Calendar:** runtime connection added between the
existing approval panel and its parent Calendar. Successful approval apply clears
the old Calendar correction preview and reloads the schedule and any open saved
teacher/room choices. An uncertain apply response also invalidates Calendar's
old approval; the approval panel still requires its established history reload.
A synchronous in-flight guard prevents duplicate panel submissions. No labels,
controls, layout or save steps changed. This supersedes the earlier fixture-only
statement for these two components, not the database installation/release limits.

Focused desktop/mobile approval-panel browser check passes, including one parent
notification after save; responses are simulated, not persistent PostgreSQL
acceptance (`/private/tmp/pulse-review-connection-browser.log`, exit 0).
TypeScript and focused ESLint/whitespace pass. No full-suite rerun. Database
dependencies remain uninstalled outside disposable tests; not live or complete
pupil-review acceptance. No hosted operations, deployment, commit or push.

**Pupil-review API/database contract:** actual existing GET/POST handlers now
execute retained 015's real service-role operator with 010–013 dependencies inside
rolled-back disposable transactions. Read, signed rereview/revoke preview/apply,
exact review audit/binding, edited-request rejection before RPC, stale school and
changed-source refusals pass. Revoking approval while confirmed outside-hours
lessons depend on it is refused; ordinary lessons and school settings are unchanged.
Anon/authenticated execution is denied. Every call restores exact predecessor
function definitions/owners/ACLs and removes fictional lessons/review tables.
No retained 014 permission expansion or 016 provisioning path is installed.
This narrows the operator dependency gap, NOT persistent/browser pupil-review or
release acceptance; synthetic source/approval/binding prerequisites are seeded per
call. Existing persistent room-save/correction path is untouched.

Run `--pupil-review-contract` with the disposable runner. Evidence:
`/private/tmp/pulse-pupil-contract.log` and `.exit` (0); seven focused contract
tests, focused ESLint, syntax and whitespace pass. No broad/browser rerun for this
fixture-only addition. Initial fixture missed the fictional teacher external ID;
corrected synthetic prerequisite, no runtime defect claimed. ODE-18 In Progress;
existing UI-style failure and inventory exit-2 release blocker remain open.
No hosted access/writes, runtime/UI changes, commits, pushes or deployment.

**Original save → correction preview/apply → reopen:** the existing Calendar now
passes this bounded journey at 1440/390px against the SAME persistent disposable
database after the actual original room-capacity Save. Actual GET/POST handlers
and the existing service-role gateway execute real SQL, not fulfilled browser
responses. Signed preview rolls back occurrence/revision/audit writes; editing
invalidates approval, and outside saved teacher availability is refused. Apply
commits exactly one reviewed fictional occurrence move (15:00 → 16:00), one
revision and one owner audit; replay is rejected with 409. Reopen reads 16:00
without autosaving. Saved school settings remain exact throughout. Explicit
correction recovery restores the original fictional lesson/revision/audit before
gateway recovery and prerequisite cleanup preserve the original editor save.

Only fixture/test changes, no runtime/UI or release SQL changes. Authentication
is synthetic; this does not establish other correction scopes, pupil-review,
Admin/duty placement, real-account acceptance or hosted compatibility. Dependency
inspection confirms the existing pupil-review API calls
`pupil_exception_operator_gateway` from retained 015, with binding/review/lifecycle
dependencies across 010–013 (and later preserved-schedule behavior in 016).
None of that chain, or retained 014's administrator permission expansion, was
installed. Next integration work must review that exact operator contract and
recovery boundary rather than treating ordinary correction success as approval.

Evidence: `/private/tmp/pulse-saved-correction.log` and `.exit` (complete matched
browser/database installation/recovery, exit 0); security suite 1,320 pass
(`/private/tmp/pulse-saved-correction-tests.log`); TypeScript pass
(`/private/tmp/pulse-saved-correction-types.log`); focused ESLint/syntax/whitespace
pass. Broader all-folder run: 1,582/1,583 pass, one failed UI button-boundary test
reporting appearance overrides in untouched `BandCommunications.tsx` and
`LiveContactPanel.tsx` (`/private/tmp/pulse-saved-correction-all-tests.log`). Do
not call this a fully green suite. Inventory remains 617 files/three SQL inputs,
expected exit 2 for unapproved Staff composition
(`/private/tmp/pulse-saved-correction-scope.json`). An earlier preview-only run
failed on a duplicate error-text selector; scoped to the existing dialog. Final
complete run is authoritative. ODE-18 stays In Progress; no hosted writes,
permissions expansion, deployment, commits or pushes.

**Original save → persistent Calendar follow-through:** at 1440/390px the actual
original room-capacity Save now flows into the unchanged Calendar through its
actual GET handler/service-role gateway against the SAME persistent disposable
database. Calendar's returned capacity matches the actual editor save, its room
label preserves saved whitespace, and reopening sends no autosave/correction
write. Only fictional source/series/binding/review prerequisites are added;
saved services, teachers and locations are asserted unchanged, not reseeded for
each request. Exact gateway recovery and prerequisite cleanup preserve the
original editor save. This supersedes the previous per-RPC reseeding limitation
for this bounded room save/read journey, not full Calendar correction acceptance.

Local fixture: `/Users/brunowong/pulse/scripts/security/fixtures/calendar-saved-settings.cjs`;
run the matched original-editor browser rehearsal with `--saved-settings-calendar`.
Final `/private/tmp/pulse-saved-settings-calendar.log` and `.exit` confirm both
widths and the complete matched installation/recovery pass (exit 0). Initial runs
failed because the synthetic API module captured its environment before its
fictional preview secret was set; corrected fixture initialization, not runtime.
All 1,534 tests pass (`/private/tmp/pulse-saved-settings-calendar-tests.log`),
TypeScript/focused lint/syntax/whitespace pass. Inventory stays 617 files/three
SQL inputs, expected exit 2 (`/private/tmp/pulse-saved-settings-calendar-scope.json`).
Authentication remains synthetic; the owner-only SQL proposal is not release SQL.
Correction preview/apply, pupil review, duty placement and hosted acceptance remain
open. No UI/runtime changes, hosted writes, permission expansion or deployment.

**Calendar owner-read integration follow-through:** the unchanged Calendar screen
now has 1440/390px evidence through its actual GET handler and service-role
PostgreSQL gateway, not fulfilled browser API responses. A bounded local owner-only
proposal adds the missing `choices` branch to the complete captured gateway body;
it preserves the existing owner check, list/read/lifecycle/preview/apply branches,
owner and ACL. This deliberately avoids retained 014's separate administrator
permission expansion and pupil-review dependency. It does not install 010–014 or
authorize omitting that chain from a future administrator/pupil-review release.

The fictional source-linked series includes a real PostgreSQL occurrence. Delayed
choices keep the existing skeleton/selectors and preview blocked; verified saved
native IDs and room populate the original editor, unsupported duration blocks
preview, and deliberately unavailable choices remain a visible failure on reopen.
Both same-name instructors stay distinct by ID. The test host refuses all API
writes. Each RPC uses a rolled-back fixture transaction, not persistent edits via
the original school editor; authentication is fictional. No preview/apply success,
pupil-review, Admin calendar, real-account or deployment acceptance is claimed.

Full-definition/owner/ACL guards refuse gateway drift/repeat installation and ACL
drift during recovery. Service-only gateway/private reader access, owner/tenant/
series/source refusals and active-versus-ended lifecycle behavior pass; exact
inverse restores gateway definition/owner/ACL. Workspace, Calendar rows/audit and
permission catalogue stay exact after all rolled-back reads. Runtime/UI unchanged.
Desktop/mobile screenshots were inspected for the existing editor layout; this
is not owner visual approval or a full dashboard-shell fidelity claim.

Files under `/Users/brunowong/pulse/scripts/security/fixtures/`:
`calendar-owner-choices-gateway.cjs`, `calendar-choices-browser.cjs`, expanded
`calendar-choices-contract.cjs`; opt in with both `--calendar-choices-contract`
and `--calendar-choices-browser`. Proposal remains outside release SQL/inventory.
Evidence: `/private/tmp/pulse-calendar-owner-final.log` (complete matched original
editor browser/database install/recovery, exit 0),
`/private/tmp/pulse-calendar-owner-expanded.log` (additional source/admin checks),
`/private/tmp/pulse-calendar-owner-tests.log` (1,533 pass),
`/private/tmp/pulse-calendar-owner-types.log` (pass),
`/private/tmp/pulse-calendar-owner-choices-{1440,390}.png`.
Focused lint/syntax/whitespace pass; inventory stays 617 files/three SQL inputs,
expected exit 2 (`/private/tmp/pulse-calendar-owner-release-scope.json`).
This supersedes the earlier statement that only a SQL/filter contract has been
tested; full correction/pupil-review integration, duty placement and hosted
compatibility/release/real-account acceptance remain open. ODE-18 In Progress;
no hosted access/writes, changed permissions, deployment, commit or push.

**Calendar saved-choice contract:** disposable PostgreSQL now executes the exact
private choices reader extracted from retained 014 against the actual existing
owner/lifecycle series reader. The before-fix regression proves missing services
turn otherwise valid teachers/rooms into empty browser suggestions. A bounded
local-only projection proposal adds only the reviewed service ID and durations;
private fields and unrelated services stay out. The existing browser filter now
accepts reviewed choices while missing review/service, unsupported duration,
revoked qualifications, inactive instructors, insufficient capacity and room
service exclusions still fail closed. Owner/tenant/series refusals, missing or
changed predecessor, repeat application and changed SECURITY DEFINER boundary
are checked. Owner/ACL remain exact with no execution grants, and captured inverse
restores the exact definition/owner/ACL. All fixture writes/functions roll back.

Files: `scripts/security/fixtures/calendar-choices-contract.cjs`,
`scripts/security/fixtures/calendar-choices-services.sql`; explicit runner option
`--calendar-choices-contract`. This is NOT full 014 installation, a replacement
gateway, release SQL or full Calendar-screen acceptance. No runtime/UI changes.
The matched 008/009 gateway still lacks choices; pupil-lifecycle/predecessor
reconciliation remains open. The proposal is deliberately outside release SQL.

Evidence: `/private/tmp/pulse-calendar-choices-before.log` (expected missing-choice
failure), `/private/tmp/pulse-calendar-choices-expanded.log` (exit 0),
`/private/tmp/pulse-calendar-choices-final.log` (complete original-editor browser
and matched install/recovery, exit 0), `/private/tmp/pulse-calendar-choices-tests.log`
(all 1,531 tests pass), `/private/tmp/pulse-calendar-choices-types.log` (pass).
Focused lint/syntax/whitespace pass. Inventory remains 617 files/three SQL inputs,
expected exit 2: `/private/tmp/pulse-calendar-choices-release-scope.json`.
No hosted access/write, permission changes, deployment, commits or pushes;
ODE-18 stays In Progress with duty placement and real-account acceptance open.

**Latest completed original-editor checks:** changing only room capacity also
reproduced trimming of the untouched saved room name. The existing Save now
compares names by saved room ID before trimming edited names. Before-fix browser
failure: `/private/tmp/pulse-room-preservation-before.log`. Actual original room
Save → API/PostgreSQL → reopen passes at 1440/390px with exact untouched room and
address strings, extension metadata, curriculum and Staff intact; no autosave.
Fictional address/metadata baseline is explicitly seeded, not claimed as an
accepted original-editor address change. The first post-fix room run exposed a
fixture no-op at the second width (capacity already saved); corrected the fixture
to change capacity at each width. Partial runs are not counted as success.

Complementary discount name-only and condition-only Saves now pass at both widths:
untouched formatted amount `10.00`, valid condition string `02`, sibling records,
extensions and unrelated state remain exact; edited name keeps existing trimming.
Whitespace-bearing condition values are rejected by the existing validator, so
they are not claimed as valid-save coverage and validation was not loosened.
Full final matched browser/database install/recovery exits 0:
`/private/tmp/pulse-original-editor-final-browser.log`.
All 1,529 tests pass (`/private/tmp/pulse-room-preservation-tests.log`); TypeScript
(`/private/tmp/pulse-room-preservation-types.log`), focused lint and whitespace pass.
Final 617-file/three-SQL inventory still exits 2 for unapproved Staff composition:
`/private/tmp/pulse-original-editor-final-release-scope.json`.
No UI, styling, copy, workflow, hosted access/write, permission change, deployment,
commit or push. ODE-18 remains In Progress; Calendar compatibility and duty
placement/release/real-account acceptance boundaries remain open.

**Calendar inventory correction:** static imports omitted the existing Calendar
HTTP handlers reached through browser requests. A regression failed before adding
the correction, pupil-review and Admin-assignment routes as explicit source roots.
The inventory now hashes those handlers/dependencies: 617 files, the same three
SQL inputs, no unresolved imports, still exit 2 for unapproved Staff composition.
All 1,529 tests pass. Evidence: `/private/tmp/pulse-calendar-inventory-before.log`,
`/private/tmp/pulse-calendar-inventory-after.log`,
`/private/tmp/pulse-calendar-inventory-tests.log`,
`/private/tmp/pulse-calendar-inventory-release-scope.json`.
This is a better source inventory, not a deployable artifact or Calendar acceptance.
Inspection found that the matched 008/009 database baseline lacks Calendar's
`choices` action; retained 014 adds it but requires the pupil-lifecycle predecessor
and its returned setup omits `services`, which the current choice filter requires.
Do not claim the current API-only Calendar reads prove that screen or silently
install retained migrations/permissions to make a fixture pass. That integration
remains open and needs bounded predecessor/recovery reconciliation locally first.

**Curriculum untouched-value fixes:** real original-editor database regressions
reproduced two defects before the fix: changing material cost trimmed its untouched
book name, and renaming one progression level trimmed another saved level name.
The existing curriculum editor now normalizes only edited names, preserving exact
unchanged strings. Actual material cost and level-name Save → API/PostgreSQL →
reopen passes at 1440/390px with attachment, publisher, extension metadata, Staff
and unrelated state preserved; edited level names retain existing trimming.
No UI, copy, controls or save workflow changed. All 1,528 tests, TypeScript,
focused ESLint, syntax/whitespace and full matched install/recovery pass.
Evidence: `/private/tmp/pulse-curriculum-preservation-before.log` (expected failure
reporting both defects), `/private/tmp/pulse-curriculum-preservation-after.log`
(exit 0), `/private/tmp/pulse-curriculum-preservation-tests.log` (exit 0),
`/private/tmp/pulse-curriculum-preservation-types.log`. Refreshed inventory still
exits 2: `/private/tmp/pulse-curriculum-preservation-release-scope.json`.
No hosted access/writes, deployment, permission changes, commits or pushes.

The original curriculum callback also passes committed-save uncertain-response
checks at both widths: synthetically lost/malformed acknowledgements retain the
exact draft and departure guard, never claim success, and block duplicate retry.
Reopen reads the committed level name without autosave and clears the guard;
material, untouched level whitespace, catalogue metadata and Staff remain intact.
The complete expanded install/recovery run exits 0:
`/private/tmp/pulse-curriculum-uncertain-browser.log`.

**Original-editor acknowledgement and catalogue preservation:** the actual
onboarding service Save now has 1440/390px database evidence for committed writes
whose response is deliberately lost or malformed: no false success, exact draft
and departure guard retained, blind retry sends no duplicate, and reopening reads
the committed service without autosave while preserving Staff and saved metadata.
This extends the Staff-only uncertain-acknowledgement checks below.

A failing regression identified another real preservation defect: curriculum
Save reconstructed catalogue settings and dropped unknown saved envelope/policy
metadata. `withCatalogueSettings` now merges saved metadata with explicit editor
values, retaining intentionally empty libraries and refusing malformed existing
metadata rather than overwriting it. The regression failed before the fix and
passes after it. Actual original curriculum Save → API → disposable PostgreSQL
→ reopen passes at both sizes; Staff, operational state and extension fields stay
intact. Fictional metadata is explicitly seeded before opening, not represented
as an editor save. No application UI/layout/copy or save workflow changed.
The follow-through original discount-policy Save → API/PostgreSQL → reopen also
passes at both sizes: only combination changes; curriculum, empty libraries,
catalogue/policy extensions and unrelated state remain saved. Evidence:
`/private/tmp/pulse-catalogue-policy-browser.log` (full matched run exits 0).

**Discount record follow-through:** an actual amount-only Save reproduced another
untouched-value defect: it trimmed the saved discount name. The before-fix browser
run fails on precisely that difference. The existing discount editor now preserves
unchanged names, amounts and condition values while retaining normalization for
edited values. Actual amount Save → API/PostgreSQL → reopen passes at 1440/390px,
preserving name whitespace, condition/record extensions and all unrelated state.
No controls, styling, copy or editing workflow changed. Fresh 1,528 tests,
TypeScript, focused ESLint, syntax/whitespace and full matched browser/database
install/recovery pass. Evidence: `/private/tmp/pulse-discount-preservation-before.log`
(expected failure), `/private/tmp/pulse-discount-preservation-after.log` (exit 0),
`/private/tmp/pulse-discount-preservation-tests.log` (exit 0),
`/private/tmp/pulse-discount-preservation-types.log`. Refreshed release inventory
still exits 2: `/private/tmp/pulse-discount-preservation-release-scope.json`.

Fresh validation: 1,528 tests, TypeScript, changed-file ESLint, syntax/whitespace
and the expanded matched browser/PostgreSQL install/recovery run pass (exit 0).
Logs: `/private/tmp/pulse-catalogue-metadata-tests.log`,
`/private/tmp/pulse-catalogue-metadata-types.log`,
`/private/tmp/pulse-catalogue-metadata-browser.log`.
Release inventory remains blocked (exit 2) for the unapproved Staff composition:
`/private/tmp/pulse-catalogue-metadata-release-scope.json`.
Duty placement, Calendar-screen integration and hosted release/acceptance limits
remain open. No hosted access/writes, permissions, deployment, commits or pushes.
Continue safe local engineering; a passing batch is not a request for checkpoint
approval or a reason to stop while a concrete local gap remains.

**Uncertain Staff acknowledgement continuation:** at 1440/390px the actual Staff
API/database now commits a duty qualification before the browser deliberately
loses the response or receives malformed JSON. Both cases retain the exact draft
and departure guard, block blind retry without a second write, and reconcile to
the committed selection on reopen without autosave. A subsequent real unchanged
Save closes normally without a revision bump. Catalogue, same-name sibling and
unrelated workspace state remain intact. Only acknowledgement delivery is
synthetic; the commit and unchanged response use the actual local writer/SQL.
No application behavior or visible UI changed in this continuation.

Fresh validation: all 1,526 tests, TypeScript, fixture ESLint/syntax and whitespace
pass; the complete matched browser/PostgreSQL installation/recovery run exits 0.
The first foreground run hit the command runner's 30-second limit, so its exact
disposable container was stopped and a fresh background run completed; the partial
run is not counted as success. Logs:
`/private/tmp/pulse-staff-uncertain-postgres-browser.log`,
`/private/tmp/pulse-staff-uncertain-tests.log`,
`/private/tmp/pulse-staff-uncertain-types.log`.
The refreshed 614-file/three-SQL inventory still exits 2 for the unapproved
combined Staff composition (`/private/tmp/pulse-staff-uncertain-release-scope.json`).
Original duty placement, full Calendar navigation and hosted release/acceptance
limits below remain open; no hosted access/write, deployment, permission change,
commit or push occurred. ODE-18 remains In Progress.

**Original editor and Staff continuation:** actual `DemoWorkspace onboarding`
and `SchoolSetup` now run through the real queue/projection and API handlers into
disposable PostgreSQL at 1440/390px. Opening does not write; original service Save,
leave to `ConnectedStaffWorkProfile`, saved service checkbox, duty qualification
Save/reopen and return to the original editor pass. Only the exact person's duty
IDs change; the same-name sibling, catalogue and unrelated workspace stay intact.
Both editors retain drafts/departure guards on a competing save and block blind
retries. Staff is its actual connected qualifications composition, not the full
Staff list/contact shell. Calendar remains an API-read check, not full screen
navigation; original onboarding duty placement is still unproved/unapproved.

Fixed two nonvisual original-editor defects: configured saves now require explicit
`true`, and editing a saved record preserves unknown record fields and unchanged
string values (including whitespace) instead of rebuilding/trimming them away.
Undefined/truthy-object/false/thrown callbacks retain drafts without a saved
notice or write at both sizes. A deliberately synthetic delayed/422 transport
response retains the original draft; its subsequent retry uses the real database.
Actual database conflicts and successful writes are not synthetic responses.

1,526 security/academy tests, TypeScript, changed-file ESLint, matched browser/SQL
and standalone PostgreSQL pass. Evidence:
`/private/tmp/pulse-original-preservation-tests.log`,
`/private/tmp/pulse-original-preservation-types.log`,
`/private/tmp/pulse-original-postgres-browser.log`,
`/private/tmp/pulse-original-preservation-standalone.log`.
Screenshots `/private/tmp/pulse-original-postgres-{conflict,staff}-{1440,390}.png`
were inspected: no tested page overflow, but remote logo/photos were deliberately
blocked and the standalone host omits dashboard framing. The existing outer
error notice can be obscured by the onboarding fixed header/sidebar; this is a
remaining presentation limitation, not visual parity or approval to redesign.
No UI composition, styling, copy, hosted access/write, deployment, permission,
commit or push changed. ODE-18 remains open; continue safe local integration.

#### Earlier connected-component evidence (superseded where extended above)

**Connected browser continuation:** the existing duty editor now runs through
the actual workspace queue, projection and API handlers into disposable
PostgreSQL at 1440/390px. Rename/add, saved Staff catalogue and qualification
reads, Calendar revision, reload/reopen, duplicate-name draft retention,
archive and competing-writer conflict pass. Conflicts keep the draft and unload
guard active and block blind retries. This uses an isolated adapter: Staff and
Calendar are API reads, not navigation through their complete screens. The
original onboarding duty placement and full cross-screen journey remain unproved.

The original host reconstructs only `{ snapshot, setup }` on save. Projection
previously let this silently remove unknown saved root fields (or trigger a
refusal). It now retains the loaded metadata without sharing mutable references.
A regression checks no opening autosave and preservation on explicit save;
the connected browser/database fixture checks the same original host save shape.
No application UI, controls, copy or navigation changed.

The release inventory now fingerprints all three SQL proposal inputs, including
the catalogue extension. Its 614-file inventory still exits 2 for the reachable
unapproved combined Staff composition. It remains neither a release artifact nor
an installation approval. No new visible decision or hosted action was requested.

Fresh evidence: 1,526 security/academy tests, TypeScript, changed-file ESLint,
matched and standalone PostgreSQL and whitespace checks pass. Logs:
`/private/tmp/pulse-duty-continuation-tests.log`,
`/private/tmp/pulse-duty-full-browser.log`,
`/private/tmp/pulse-duty-preservation-types.log`,
`/private/tmp/pulse-duty-continuation-standalone.log`.
Run the connected rehearsal with `--matched-release --catalogue-browser` on
`/Users/brunowong/pulse/scripts/security/check-staff-duty-qualifications-postgres.cjs`
and the existing local esbuild/Playwright/CSS environment overrides. No hosted
access/writes, deployment, permissions, commits or pushes occurred. ODE-18 stays
open; continue safe local work without checkpoint approval requests.

**Save acknowledgement continuation:** the existing duty editor now requires an
explicit `true` before closing; `undefined`, `false` and thrown saves retain the
draft. Its existing caller returns `true` only after validating the server
acknowledgement. No layout, controls, copy, navigation or catalogue placement
changed; the unapproved Staff composition was not expanded or accepted.

The actual `createAcademyWorkspaceWriter` and workspace PUT/GET handlers now run
against the disposable PostgreSQL installation in the matched rehearsal, not a
mock success response. Add/rename/reopen, actual Staff GET with saved catalogue
and qualification IDs, Calendar settings revision, database validation refusal,
corrected archive retry and stale-conflict retry blocking pass. Recovery also
preserves these API-acknowledged saves. SQL fixtures now use the valid original
workspace shape (empty fictional student/account/lesson arrays and makeup map).

Existing duty component browser checks pass at 1440/390px: unconfirmed/rejected
saves retain drafts, pending saves prevent editing/duplicate submission and an
explicit success closes the same dialog. Screenshots inspected for overflow and
unchanged component structure; this isolated component host is not visual parity
or original onboarding placement approval. Full original duty onboarding journey
remains unproved. The referenced Next.js local docs directory is absent in this
installation; no Next.js API or route implementation changed.

Fresh evidence: 1,525 security/academy tests, TypeScript, changed-file lint,
matched PostgreSQL, browser checks and whitespace pass. Logs:
`/private/tmp/pulse-duty-api-postgres.log`,
`/private/tmp/pulse-duty-ack-browser.log`,
`/private/tmp/pulse-duty-ack-tests.log`,
`/private/tmp/pulse-duty-ack-types.log`.
Supporting scripts: `scripts/security/fixtures/school-duty-catalogue-save.cjs`
and `scripts/security/check-duty-save-acknowledgement-browser.cjs`.
No hosted school access/writes, deployment, permission/configuration changes,
commits or pushes. ODE-18 stays open; do not conflate the separately passing
component and writer/API/database checks with a completed onboarding journey.

ODE-18 remains In Progress; Linear's description now reflects the approved
Additional duties selector, local-only progress and outstanding release limits.
The older comment requesting another selector decision is superseded. ODE-19
remains Backlog; scope, dependencies and live approvals are unchanged.

The separate duty-catalogue proposal can now be composed after 003 and Staff
qualifications inside the same guarded disposable installation transaction.
Full predecessor definitions/owners/effective ACLs are checked by this wrapper;
standalone catalogue SQL still has only partial guards and must not be installed
as-is. Unknown definitions/ACLs and a failure in the third body are refused with
no partial installation. Recovery before writes, reinstall, catalogue rename,
reopen, stale-save refusal and two simultaneous catalogue saves pass. Exactly
one concurrent save wins. A dependent object blocks recovery atomically; after
its removal the exact prior functions/ACLs are restored while acknowledged
catalogue changes, revision and Staff qualification IDs remain saved.

Fresh checks: 1,525 security/academy tests pass; matched PostgreSQL rehearsal,
changed-script ESLint, syntax and whitespace checks pass. Evidence:
`/private/tmp/pulse-catalogue-release-postgres.log` and
`/private/tmp/pulse-catalogue-release-tests.log`. No browser checks rerun in this
batch. This is not a production-approved installation or recovery package;
restoring legacy enforcement does not authorize resuming writes.

Original-editor inspection found an important remaining integration gap: active
`setup-content.ts` has no administrative-duty area and active `SchoolSetup.tsx`
does not render a duty catalogue. The retained worktree does have that area,
but its save callback only updates local state and returns success. Therefore
the original onboarding duty-list Save → Staff/Calendar → reopen journey cannot
honestly be claimed from the database rehearsal or existing service journey.
Do not substitute the unapproved combined Staff page, seed via API and call it
an editor save, or copy the retained false-success callback. Next inspect the
historical/reference composition and reconcile the real acknowledgement chain;
any genuinely new visible experience requires owner approval, not an assumed
permission from this database work. No application/UI changes in this batch.
History search identifies `3e634f0458fe7d6b75ee0038d03db5cf4e220207`
as the introduction of the retained duty area and its local-state save callback;
this establishes provenance, not owner acceptance of that composition.

Hosted compatibility, bounded release artifact, direct-write permissions,
verified write pause and real-account acceptance remain open. No hosted access,
permission/configuration changes, installation, deployment, agent-run commits or
pushes occurred.

When I set up my school, I want to use the original Headliner editor and retain
my choices when I return, so I can trust my setup without losing the UI I built.

- Preserve the original UI, branding, navigation, controls and save workflow.
- The connected-account replacement, source-review/download UI and two-stage
  migration workflow were rejected. Do not continue them as the default direction.
- Continue local technical work independently. No browser-profile investigation,
  account writes, SQL installation, production/configuration changes or deployment
  is authorized by this housekeeping/development task.

## Existing subscription save-chain follow-up

The existing subscription card → Manage subscription → Change recurring schedule
path uses `WorkspaceManagement`, `MoveLesson` and the shared lesson picker, not
the rejected `OperationalCalendar` / `PupilExceptionReview` experience. This is
code tracing against the recorded subscription-management direction, not owner
acceptance of every existing detail or confirmation.

Local bounded change: that existing recurring confirmation now awaits synchronous
or asynchronous save results, prevents duplicate submission/dismissal while
saving, and retains the chosen booking on refusal or rejection. The student
workspace accepts an optional authoritative save callback and adopts its returned
data only after success; existing demo callers keep their prior simulation.
**Superseded by the local continuation below:** the callback was disconnected at
the end of that pass; it is now connected in the existing account workspace host.

### Native subscription save connection — November 29, 2026

When staff change a recurring time in the existing subscription experience, the
local account host can now save the native schedule and reopen the committed time.
No new screen, control, copy or confirmation step was added. The rejected Calendar
and pupil-review screens remain stopped and were not used for browser testing.

- The existing card → Manage subscription → Change recurring schedule → shared
  picker/confirmation calls the signed Calendar preview/apply path through a
  tenant-scoped native enrollment/student/series resolver. Missing/ambiguous
  bindings, stale revisions and denied writes fail closed; no demo-save fallback
  is used for tenant accounts.
- Native schedule loading is gated by the existing
  `NEXT_PUBLIC_ENABLE_OPERATIONAL_CALENDAR` flag. Initial loading settles before
  mounting the editor. Native occurrences are not extended by sample recurrence
  expansion and are kept out of the separate workspace autosave snapshot.
- A successful save rereads native occurrences before returning the workspace
  data; the same host's subscription and Calendar consume that refreshed data.
  Reopening reloads from the database. Independent open tabs are not live-refreshed.
- Local PostgreSQL browser checks passed at 1440px and 390px using the actual
  existing composition, real API handlers, synthetic identity and a disposable
  network-isolated database. A refused apply retained the chosen time and retried
  successfully; two committed changes survived browser reload. Screenshots were
  inspected separately. Existing prototype disclaimers and a missing test-host
  logo remain visible; these are not acceptance or branding-parity evidence.

Remaining limits: `LiveContactPanel` still does not mount this complete experience;
the account host still needs an authoritative native account/enrollment context
loader rather than pre-existing workspace presentation records. Pupil-approval
placement, provisioning/migration 016, main Calendar entry-point connection,
authenticated Next reopen, hosted compatibility/recovery and release approval are
not complete. The current date-based SQL contract only supports a later time/day
within the same Sunday-based lesson week in this adapter; other week changes are
refused, not silently reinterpreted. Other subscription actions remain outside this
bounded connection. ODE-18 remains incomplete. No hosted writes, deployment,
commit or push.

Supporting evidence: `/private/tmp/pulse-native-browser.log`,
`/private/tmp/pulse-native-subscription-{1440,390}.png`; reproducible local check:
`node scripts/security/check-staff-duty-qualifications-postgres.cjs /Users/brunowong/pulse-main --native-schedule-browser`
with the existing optional esbuild/Playwright module paths supplied. Unit/route
coverage lives in `scripts/security/native-subscription-schedule.test.cjs` alongside
the existing async-save/duplicate-prevention component tests. Final targeted
regression run: 53 passing tests; TypeScript and changed-code lint (zero warnings)
passed, as did `git diff --check`. Selected-picker screenshots are retained at
`/private/tmp/pulse-native-picker-{1440,390}.png`. Mobile uses the existing
scrolling grid and stacked controls; no replacement responsive layout was added.

## Current product decisions — retrospective clarification

This section supersedes conflicting placement/parity claims in the historical
implementation notes below. It records owner direction, not completed work or
release approval. Durable principles: `docs/product-principles/product-intent.md`.

| Job | Owner-confirmed direction | Implementation limits / disposition |
| --- | --- | --- |
| Define and use administrative duties | School onboarding creates/saves the duty catalogue. Each main-app Staff profile consumes it for that person's duty-specific qualifications. Owner approved the Additional duties fallback using existing shared controls and catalogue-driven options, not a hard-coded checkbox menu. | Local Staff profile now uses the canonical MultiSelect with saved catalogue IDs/names. The exact remembered Staff table has not been recovered. Hosted persistence and assignment enforcement are not established. The assistant-added Staff-header page combining catalogue and assignments remains unapproved; this approval does not authorize continuing it. |
| Manage the actual subscription schedule | Connect the existing subscription-management experience to authoritative schedules and refresh Calendar/student/account views. | Agreed integration work; not completed or hosted-accepted by this clarification. |
| Freeze a subscription | Offer Freeze within Manage subscription, using a modal to select the time frame. The optional charge means a freeze fee, not tuition. Show freeze-fee controls in the main app and parent portal only when enabled in school onboarding. | Disabling the fee does not hide Freeze itself. Retained no-fee-only behavior is not the full clarified contract. Fee amount/basis use school configuration; no new tuition policy, actual charge or payment implementation is authorized here. |
| Find a Band rehearsal opportunity | Students save availability using the shared calendar; administrators cross-reference overlapping intervals from the Band slide panel. | Future scope only. Linear ODE-21, Backlog: https://linear.app/heycohen/issue/ODE-21/find-rehearsal-times-when-all-band-students-are-available. Detailed UI remains undecided; no backend/UI implementation now. |
| Complete connected enrollment | Wire the chosen experience to the authoritative saved outcome regardless of production entry point; carry known context into that experience. | Withdraw the finding that intentionally unwired standalone/Beta enrollment is a product inconsistency. Beta exists to test UI/workflows and does not require production parity or preservation of every route. |
| See saved service selections | Do not silently hide unresolved saved pricing models, levels or materials. | An implementation bug to fix within the established editor, not an owner discovery/design assignment. Retained warnings/removal controls are not automatically approved UI. |
| Use the current Calendar | Target the latest operational Calendar work, not parity with the prototype Calendar. | Preserve newer behavior and verify the selected operational journey. This decision does not certify release readiness. |

Engineering follow-up, not new UX scope: rejected onboarding curriculum/discount
saves were reproduced locally with forms marked clean/closed before persistence,
no unload protection and loss on reload. Canonical logout also omits the shared
navigation request. Correct the existing save/draft/departure chain; do not treat
mounted in-memory state as durable recovery or add another save/download workflow.
These findings qualify earlier broad draft-protection claims. No application code,
database, flags or deployment changed as part of this retrospective documentation.

## Current continuation — confirmed saves retain the original editor

When saving school configuration fails, the edited values and existing Save
action now remain available instead of the form closing or becoming clean before
persistence. The actual onboarding host passes an explicit persistence
acknowledgement through SchoolSetup to curriculum, materials, discounts, discount
policy and agreement saves. Ordinary record saves use the same acknowledgement.
No replacement editor, extra save step or download workflow was introduced.

- Only confirmed saves update the editor's committed configuration. The original
  surface is inert while saving to prevent edits/cancel from racing acknowledgement.
- A definite validation rejection (422) permits an explicit corrected retry at the
  same revision. Conflicts, permission errors, uncertain transport and malformed
  acknowledgements remain fail-closed. No blind uncertain-write retry.
- Onboarding now uses the shared document/link/traversal/programmatic departure
  guard. Canonical logout asks it before clearing identity or invoking logout.
  The work-area links no longer ask a second time after the shared capture guard.
- Saved unavailable pricing models, disabled/unknown levels and missing materials
  are rendered through existing selection/list/removal controls, not hidden or
  replaced with another warning/remediation screen. No retained warning UI imported.

Fresh local evidence: 1,512 offline security/academy tests, TypeScript, changed-file
ESLint and whitespace checks pass. Actual desktop/mobile components (1440/390px)
pass delayed/rejected curriculum, material, discount policy, discount and service
save checks, unload/programmatic cancellation, validation retry/reload, unresolved
reference visibility/removal, and the original Save → Staff → Calendar → reopen
journey. Logout handler tests prove a canceled exit causes no auth/storage/router
side effects. These are fictional loopback transport/storage checks, not hosted
compatibility, deployment, owner visual acceptance or real-account acceptance.
The existing sample-storage browser suite also passes at 1440/390px, including
PDF/discount reload, quota recovery and stale-tab refusal. Screenshot inspection
confirms the exercised controls remain in the existing compositions, but the
isolated host blocks external images and does not serve the logo asset; those
missing assets prevent a claim of complete visual fidelity. Browser traversal
coverage remains limited to the shared guard's supported Navigation API behavior;
no cross-browser back/forward acceptance is claimed.

Supporting scripts: `scripts/security/check-school-save-failures-browser.cjs`,
`scripts/security/school-logout-guard.test.cjs`; local logs:
`/private/tmp/pulse-retro-{all-final,failures-final,journey-final}.log`.
Screenshots: `/private/tmp/pulse-{save-failure,service-references}-{1440,390}.png`.
The installed Next package has no `dist/docs`; no Next API was changed.

Historical boundary, superseded by the approved Additional duties fallback below:
duty-specific Staff selection remained unrecovered
after checking active/retained files and relevant branch history. Do not implement
a new selector or continue the unapproved combined Staff page without presenting
the specific visible change for owner approval. Candidate 003's operational-duty
catalogue veto is unchanged; hosted compatibility and release/write approval still
remain. Subscription/Freeze and future Band work were not expanded in this pass.
Both dirty worktrees remain preserved; no agent-run commit, push, merge, hosted
write, migration, configuration change or deployment.

## Current release preparation — ODE-18 remains open

When an owner saves school settings or a Staff duty qualification, they should be
able to reopen the same choices without changing booked work. The bounded release
sequence and recovery decisions are now detailed in
`/Users/brunowong/pulse/docs/school-settings-release-unit.md`.

- This supersedes the older release recipe that named only candidate 003 and
  assumed a previous authorized workspace writer existed. Production metadata
  inspection found that writer absent; the matched unit must also include the
  Staff duty-ID writer/validator extension. Retained 008/009 are not reinstalled.
- Local preparation only: no exact application artifact, production-reviewed SQL
  package or verified server-side write pause exists yet. A separate disposable
  matched-release mode now exercises guarded atomic 003 → qualifications installation
  with the authorized writer initially absent and exact inverse function/ACL
  recovery. The original duty rehearsal remains separate and uses another order.
- Separate customer-data read approval is required to assess all tenants affected
  by the global qualification validator. The earlier metadata-only exception does
  not authorize that inspection. Existing assignment compatibility is unknown;
  no inferred qualifications, backfills or assignment repairs are approved.
- Operational duty-catalogue edits remain vetoed by candidate 003. Raw workspace
  service-role writes remain a permission/risk decision, not a closed security
  boundary. The unapproved combined Staff scheduling experience is unchanged and
  must not become reachable as a side effect of release flags or artifact selection.
- Next local engineering gate: freeze the bounded application manifest and review
  the local installation/recovery evidence against approved predecessor metadata.
  The new guard captures a synthetic baseline, not a trusted hosted baseline. Hosted reads,
  installation, permission/configuration changes, deployment and signed-in write
  acceptance each retain their separate approval boundaries. No hosted actions,
  UI edits, commits or pushes were performed by this release-plan continuation.
- Validation for this documentation-only continuation: existing disposable
  PostgreSQL qualification rehearsal passed again, as did all 16 focused duty/
  Staff work-settings tests and tracked whitespace checks. No new install-order
  or recovery rehearsal is claimed. Evidence:
  `/private/tmp/pulse-duty-release-plan-postgres.log` and
  `/private/tmp/pulse-duty-release-plan-tests.log`.
- Subsequent local SQL-rehearsal continuation: matched installation/recovery passed
  with full function-definition/owner/effective-ACL guards, trigger refusal, later
  incompatibility rolling back 003, pre-write recovery/reinstall, successful saves
  retained through recovery, helper privacy and unchanged catalogue veto. Recovery
  refuses ACL drift and unexpected dependencies without partial restoration. Raw
  workspace DML remains explicitly unresolved. Script:
  `/Users/brunowong/pulse/scripts/security/check-staff-duty-qualifications-postgres.cjs`
  with explicit retained checkout and `--matched-release`; evidence:
  `/private/tmp/pulse-matched-release-postgres.log`. No application/UI/hosted change
  or claim that the recovered weaker validator is safe for resumed writes.
- Validation for that continuation: both disposable PostgreSQL modes passed;
  18 focused composition/duty/Staff tests passed; changed-script ESLint and
  whitespace checks passed. Test evidence:
  `/private/tmp/pulse-matched-release-tests.log` and
  `/private/tmp/pulse-duty-matched-regression-postgres.log`. The broader 1,516-test
  suite, TypeScript and browser checks were not rerun for these script/docs changes.
- Current local release-scope continuation: an offline source/checksum inventory
  now follows the selected onboarding/Staff/Calendar/API/subscription dependencies
  and candidate SQL inputs. It intentionally blocks the current tree because
  `/Users/brunowong/pulse/app/dashboard/staff/page.tsx` directly imports the
  unapproved combined Staff catalogue/assignment screen. Existing API flags can
  advertise its entry; no runtime flags were inspected or changed. No UI was
  removed or redesigned. Inventory:
  `/private/tmp/pulse-school-settings-release-scope.json`; command:
  `/Users/brunowong/pulse/scripts/security/check-school-settings-release-scope.cjs`.
  Exit 2 means blocked, not release-ready. Static imports (including shared barrels)
  do not establish runtime activation or a bounded deployable artifact. No hosted
  reads/writes, configuration changes, commits or pushes in this continuation.
- In the same continuation, the disposable permission proposal proves raw workspace
  INSERT/UPDATE/DELETE can be refused while the tested Staff/workspace saves and
  Admin read still work. All proposed permission changes and test saves roll back;
  external jobs and assignment-write compatibility remain unverified. No live
  permission change or claim that the bypass is closed. PostgreSQL evidence:
  `/private/tmp/pulse-release-scope-permissions-postgres.log`.
- Current validation: all **1,524 security/academy tests**, TypeScript without emit,
  changed-script ESLint, syntax/whitespace and matched PostgreSQL rehearsal pass.
  Logs: `/private/tmp/pulse-release-scope-final-tests.log`,
  `/private/tmp/pulse-release-scope-types-checked.log` (exit 0). No application/UI
  code changed; browser checks were not rerun. The release-scope inventory still
  reports the unapproved Staff composition, rather than pretending a releasable
  application artifact has been assembled.

## Local school duty-list continuation

When the owner adds, renames or removes a duty, Staff selections and booked work
should keep their identity. A separate, rolled-back SQL proposal now passes local
add/rename/archive checks through the existing authorized workspace writer without
changing candidate 003 or UI. It preserves booked assignment details and Staff
qualifications; archived duties cannot gain new assignments or qualifications.
Malformed/duplicate duties, identity deletion, unknown-field changes, unrelated
settings/snapshot/root changes, foreign/staff actors and stale saves are refused.
The private helper and all test writes disappear on rollback. Existing 003 veto
remains unchanged outside this proposal.

Supporting files:
`/Users/brunowong/pulse/scripts/security/fixtures/school-duty-catalogue.sql` and
`/Users/brunowong/pulse/scripts/security/fixtures/school-duty-catalogue-rehearsal.cjs`.
Evidence: `/private/tmp/pulse-duty-catalogue-postgres.log` and
`/private/tmp/pulse-duty-catalogue-tests.log` (1,524 security/academy tests pass).
This is local feasibility evidence, not production repair or a matched release
addition. Full predecessor/recovery integration, concurrency, original onboarding
end-to-end acceptance and hosted compatibility remain open. No hosted access,
permission changes, UI edits, deployment, commits or pushes.

## Last recorded production restoration (not freshly rechecked live)

On November 28 at 23:20 UTC, production was restored using an exact source rebuild
of `96d395e1c7eaaa85390da3ce8abc1dd6ee2f0b57`:

- Deployment: `dpl_Dmn77ft93GVQRxiSWcSvecCepJU9`.
- Source checksum: `f571d86c1b33f92bf0c7f0fcd8a8b55021c4008ae0c70fa155880c3ad7ae10db`.
- Original `DemoWorkspace` route and browser/shared-workspace loading/autosave
  behavior restored. This does not prove all editor state is persisted.
- Recorded hosted build/configuration/types and local desktop/mobile checks
  passed; established aliases, login and anonymous redirect were checked.
- Actual signed-in rendering, original configuration completeness and real
  save/reopen acceptance remain unverified. No account writes were performed.
- Immediate application rollback: `dpl_4M3ki3ECGxJMBFohkTbKCoa4rXhd` (rejected
  intermediate interface, not a recommended product direction). Application
  rollback does not reverse data writes.

Evidence: `/private/tmp/headliner-original-editor-live-20261128.json`, related
`upload`/`promote` receipts and deploy log. Temporary artifacts are supporting
evidence, not durable storage or permission to repeat a deployment.

## Owner roadmap — November 28, 2026 (Pacific)

### Current continuation — select a person's school-defined duties

When I edit a staff member, I want to select the duties they are qualified for
from my school's saved catalogue, so I can retain their qualifications without
recreating duties or scheduling assignments in their profile.

- Owner approved the fallback in the existing **Additional duties** section,
  conditional on shared-component reuse and no hard-coded selector/options.
- Local implementation reuses `components/ui/MultiSelect.tsx` directly. It
  consumes onboarding's `adminResponsibilities` and stores selected stable IDs
  in the person's `adminResponsibilityIds`, independently of legacy general
  eligibility, teaching qualifications, permissions and scheduled assignments.
- Current catalogue names appear automatically. Saved archived/missing references
  stay visible/removable; unavailable duties cannot be newly granted by the API.
  Existing Save/Cancel, skeleton loading, retained rejected-save drafts, explicit
  validation retry and conflict lockout remain in place.
- Local checks: 1,516 offline tests passed; TypeScript, changed-file ESLint and
  whitespace checks passed. Chromium loopback checks at 1440/390px passed for
  shared-menu keyboard selection, save/reload/revoke, catalogue rename, unavailable
  reference removal, 422 retention/retry, conflict lockout and permission visibility.
  The broader shared Staff/contact journey also passed at both widths.
- Follow-up recovered the exact Staff/Admin SQL definitions from the retained
  release worktree (008/009), not the canonical migration inventory. The retained
  Staff writer rejects `adminResponsibilityIds`; its Admin validator checks only
  `canPerformAdmin`. These are demonstrated compatibility gaps, not evidence that
  hosted definitions match retained source. Never repeat their recorded installation.
- A **local rehearsal fixture**, `scripts/security/fixtures/staff-duty-qualifications.sql`,
  now adds strict catalogue-ID validation to the existing Staff writer and replaces
  only the Admin eligibility check with duty-specific qualification enforcement.
  No legacy-flag backfill, catalogue edit, booking or role changes. Existing
  authorization, identity, lock/revision order, reservations, availability/rest
  checks and ACLs are preserved. Unknown predecessors and incompatible existing
  assignments refuse the whole candidate. It is not an approved hosted migration.
- Disposable network-isolated PostgreSQL 17 rehearsal passed: candidate refusal
  and rollback, exact same-name person/tenant/owner checks, invalid/foreign/archived
  refusal, save/reopen/no-op/conflict, signed preview/apply, required qualification
  revocation rollback, availability/overlap rollback, cancellation then revocation,
  unavailable reference retention/removal, concurrent revision winner, private
  helper ACLs, original onboarding save preservation and unchanged candidate 003
  catalogue veto. All 1,516 offline tests passed again; TypeScript/lint/whitespace
  passed. Evidence: `/private/tmp/pulse-duty-postgres.log`,
  `/private/tmp/pulse-duty-continuation-tests.log`.
- **Initial hosted compatibility stop, superseded by the narrow approval below:** the dedicated Supabase read-only endpoint
  connected as `supabase_read_only_user` with `transaction_read_only=on`, but the
  project's safety probe returned `elevated_role=true` and
  `can_execute_public_writers=true`. Table writes and schema/database creation
  were false. This failed the standing enforced read-only policy; the initial
  probe fetched no function definitions, account rows or customer settings.
- **Owner-approved metadata-only exception completed:** owner subsequently
  approved the existing production connection solely for schema, function
  definitions and permissions in enforced read-only transactions. The dedicated
  endpoint confirmed `transaction_read_only=on`; each catalog inspection also
  required that setting. Production project `jbrntsxmibfldocsuslt`, not staging.
  No application functions were invoked, customer records read, credentials
  displayed, generic SQL fallback used or hosted changes made. This is a bounded
  exception, not a relaxation of the standing policy or release/write approval.
- Production catalog findings: Staff save function fingerprint
  `97509cc3a45eeffa66dbd23b9fa8a5a7` still has the old allowlist and no duty-ID
  support; Admin validator fingerprint `d7073082ec1f612ede022529be98f5ac`
  still has the exact general-eligibility predecessor guard. The Admin settings
  trigger is enabled. All 16 inspected required columns match expected types.
  Staff/Admin gateways are service-role executable, not anon/authenticated;
  underlying validators and pre-policy writer are private. Admin tables/resource
  bindings retain RLS and deny raw writes to all three application roles.
  `academy_workspaces` retains RLS but still grants service-role raw writes.
- The authorized workspace writer is **absent in production**. Production's
  `save_academy_workspace` fingerprint `72dd177b491614bbe5e7f58e7d90d56f`
  is the existing protected wrapper, rejecting setup changes once calendar policy
  exists. Local application calls to the new authorized writer therefore need a
  matched, separately approved database release; compatibility is not a pass.
  This inspection does not establish whether any saved assignment lacks a duty
  qualification: account-data reads were expressly excluded.
- Remaining limits: the unapproved combined Staff scheduling surface still uses
  legacy general eligibility. It was not changed or expanded. The new fixture
  does not make that surface approved or usable end to end. Candidate 003 still
  vetoes operational catalogue edits. Initial hosted metadata inspection is now
  complete and confirms missing release prerequisites. Exact release/recovery
  review, bounded data-compatibility checks and real-auth acceptance remain
  outstanding. ODE-18 stays in progress.
- No commit, push, migration, deployment or hosted write. Browser transport was
  fictional, not hosted acceptance; external images/logo are absent and cross-
  browser fidelity is not established. Linear has not been updated by this step.

Supporting evidence: `/private/tmp/pulse-duty-all-tests.log`,
`/private/tmp/pulse-duty-browser.log`, `/private/tmp/pulse-duty-types.log`,
`/private/tmp/odeon-connected-staff-{1440,390}.png`.

### Current continuation — original Save reaches Calendar and Staff locally

**Unapproved local composition — not accepted UX:** the owner-only, server-gated
Staff header entry now reuses the retained duty catalogue/Configure modal and
the native administrative assignment calendar. It preserves duty IDs, archives
removals, retains failed-save drafts and recorded assignment labels, and refreshes
the shared settings revision after assignment writes. Configure and assignment
drafts cannot overwrite one another. No replacement Staff table/profile or
onboarding admin controls were introduced by that composition. Its placement does
not follow the clarified catalogue-in-onboarding / qualifications-in-Staff flow
above; technical checks do not establish product acceptance.

Twenty-six focused tests, TypeScript, focused lint and desktop/mobile browser
checks passed. The browser exercised actual handlers with synthetic storage:
configure/archive/reopen, rejected-save retention, signed assignment review/save,
protected rest, revision refresh and permission visibility. Evidence:
`/private/tmp/pulse-admin-reconcile-tests.log`,
`/private/tmp/pulse-staff-admin-reconciliation-browser.log`,
`/private/tmp/pulse-staff-admin-{1440,390}.png`.

Release blocker: candidate 003 intentionally still rejects changes to
`adminResponsibilities` on operational schools. The new narrow owner endpoint
uses the existing authorized writer and reports that veto; it does not bypass it.
Synthetic catalogue saves are NOT proof of installed-schema persistence. No SQL,
hosted flags or records were changed; full hosted admin-time use is not complete.

Related retained UX comparison found additional gaps; see the bounded inventory
in `docs/school-settings-release-unit.md`. Do not wholesale-copy the retained
application or treat absent files as proof of missing behavior.

Teacher Save follow-up: removed requirements for hidden legacy day/time summary
fields when using structured availability. Service/location checks now follow
the editor's selected assignments and locations, not missing legacy summaries.
Owner-requested placement correction: Availability is now excluded from the
school onboarding teacher editor and retained in main-app Staff. The shared
editor defaults remain unchanged for Staff; onboarding explicitly hides the
section without clearing saved data or adding a replacement control.
Administrative-time eligibility follows the same owner-requested placement:
hidden in onboarding, retained in Staff. Desktop/mobile browser checks exercise
both enabled and disabled values, save/reopen in Staff, and exact preservation
through subsequent onboarding saves. Studio engineering is unchanged.
Loopback browser checks at 1440/390px assert Availability and its actions are
absent from onboarding, Staff availability edit/save works, and onboarding
Save/reopen preserves every saved schedule field exactly, without `days/from/to`.
Fourteen focused tests, TypeScript, focused lint and whitespace passed.
Evidence: `/private/tmp/pulse-teacher-save-browser.log`,
`/private/tmp/pulse-teacher-save-tests.log`. This remains synthetic local
acceptance, not hosted or owner acceptance.

When the owner saves an existing service in original onboarding, Staff now reads
its saved name/levels with the exact native teacher work record, Calendar offers
saved lesson lengths and verified resource choices, and subscriptions retain the
same saved labels. Reconciled the retained Calendar/Staff compositions into the
canonical worktree; preserved the original onboarding destination and Save flow.
No new replacement onboarding or transfer/review screen was introduced.

Local acceptance now includes the actual original editor -> Save -> leave ->
Staff qualification label -> Calendar resource choices -> reopen exact service
and lesson lengths, at 1440/390px. Existing Staff save/reload, permission visibility,
draft retention and Calendar correction/preview/conflict journeys also pass.
Browser transport/identity/storage are synthetic; this is not hosted acceptance.

Unapplied replacement candidate 003 narrowly permits existing-record service
length, staff availability and room label/capacity edits through the original
authorized writer. It preserves owner authority, revision conflicts, exact
identities, unknown fields, operational policy, room bindings and snapshots.
Recorded assignment/level edits remain outside this exception. Unreconciled active
enrollments block scheduling changes. Exact retained reservation validation and
the installed Admin trigger can veto a save, rolling back data, revision and audit.
Confirmed lessons retain required qualifications and saved lesson lengths.

Disposable PostgreSQL proved safe saves/reopen and rollback for incompatible
lengths, removed qualifications, unavailable teacher hours, insufficient capacity,
timezone mismatch, binding tampering and unknown settings, plus concurrent save
conflicts. This does not certify real school resources or install SQL anywhere.
Candidate 003 supersedes 002 for the verified operational schema, not a migration
sweep; 001 remains the alternative canonical-only candidate. Do not reinstall
retained Staff/Admin 008/009.

Current final checks: 1,498 tests, TypeScript, focused ESLint and whitespace pass.
Read-only preflight SQL was exercised in disposable PostgreSQL and refused both
superuser and table-write access. It has NOT been run against hosted storage.
Evidence: `/private/tmp/pulse-calendar-staff-all-tests.log`,
`/private/tmp/pulse-calendar-staff-types.log`,
`/private/tmp/pulse-calendar-staff-lint.log`,
`/private/tmp/pulse-safe-settings-postgres.log`,
`/private/tmp/pulse-calendar-staff-onboarding-browser.log`,
`/private/tmp/pulse-settings-journey-browser.log`,
`/private/tmp/pulse-calendar-browser.log`, `/private/tmp/pulse-staff-browser.log`.

Owner review: loopback port 3317 hosts the actual original editor, Staff and
Calendar with fictional in-memory data and actual API handlers. No hosted
credentials or account storage; restarting resets it. Script:
`/Users/brunowong/pulse/scripts/security/preview-school-settings-local.cjs`.
The local review deliberately refuses Calendar writes; it is not scheduling
acceptance. Separate synthetic browser/database checks exercise those guards.

Remaining release gates: enforced read-only hosted compatibility, exact reviewed
artifact selection from dirty worktrees, explicit release/write-pause approval,
and bounded signed-in acceptance. Prepared plan:
`/Users/brunowong/pulse/docs/school-settings-release-unit.md`; compatibility SQL:
`/Users/brunowong/pulse/scripts/security/school-settings-hosted-readonly.sql`.
No real workbook import, live source-ID repair, policy/binding creation, account
write, flag change, migration, deployment, commit, push or merge was performed.
Both dirty worktrees remain preserved. ODE-18 remains In Progress; full operational
reconciliation is not declared complete.

### Supporting previous continuation — saved settings reach subscriptions

When the owner saves school service/level names, existing subscription cards and
contact list/detail/post-edit responses now consume the same tenant's persisted
configuration. Recorded service IDs and level IDs are used; legacy numeric levels
use their existing level ordinal. No service or teacher is matched by name. The
original level value is preserved separately from the saved display label. The
existing summary/card displays that label without a replacement UI or workflow.
Teacher assignments still resolve by the enrollment's native person ID, including
same-name staff; saved settings do not grant qualifications or change assignments.

Already supplied evidence was located and read locally: the November 27
subscription export (245 rows, 217 active), private lesson configuration workbook,
and all 14 approved teacher identities. Do not request these again or repeat the
mapping approval. They are private source evidence, not permission to import or
overwrite newer saved configuration. The recorded ten missing teacher external-ID
repairs remain prepared, not applied; see the retained worktree's exact repair
evidence rather than inferring that approved identity means completed storage.

Acceptance checks: account-writer/API transport -> persisted-state reader ->
actual subscription summary passes with synthetic storage. List/detail/post-edit
agreement, tenant isolation, no lookup on denied access, duplicate/sample refusal,
unchanged recorded enrollment/teacher identity, and missing-account compatibility
are covered. Actual existing profile panel passed at 1440/390px with saved service
and custom level labels, recorded teacher, no overflow/runtime errors or writes.
This is synthetic local evidence, not hosted SQL or real-auth acceptance.

The Calendar/Staff continuation above supersedes this earlier subscription-only
boundary. Workbook import and full real-account operational reconciliation remain
unfinished. No calendar policy, room mapping, qualification or schedule is invented.

Supporting evidence: `/Users/brunowong/pulse/lib/school-subscription-settings.ts`,
`/Users/brunowong/pulse/scripts/security/school-subscription-settings.test.cjs`,
and `/private/tmp/pulse-subscription-consumers-{all-tests,types,lint,browser}.log`.
The final full run passed 1,449 tests and TypeScript after consumer alignment.
Changed-file ESLint has zero
errors and one pre-existing unused `optionsFor` warning in Contacts.

Finish outcomes, not infrastructure initiatives. The agent owns technical sequencing
and should ask only for genuine product decisions, missing access or bounded live
write/release approval. Do not make the owner manage implementation steps.

1. **Configure my school once and find it unchanged when I return — ODE-18.**
   Only active implementation priority. Finish the original editor's compatible
   account save path, preserve complete settings and drafts, enforce owner settings
   authority without blocking staff operations, then verify desktop/mobile signed-in
   save → leave → reopen. No replacement UI or owner backup/transfer prerequisite.
2. **Use that configuration throughout the school — ODE-19.** Reconcile existing
   operational Calendar, classroom bindings and Staff/Admin connections into the
   canonical application. Verify actual saved resource identities/commitments;
   do not rebuild completed connectors or treat historical empty counts as current.
3. **Trust the booked result everywhere — ODE-6.** Reuse the existing atomic private
   enrollment writer and profile schedule cards. Verify booking → Calendar → correct
   student/account-holder profile, permissions, refresh, conflicts and retry safety.
   Preserve registration/terms dependencies; shared booking is not private booking.
4. **Release each usable outcome deliberately — ODE-9.** Prepare one exact release,
   activation, data-impact, acceptance/cleanup and recovery package when needed.
   This is a gate across milestones, not an extra feature or a reason to hold a
   separately usable setup fix. No live writes/deployments authorized by this plan.
5. **Then expand.** Return to Teacher Day, shared lessons, substitute reporting,
   billing and the agreed agent-proposal direction after the trusted core works.
   Do not expand those implementations during school-setup completion.

ODE-5 and ODE-15 are canceled as standalone initiatives per owner direction.
Necessary preservation safeguards remain under ODE-18. Existing work is retained;
no new download, transfer, recovery screen or owner checklist is implied.

### Corrected completed-work baseline

Read-only source review confirmed operational Calendar routes/APIs, room-binding
onboarding writer, Staff editor, Admin assignments/protected breaks and shared
contact subscription cards already exist in the retained checkout. Profile refresh
already includes same-window notification, BroadcastChannel and focus/reopen.
These components are absent from canonical main: reconcile, do not rebuild or
copy the retained application wholesale. Focused recheck: 37 tests passed; log
`/private/tmp/pulse-wiring-recheck-20261128.log`. No new browser/live check claimed.

The exact Staff/Admin 008/009 installation record in
`/Users/brunowong/pulse-main/docs/operational-admin-release-gate.md` records successful
installation on November 27, 2026 UTC. It supersedes older uninstalled/native-Admin
missing notes in the retained delivery index. Application enablement and signed-in
acceptance remain outstanding in that record, not freshly verified hosted state.
Do not repeat installation. Freeze/held-slot implementation exists in retained
source; check compatibility of the selected release path, not a new-feature build.

## Jobs and delivery gates

| Job | Linear position checked November 28 | Remaining outcome |
| --- | --- | --- |
| Keep work recoverable and prepare safe storage | ODE-16/17 Done | Maintain recovery protections; not enrollment release |
| Backup/download initiative (not a user job) | ODE-5 Canceled | Safeguards only under ODE-18; no standalone release or owner task |
| Transfer initiative (not a user job) | ODE-15 Canceled | Preserve data under ODE-18; no new workflow or owner checklist |
| Configure my school once and find it unchanged | ODE-18 In Progress | First finish line: original editor, full persistence and signed-in acceptance |
| Enrol a student into a deliverable lesson | ODE-19/7/6/9 Backlog | Availability, registration, schedule integrity and separately approved rollout |
| Teaching day and shared lessons | ODE-10 Backlog; ODE-13 In Progress | Dependencies and real saved behavior before release claims |
| Correct charges and routine assistance | ODE-14/11/12/8 Backlog | Later milestones; real payments/messages need bounded approval |

## Current engineering queue

Owner direction after the integration rehearsals: avoid repetitive safety-test
loops. The combined SQL fixture is parked at its documented authority/caller/release
gates; do not expand it merely to increase test coverage or counts. Prioritize
concrete original-editor defects. Live-policy block authority and release-chain
selection need an explicit bounded decision before a deployable combined path.

1. Finish the remaining original-editor account-save integration for ODE-18;
   stop re-auditing already-fixed materials, discounts and browser recovery unless
   a demonstrated defect requires it. Select a compatible caller/database unit
   without weakening existing operational resource protections.
   Fresh November 28 read-only verification below confirms the hosted database
   already has the retained policy wrapper, no authorized gate, and zero workspace
   rows. Canonical-only migration is not a valid hosted release. Do not deploy the
   current account caller alone or initialize from sample/browser defaults.
2. Verify the exact original editor's saved configuration and owner/staff behavior;
   prepare a bounded approval package for signed-in writes/release when necessary.
3. After ODE-18, reconcile the completed operational pieces for ODE-19 and prove
   the joined booking/Calendar/profile outcome under ODE-6. Use the roadmap above.
4. Keep local implementation, tested behavior, recorded installation/deployment
   and owner acceptance distinct. Do not restart SQL permutations or broaden scope
   merely because a live approval is pending; report the exact blocker.

Use `/Users/brunowong/pulse-main/docs/odeon-delivery-control.md` for historical
release/WIP evidence, not its superseded "current release" headings as direction.

## Local continuation — original editor persistence

Housekeeping now makes the canonical location explicit in AGENTS, README,
repository map, branch rules and integration directions. Standing release policy
is available in this checkout. Both worktrees and their unrelated dirty files are
preserved. Linear ODE-18 received a correction explaining the final original-UI
restoration; its status remains In Progress.

Bounded local implementation (not deployed):

- Original curriculum/material and discount save callbacks now retain a versioned
  catalogue in the existing school setup/workspace envelope. No new API, migration,
  flag, control, banner, styling or account-transfer workflow.
- Reopen restores materials/PDFs, enabled levels, custom level names, discount
  rules and combination/order. Saved empty libraries stay empty. Missing legacy
  metadata is not evidence that historical choices were recovered.
- Invalid catalogue metadata blocks workspace load/save rather than overwriting
  the saved copy. Existing corrupt-storage/quota errors and shared revision checks
  remain in place. Storage failure does not mutate the supplied draft.
- Navigation synchronization depends on whether a configured workspace exists,
  not every parent setup-object update, avoiding unintended draft resets.

Validation: 11 offline tests pass; full checkout TypeScript, changed-file ESLint
and `git diff --check` pass. Isolated synthetic browser checks pass at 1440px and
390px: curriculum/PDF/discount save → storage settlement → reload, draft retention,
original Headliner branding, no replacement controls, no overflow/runtime errors.
The loopback host bundles the actual original DemoWorkspace/SchoolSetup but stubs
Next navigation/API transport; this is not compiled Next route/auth acceptance.
An isolated optimized Next production build also completed successfully, including
types and page generation, using synthetic loopback database configuration and
no copied environment files/customer secrets. Receipt:
`/private/tmp/pulse-original-persistence-build-20261128.log`. This is not a hosted
production-configuration check or signed-in browser check of the compiled route.

Remaining technical scope: real account owner-only authority, stale-save behavior
in the actual original UI, failure recovery/retry, original-data completeness,
cross-tab conflicts and production compatibility still require bounded review.
The old workspace API uses staff-manage permission; do not claim ODE-18 owner-only
acceptance from local persistence checks. Large PDFs can exceed browser quota;
this patch does not introduce managed file storage or change upload limits.

## Local continuation — failed saves and stale browser tabs

- Browser workspace saves now compare the stored copy with the copy this editor
  loaded/last saved. A sequential stale tab cannot silently overwrite a newer
  copy, including externally cleared storage. Identical writes remain safe.
- Storage-full/unavailable errors keep the original editor mounted and its state
  intact. A later existing save action retries rather than remaining permanently
  blocked. Successful retry clears the existing error notice. Conflict and invalid
  load blocks are not automatically retried or replaced with sample records.
- No controls, layouts, styling or copy were added; existing storage-error and
  conflict messages are reused. No account permission policy was changed: the
  workspace endpoint also saves operational records, so a blanket owner-only
  restriction would need a separate caller/data-boundary review.

Browser checks at 1440px/390px now exercise an injected quota failure, retained
editor, recovery through the next save, a second tab's newer write, stale-save
refusal and unchanged newer storage. Earlier curriculum/PDF/discount reload checks
also pass. TypeScript, changed-file ESLint and whitespace checks pass.
The focused offline suites now pass 14/14, including cross-account refusal and
membership-check failures before workspace domain access. Those authorization
tests exercise mocked identity/database responses, not a live account.

Limit: localStorage comparison is not an atomic lock. Perfectly simultaneous
read/check/write races and same-tab writers outside this host are not solved by
this change. The shared-account path still uses server revisions; this pass does
not redesign that path, automatically retry uncertain account writes or claim
real-account acceptance. All changes remain local/uncommitted and undeployed.

## Autonomous roadmap batch — November 28, 2026 (Pacific)

Owner direction: work in substantial roadmap batches without pausing for minor
details or requiring screen supervision. Ask only for material product decisions,
missing access or separately bounded production/write approval. Track engineering
details here and in Linear; do not confuse autonomous development with autonomous
production operations.

Locally implemented, not deployed or accepted:

- ODE-18: each loaded shared account now owns its save queue and revision. Changing
  account disposes pending old-account saves; late responses cannot update the new
  queue or report success/failure in its place. The load/save boundary also refuses
  to enqueue a previous account's state while the new account loads.
- Shared saves snapshot submitted state, serialize requests and coalesce queued
  edits to the latest draft. Success must acknowledge exactly the next revision.
  Conflicts, failed/uncertain writes and malformed acknowledgements stop the queue;
  there is no blind retry. An already submitted request may still commit after
  navigation: disposal is not server-side cancellation or rollback.
- ODE-19/6 groundwork: unknown, non-finite, fractional, zero or negative room
  capacity can no longer be offered as available or accepted by the existing
  browser booking domain. No booking UI, room assignments or capacity policy was
  redesigned. This does not implement live resource binding or held occupancy.
- Corrected an outdated source-contract assertion to retain the intentional
  boolean-configured dependency that prevents parent updates resetting drafts.

Validation: 239 offline academy/persistence/rescheduling tests pass. The actual
original editor loopback harness passes at 1440/390px for curriculum/PDF/discount
reopen, storage-full retry, stale-tab refusal and retained drafts, with no overflow
or runtime errors. Shared-account lifecycle tests use deferred synthetic requests;
they do not establish authenticated route/browser or real-account acceptance.
TypeScript, changed-file lint and whitespace checks pass. The final isolated
optimized Next build including the account queue and capacity safeguard passed
with exit 0 using synthetic loopback configuration and no copied environment
files or secrets.

Evidence: `/private/tmp/pulse-roadmap-{all-tests,types,browser,production-build}-20261128.log`.
All existing unrelated dirty work remains untouched. No commits, pushes, merges,
schema installation, account writes, configuration changes or deployment.

Next substantive roadmap work: review canonical versus retained implementation
boundaries for held occupancy and recurring availability; extend proven scheduling
checks locally without inventing native identities, resource bindings, weekly
commitments or owner acceptance. Preserve the remaining ODE-18 owner-settings
authorization audit: shared workspace staff-manage permission also supports
operational records and must not be restricted wholesale. Canonical caller review
found DemoWorkspace loads the envelope and its extracted writer saves it; the
service-only SQL routine atomically checks the envelope revision but does not
distinguish school-rule changes from operational changes. Enforcing owner-only
settings needs a scoped, revision-safe server/domain change (and disposable DB
rehearsal), not just hiding editor controls or changing a blanket permission.
No authority changes were made. ODE-18 remains In Progress;
ODE-19/6 are not complete. Real-school compatibility and bounded release acceptance
remain the path to shipping, not cosmetic iteration or more replacement UI.

## Continuation — recurring choices agree with confirmation

November 28, 2026 (Pacific), local only:

- Compared the retained operational freeze projection with the canonical preview
  model. The retained SQL requires operational lifecycle, series, segment and native
  enrollment input dependencies absent here. No partial SQL transplant, invented
  identities/bindings, synthetic held lessons or new Freeze feature was introduced.
  Existing held-slot work remains preserved in the linked worktree, not reconciled
  or released by this pass.
- Fixed the canonical enrollment picker checking only the first date while final
  confirmation checks 52 weekly dates. Both now use the same bounded horizon and
  require one suitable room throughout. Later time off, closures, duties, saved
  subscriptions without materialized lessons and sibling drafts affect choices.
  One-off lessons still check only their date. This is not infinite availability
  or a newly approved live booking horizon.
- Retained the actual LessonSchedule and all styling/controls unchanged. Saved
  occupancy is cached separately from editable sibling drafts. Weekly expansion
  and per-date indexing avoid repeatedly processing the whole generated calendar.
  Informal synthetic full-sample-week resolver timing improved from roughly 4.6s
  during initial implementation to 1.1s cold / 0.85s warm. These are local harness
  timings, not production performance acceptance; remaining picker cost warrants
  measurement in the real workflow before release.
- Added regressions for first-versus-last-week conflicts, stable-room requirements,
  sibling isolation/cache freshness, malformed dates, bounded horizon, unmaterialized
  subscriptions, duplicate refusal and unchanged source data after a later lesson
  fails. The latter proves pure local projection rollback, not server transactions.

Validation: 245 offline academy/persistence/rescheduling tests pass; TypeScript,
changed-file ESLint and whitespace checks pass. Actual unchanged picker synthetic
browser checks pass at 1440/390px: conflicting weekly time absent, one-off/cleared
time selectable, no page overflow/runtime errors. Inspected screenshots separately;
mobile retains the existing horizontally scrollable grid, not a redesigned layout.
Original editor curriculum/PDF/discount reopen, quota recovery, stale-tab refusal
and draft retention also pass at both widths. Final isolated optimized Next build
passes with synthetic loopback configuration and no copied environment files.

Evidence: `/private/tmp/pulse-recurring-{all-tests,types,picker-browser,editor-browser,production-build}-20261128.log`.
The picker fixture host is disposable test support, not a new product page or owner
acceptance task. Neither browser harness verifies real authentication, bindings,
timezone/DST behavior or server-side concurrency. ODE-18 remains In Progress;
ODE-19/6 remain open. No commit, push, deployment, schema installation, production
configuration or real-account write. Existing unrelated work remains intact.

## Continuation — scoped owner settings authority (unapplied)

November 28, 2026 (Pacific): added local migration
`202611280001_academy_workspace_settings_authority.sql` and changed the canonical
workspace PUT to use its authorized gate. No UI was changed. The gate rechecks
tenant membership, role, status, authentication source and staff-manage permission,
holding those rows through the write. Owners may change settings; authorized staff
may save operational snapshot changes and `setup.resourceBlocks`. Every other
setup key, including future keys and catalogue materials/discounts, is protected.
Only an owner can initialize a workspace. Settings comparison and optimistic
revision check occur under the same workspace row lock. Old service-role RPC
execution is revoked; the route never falls back when the new gate is unavailable.
The API also refuses malformed/uncertain success receipts and revision overflow.

Disposable network-isolated PostgreSQL 17 rehearsal passes owner/staff separation,
changed/deleted/unknown setup sections, legacy-auth rules, invalid/revoked/cross-tenant
membership, stale writes, real competing owner/staff writes, unchanged rejected
state/revision/audit, browser-role/old-RPC denial and upgrade/rollback/reapply without
data changes. Route tests cover gate absence, denial, forged/invalid receipts and
verified actor/auth-source forwarding; shared writer tests stop on 403 without
replaying pending changes. This is local evidence, not authenticated live acceptance.

Release gates remain:

- Deploy the migration and API as one reviewed unit; absent migration means saves
  fail closed. Do not install this onto retained operational-policy wrappers without
  dependency reconciliation: the installation preflight now explicitly refuses
  known retained operational schema markers. This is a canonical-only gate.
- Legacy `withPackagedOfferings` can add missing group/event defaults on load. Such
  a staff submission correctly fails settings authorization. The local compatibility
  continuation below separates display defaults from persisted values without a
  permission exception, seed or server merge; live acceptance remains outstanding.
- Service-role direct table access is a trusted backend capability, not constrained
  by this RPC gate. Identity authentication still belongs to the API; passing an
  actor ID from a privileged backend is not independent end-user authentication.
- Table/permission changes may contend with saves; bounded transaction/deadlock
  failures must fail closed, not be blindly retried. Real browser permission UX,
  actual setup completeness and signed-in save/reopen still need acceptance.

Recovery rehearsed for this migration only: pause workspace writes/roll back the API
first, drop `save_authorized_academy_workspace(uuid,uuid,text,bigint,jsonb)`, restore
`save_academy_workspace(uuid,uuid,bigint,jsonb)` search_path to `public` and grant its
EXECUTE to service_role only. This restores the old weaker settings policy, not a
safe normal operating state; do not reopen writes without explicit review. Do not
alter workspace rows/revisions or grant browser access. Reapplying the new migration
reinstates the gate without changing data. Do not run recovery against additional
operational wrappers or hosted databases without approved dependency review.

All changes remain local, uncommitted and undeployed. ODE-18 remains In Progress;
no hosted schema/configuration, records, flags, deployment, commits or pushes.

Validation: 345 offline academy, persistence, rescheduling, tenant-selection,
account-identity and membership-login tests pass. Full TypeScript, changed-file
ESLint, script syntax and whitespace checks pass. Final isolated optimized Next
build passes with synthetic loopback configuration/no environment files. Original
editor browser regressions at 1440/390px still pass curriculum/PDF/discount reopen,
quota recovery, stale-tab refusal and retained controls/drafts with no overflow or
runtime errors. Those browser tests use synthetic transport, not the new SQL gate
through a signed-in browser. No UI files were changed in this authority batch.
Disposable PostgreSQL container and loopback editor host were stopped/removed.
Evidence: `/private/tmp/pulse-authority-{postgres,all-tests,types,editor-browser,production-build}-20261128.log`.

## Continuation — legacy display defaults versus saved settings

November 28, 2026 (Pacific), local and unapplied:

- Shared-account loading now captures an isolated original/settings-display pair.
  Missing or saved-empty group/event offerings still display the same packaged
  defaults. Unchanged display-only values serialize as their exact original absent
  or empty values. No UI, sample-workspace upgrade, SQL policy or permission changed.
- Actual offering edits/removals and all other setup sections remain submitted to
  the existing authority gate. Once an explicit offering edit is acknowledged,
  returning to the initial display values is a real persisted edit too. Queued
  drafts are snapshotted, then serialized against the latest acknowledged boundary
  only when sent. Account projections cannot share or mutate baseline state.
- Offline regressions cover missing/empty/custom settings, operational lesson/block
  saves, original state immutability, explicit edits and queued owner edit/revert.
  Disposable PostgreSQL also exercises this actual projection with the unchanged
  gate: staff operational saves succeed without seeding defaults; offering edits
  are denied without changing saved state/revision/audit.
- Read-only retained-wrapper review: `202611260003_operational_onboarding_policy.sql`
  renames the old implementation and wraps `save_academy_workspace`. The authorized
  gate would still invoke that wrapper, not bypass it. Its table-level workspace
  lock is acquired after the new gate's row lock, and it prohibits calendar-policy
  edits and all setup changes once live policy exists (including resourceBlocks).
  Reconcile lock ordering and operational-policy authority before combining paths;
  the canonical rehearsal does not prove compatibility. No linked files changed.

Validation: 349 offline tests pass, full TypeScript and changed-file ESLint pass,
as do whitespace checks and disposable PostgreSQL authority/concurrency/recovery
rehearsal. Existing original-editor browser checks pass at 1440/390px for saved
curriculum/PDF/discount reload, quota recovery, stale-tab refusal, retained controls
and drafts, with no overflow/runtime errors. Browser transport remains synthetic
and these checks target sample persistence, not shared-account projection through
authenticated SQL. No new visual design or visual-parity acceptance is claimed.
The optimized Next build was not rerun in this continuation; the prior authority
batch's build is historical evidence only.

Evidence: `/private/tmp/pulse-compat-{focused,all-tests,types,postgres,editor-browser}-20261128.log`.
ODE-18 remains In Progress; ODE-19/6 remain open. Real signed-in acceptance, original
setup completeness, operational wrappers/bindings/held occupancy and reviewed API +
migration rollout remain release gates. No commit, push, deploy, hosted migration,
configuration/flag change or real-account write. Unrelated dirty work is preserved.

## Continuation — enforce canonical-only migration installation

November 28, 2026 (Pacific), local only:

- Added a transaction-initial preflight to the unapplied authorization migration.
  It raises SQLSTATE `55000` before function creation or ACL changes when retained
  operational series, resource bindings, the renamed workspace writer or onboarding
  gateway exists. Partial installations are refused too. No operational wrapper or
  settings permission was weakened, and no UI or application code changed.
- Extended the disposable PostgreSQL rehearsal to optionally read exact retained
  SQL from an explicit local checkout argument. Rehearsed migrations
  `202611240002`, `202611240003`, `202611240004`, `202611260002` and `202611260003`
  with synthetic foundation tables in a cached-image, network-isolated container.
  No retained application, environment files, identities or school records copied.
- Confirmed retained live-policy snapshot saves and stale revision refusal still
  work. Both owner and staff setup/block changes are refused; browser roles cannot
  execute either writer and service_role cannot execute the private underlying
  writer. Refused gate installation leaves every saved state/revision/audit value,
  public function body, ACL, search path and security mode unchanged.

This is an enforced installation boundary, **not combined-path reconciliation**.
It does not support installing operational wrappers after the gate either; later
migrations could reset writer grants or recreate incompatible locking. The runtime
refusal added below protects the new API path, not the complete migration chain. Combined
release still needs a reviewed migration chain, consistent lock ordering across
onboarding/corrections/saves and an explicit decision about resource-block versus
live-policy review authority. Do not change retained rules simply to make tests
pass. No migration-specific rollback over retained schemas has been authorized or
rehearsed. The prior canonical-only recovery procedure remains bounded as stated.

Validation: 350 offline tests and changed-file ESLint/whitespace checks pass.
Disposable canonical authority/concurrency/rollback/reapply and partial/complete
retained-schema refusal checks pass. Test results
are recorded in `/private/tmp/pulse-wrapper-{all-tests,postgres}-20261128.log`.
No TypeScript, browser or optimized build rerun is claimed for this SQL/test-only
continuation. The disposable container was removed. ODE-18 remains In Progress;
ODE-19/6 remain open. No commit, push, deploy, hosted migration, configuration/flag
change or real-account write; linked worktree and unrelated changes preserved.

## Continuation — reverse ordering and fail-closed membership status

November 28, 2026 (Pacific), local and unapplied:

- The authorized save function now repeats the operational-schema check before
  authorization locks or workspace access. Exact retained migrations applied after
  the gate cause authorized owner/staff saves to fail closed with SQLSTATE `55000`.
  Partial retained-schema markers are also refused at runtime. This is a sequential
  schema-change safety check, not synchronization with concurrent DDL; releases
  must still pause writes and use a reviewed migration chain.
- Membership status must be non-NULL. SQL's three-valued comparison previously
  allowed a NULL status through the local gate if its role/permission checks passed.
  The API remains a separate identity check, but the database now independently
  refuses this malformed state. Disposable tests cover owner/admin/legacy-owner
  membership under both Supabase and legacy auth, without persisted changes.
- Rehearsed exact reverse migration ordering using synthetic foundation tables and
  the retained SQL chain. Confirmed a remaining independent risk: retained policy
  migration grants service_role the old workspace wrapper again. Runtime refusal
  does **not** undo that grant, secure the old RPC, or reconcile live policy. Neither
  ordering is approved for release; no retained files or permissions were changed.
- Competing retained owner/staff snapshot saves complete with a five-second SQL
  statement bound: one winner, one stale conflict, one revision increment and
  unchanged live setup. This tests the retained wrapper in isolation, not combined
  onboarding/correction concurrency or production contention/performance.

Validation: 351 offline tests pass, changed-file ESLint/script syntax/whitespace
checks pass, and disposable PostgreSQL authority/concurrency/recovery, installation
refusal and reverse-order checks pass. Evidence:
`/private/tmp/pulse-reverse-{all-tests,postgres}-20261128.log`.
No TypeScript, browser or optimized build rerun for this SQL/test-only batch.
Disposable container removed. ODE-18 remains In Progress; ODE-19/6 remain open.
Original UI and unrelated dirty work preserved. No commit, push, deployment,
hosted migration, configuration/flag change or real-account write.

## Continuation — isolated combined-authority candidate, not a migration

November 28, 2026 (Pacific): created local SQL test fixture
`scripts/security/fixtures/academy-workspace-operational-authority.sql`. It is
outside the migration directory and is not an approved installation/release unit.
The canonical migration still refuses operational schemas. No linked files changed.

Candidate behavior and disposable evidence:

- Uses retained calendar-table → membership/native-table → workspace-table/row lock
  ordering, adding permission-table protection and fresh actor/auth-source/status/
  role/permission checks. Both old writer RPCs lose service/browser execution;
  only the authorized gate is service-executable. The gate still calls the retained
  policy wrapper internally, preserving its resource-review restrictions.
- Staff snapshot saves work with live policy. Owner/staff setup and resourceBlocks
  edits stay denied once live policy exists. Before policy exists, owner settings
  changes and staff blocks remain possible; unknown settings remain owner-only.
  Neither owner nor staff can initialize/change calendarPolicy through autosave.
- Tested rejected roles/cross-tenant/unknown actors, missing status, permission
  removal, unsupported transaction isolation, browser access and old-RPC access.
  Denials preserve saved state/revision/audit. Candidate installation does not
  rewrite workspaces. Two candidate snapshot saves yield one winner/one conflict.
- An actual retained onboarding **read** and candidate staff save complete within
  five-second statement bounds. Calendar corrections and onboarding writes are
  not exercised concurrently here; no combined-path performance acceptance.
- Rehearsed fail-closed recovery replaces only the authorized function with its
  canonical rejecting body while keeping both old writer grants revoked. Data,
  revisions and audit fields remain unchanged; saves intentionally become unavailable.
  This is not a hosted recovery command or approval to restore the weaker old RPC.

Remaining before this could become a reviewed migration: test the broader retained
chain (provisioning/administration/Freeze), corrections and onboarding writes;
reconcile grants/search paths across all wrappers; define a bounded installation
and recovery unit. The retained application still calls the old RPC, so candidate
revocation would break it unless its caller is switched in the same reviewed unit.
Broad table locks serialize schools and can contend with revocation and calendar
operations; do not claim production throughput. Live-policy block editing remains
a material workflow/authority boundary, not silently relaxed by this candidate.

Validation: 351 offline tests, changed-script ESLint/syntax/whitespace and expanded
disposable PostgreSQL checks pass. No application, UI or canonical migration changes
in this batch; no TypeScript/browser/optimized build rerun. Evidence:
`/private/tmp/pulse-combined-{postgres,all-tests}-20261128.log`.
Container removed. ODE-18 remains In Progress; ODE-19/6 remain open. No commit, push,
deployment, hosted migration, configuration/flag change or real-account write.

## Continuation — actual onboarding/cancellation writes and later SQL

November 28, 2026 (Pacific), local rehearsal only:

- Added `scripts/security/fixtures/academy-workspace-operational-writes.cjs`, called
  by the existing optional retained-chain PostgreSQL harness. Actual owner onboarding
  save and candidate staff autosave race on one workspace revision: one succeeds,
  one conflicts, with no lost settings or snapshot edits. If onboarding conflicts,
  the fixture explicitly submits it against the new revision for subsequent checks.
- Created isolated synthetic native relationships/series/occurrence and exercised
  the actual calendar gateway preview/apply for an occurrence cancellation. Preview
  is read-only. Cancellation and autosave use separate revisions and produce exactly
  one calendar audit; setup remains unchanged by the staff write.
- Initial rehearsal correctly refused correction approval when autosave changed the
  workspace revision after preview (`Calendar preview changed; review again`). Test
  now preserves that safeguard: a raced stale refusal must leave calendar image/
  audit untouched, then the fixture obtains and explicitly approves a fresh preview.
  There is no product blind retry or fingerprint weakening. Race order is not forced;
  either correction-first success or autosave-first stale approval is valid. The
  initial failure log was superseded by the passing final receipt.
- Applied exact retained provisioning (`202611260004`) and Admin (`202611260009`)
  migrations in the disposable database. Neither reopens the two old writer grants;
  staff autosave passes with the Admin settings trigger installed and no assignments.
  These checks do not exercise provisioning/Admin writes, populated assignments or
  the intervening full retained chain. Candidate SQL and canonical gate unchanged.
- Read-only Freeze inspection confirms dependencies on enrollment lifecycles and
  recurrences, with additional resource-binding/lifecycle locks. No Freeze migration
  installed or combined Freeze behavior claimed. Broader chain reconciliation,
  populated Admin/Freeze contention, retained caller switch and live-policy block
  authority still gate any deployable integration.

Validation: expanded disposable PostgreSQL write/concurrency/recovery checks pass
with five-second statement bounds on competing operations; 351 offline tests and
changed-script ESLint/syntax/whitespace pass. Evidence:
`/private/tmp/pulse-write-integration-{postgres,all-tests}-20261128.log`.
No application/UI/canonical migration changes, TypeScript/browser/optimized-build
rerun or authenticated acceptance. Container removed. ODE-18 remains In Progress;
ODE-19/6 remain open. No commit, push, deploy, hosted migration, configuration/flag
change or real-account write. Linked worktree/unrelated dirty work preserved.

## Continuation — finish browser-storage recovery defect, park SQL loop

November 28, 2026 (Pacific): returned to original-editor persistence rather than
expanding the combined SQL candidate. Fixed durable-storage presence checks:
an existing empty entry is corrupt, not an absent workspace and not permission to
overwrite it with an older session copy. Missing remains strictly `null`. An empty
session entry also fails load rather than silently initializing sample records.

Once a valid session workspace is written durably, denied session cleanup no longer
reports a failed load. The durable copy remains authoritative; a failed durable write
still leaves the session recovery source intact. No UI, workflow, SQL or authority
changes. Storage comparison remains non-atomic, as previously documented.

Validation: 354 offline tests pass; full TypeScript, changed-file ESLint and whitespace
checks pass. Actual original-editor synthetic browser checks pass at 1440/390px for
empty durable preservation and migration with denied cleanup, plus existing
curriculum/PDF/discount reload, quota recovery, stale-tab refusal and retained drafts.
These are synthetic sample-browser checks, not authenticated shared-account or owner
acceptance. No production build rerun. Evidence:
`/private/tmp/pulse-storage-recovery-{focused,all-tests,types,browser}-20261128.log`.
Loopback host stopped. SQL candidate stays test-only and parked; no additional
database rehearsal in this batch. ODE-18 remains In Progress. Unrelated work intact;
no commit, push, deploy, hosted migration/configuration change or real-account write.

## Continuation — original account transport and retained drafts

November 28, 2026 (Pacific), local only:

- Actual Chromium execution exposed a blocker missed by mocked fetch tests:
  calling native `fetch` as `options.request(...)` binds the options object as its
  receiver and throws `Illegal invocation`. The extracted writer now invokes an
  unbound transport. Regression covers the receiver and the actual browser/API path.
- JSONB/editor object-key ordering is no longer treated as an edit. Canonical
  fingerprints ignore object property order, retain array order, and leave actual
  payload/projection acknowledgement ordering untouched. Account opening performs
  no implicit save; display-only offering defaults remain unpersisted.
- Failed account saves keep the original editor mounted, including a material
  draft entered while the request was in flight. Conflicts/permission failures
  still stop the queue without retries or false success. Failed initial loading
  retains the existing error surface and never mounts sample data. Account changes
  clear stale status and remount the editor for the newly loaded account.
- The original status slot uses the existing account writer status instead of
  declaring `Changes saved.` before the account acknowledges. No new surface,
  controls, navigation, styles or product copy; sample behavior remains unchanged.

Validation: 356 offline tests, full TypeScript, changed-file ESLint and whitespace
checks pass. Original editor browser checks pass at 1440/390px for both sample
storage and account transport. Account checks exercise actual workspace GET/PUT,
membership authorization, writer and projection with synthetic identity/database
responses: delayed loading, zero writes on open, delayed save acknowledgement,
levels/material/PDF/discount reopen, conflict and permission draft retention, stopped
queue and separate account values. They do **not** execute hosted SQL or real auth.
No optimized Next build or real-account acceptance claimed in this continuation.
The installed Next 15.5.29 package has no `dist/docs/`; no Next API was changed.

Evidence: `/private/tmp/pulse-school-account-{all-tests,types,lint,browser,local-browser}-20261128.log`.
Account screenshots at `/private/tmp/pulse-school-account-{1440,390}-20261128.png`
are test artifacts, not owner visual approval. Existing styling/layout is untouched.
Screenshots were inspected separately: desktop/mobile form geometry remains intact;
the external logo is blocked by the network-isolated harness, and the existing
sample disclaimer remains visible on its synthetic account rendering. Neither is
evidence of hosted branding fidelity; no logo/copy redesign was attempted.

### Fresh hosted compatibility findings — read-only, not a release

Enforced `SUPABASE_RUN_READ_ONLY_QUERY` against project `jbrntsxmibfldocsuslt`
confirmed `current_user=supabase_read_only_user`, `transaction_read_only=on`:

- Retained `save_academy_workspace` and `operational_onboarding_gateway` are
  installed; the former still refuses all setup changes after live policy exists.
  `save_authorized_academy_workspace` is absent. Source bodies were read, not run.
- `public.academy_workspaces` has **zero rows** at this check. This is a fresh
  aggregate observation about this table/project only, not a claim that the school
  has no configuration anywhere or permission to investigate browser profiles.
- The installed owner onboarding gateway can initialize storage but requires
  validated native teacher identities and an explicit calendar-policy envelope.
  The original editor does not collect that policy/binding review. Routing normal
  saves there blindly would fail validation or invent authority. Generic autosave
  also cannot provide owner-only settings authority or bypass the policy wrapper.

Supporting receipts: `log_piqFFhZkb8Kc` (signatures/ACL), `log_StMY4e6skOSG`
(aggregate presence), `log_ZHDvshmx9TSX` (installed function bodies).

### Bounded release assessment

The newly fixed client files are `DemoWorkspace.tsx`, `SchoolSetup.tsx` and
`academy-workspace-writer.ts`; they depend on the prior local catalogue/projection/
storage work and cannot be released independently as a working account-save fix.
The current workspace API requires a gate that is absent hosted. Its canonical-only
migration explicitly refuses the installed operational schema. The test-only combined
SQL candidate remains parked and is not part of an approvable migration package.

Before release: select a compatible owner settings writer that preserves existing
snapshot/resource identities and operational policy protections, establish the
authoritative existing configuration without sample promotion, and bound the first
real-account initialization/write. No automatic conversion, calendar-policy seeds,
new review workflow or owner recreation checklist. Any application/migration unit
must include write pause, exact dependencies/ACL changes, data-preserving recovery
and explicit approval; do not reinstall Staff/Admin 008/009.

ODE-18 remains In Progress. ODE-19/6 are unchanged. Both dirty worktrees preserved;
no commit, push, merge, deployment, hosted migration/configuration change or account
write. Read-only access is available; the remaining seam is authority/data provenance,
not a missing fetch connector or another round of SQL rehearsal permutations.

## Current continuation — compatible catalogue writer, initialization still blocked

November 28, 2026 (Pacific), local only. When the owner changes catalogue choices,
the original editor must reopen those exact values without changing calendar
authority. Added a bounded installed-schema writer candidate in
`supabase/migrations/202611280002_operational_workspace_settings_authority.sql`.
This supersedes the previous blanket conclusion that no compatible writer exists;
it does **not** complete ODE-18 or establish configuration provenance.

- Owner-only level names, the existing catalogue envelope (materials/PDFs,
  enabled levels, discounts/order), and service curriculum links can pass the
  retained blanket setup refusal. Every service identity/value, school identity,
  unknown field and operational section must still compare equal. This is not
  permission to change programs, plans, timezone, staff or resource policy.
- Staff retain the existing permission-checked operational snapshot path;
  resource-block changes still follow the installed wrapper's policy restriction.
  Both old direct writer grants are revoked. Membership/permission checks and
  revision comparison happen in one transaction with the retained lock order.
- The retained revision writer supplies update attribution and the installed
  Admin trigger still runs. No bindings, teacher mappings, policy seeds,
  snapshots or setup defaults are rewritten during installation.
- Absent/null/non-live workspace initialization is explicitly refused without
  inserting a placeholder. The original editor already refuses to open such an
  account. Configuration provenance and the approved initialization operation
  remain unresolved; no browser-profile investigation or sample conversion.

Validation: 1,442 offline tests pass across `scripts/security/*.test.cjs` and
`scripts/academy/*.test.cjs`; full TypeScript, changed-test ESLint and whitespace
checks pass. Updated one stale restoration-source assertion to require the existing
account-loading guard rather than reject its stronger account isolation. No UI
implementation changed. Disposable PostgreSQL 17 coverage passes with the exact
retained onboarding/provisioning/Staff/Admin function definitions: catalogue and
curriculum save/reopen, staff denial and operational success, stale/concurrent
revisions, revoked owner, sample rejection, unchanged resource/calendar images,
disabled-trigger installation refusal and AFTER UPDATE veto rollback. Admin
assignments are absent in this fixture: this is not confirmed-Admin acceptance or
proof against every later installed migration. The old rehearsal candidate remains
test-only. No new hosted compatibility check or optimized Next build claimed.

Original-editor account browser regressions also pass at 1440/390px: actual API
transport with synthetic identity/database replies, delayed loading/acknowledgement,
save/reopen and retained conflict/permission drafts. This browser pass does not
execute the new SQL or establish real-auth acceptance. No visual implementation
changed; fresh visual parity/owner acceptance is not claimed.

Evidence: `/private/tmp/pulse-owner-settings-{sql,all-tests,types,lint,browser}-20261128.log`.
The SQL run completed successfully (exit receipt `pulse-owner-settings-sql-20261128.exit`).

### Proposed installation boundary — not approved or ready to run

1. Establish the actual authorized configuration source and exact existing
   workspace/snapshot envelope. A zero-row aggregate is insufficient. Determine
   the first-account installation payload and recovery before requesting writes;
   no default snapshot, name-based bindings or calendar policy may be invented.
2. Fresh enforced read-only checks must compare the actual writer bodies,
   roles/permissions, Staff 008, Admin 009/trigger, and subsequent workspace
   triggers/writers with this candidate. Do not reinstall 008/009. Local coverage
   is not an installation-history receipt or full hosted-schema parity.
3. Explicitly approve one application/database unit: current workspace API,
   original editor/storage/catalogue/projection/writer dependencies, and **002
   only** on the retained operational schema. Canonical-only 001 must be excluded;
   an ordinary pending-migration sweep would hit its intentional refusal. The
   existing test fixture is not part of that installation unit.
4. Pause workspace/settings/Staff/Admin/calendar writes at the application entry
   points while capturing exact function definitions, owners, ACLs and the target
   workspace revision/state/attribution. No new product pause screen is authorized.
   Apply the transactional SQL only after dependency verification. Revoke direct
   execution of both retained save RPCs; grant only the authorized gate to
   `service_role`. No table/RLS grants or feature flags change.
5. Verify read-only load and grants first. Separately approve the bounded owner
   edit → save → leave → reopen and permission/conflict acceptance actions on
   named records. Signed-in acceptance and an authoritative initialization test
   are still required; synthetic browser/API replies cannot substitute for them.
6. On failure keep writes paused; restore the application and disable the new
   gate's service-role grant rather than reopen weaker direct writers. Preserve
   saved rows/revisions/attribution. Any data restoration must compare the captured
   revision and account for later writes under separate approval, never reset an
   entire table. Retained onboarding/Staff/Admin functions are not replaced by
   this candidate. Restore reviewed definitions/ACLs only after a specific recovery
   decision, then recheck before lifting the write pause.

ODE-18 remains In Progress. ODE-19/6 remain queued. Both dirty worktrees preserved;
no commit, push, merge, deployment, hosted migration/configuration change or real
account write. This is a locally tested partial integration, not a release request.

## Current direction — onboarding creates the account configuration

Owner clarification, November 28, 2026 (Pacific): configuration is entered in the
original school onboarding experience; saving it persists to the account and the
main app consumes that same configuration. A separate source-selection/provisioning
workflow is not the product requirement. This supersedes the preceding claim that
an absent account inherently needs a configuration-provenance decision from the owner.
It does not authorize overwriting an existing configuration or changing role grants.

Local implementation now opens the original editor for a verified absent account
at revision zero, using empty configuration/operational collections rather than
sample-school fixtures. Opening is read-only. The existing Save changes action
creates revision one; subsequent onboarding saves update the same workspace. The
SQL candidate allows owner-authorized initial configuration only with the exact
empty operational envelope and no invented calendarPolicy. Staff settings authority
is unchanged; the user's role wording is not treated as permission to elevate roles.
Existing populated accounts still load their persisted values, never a fresh draft.

Checks: 1,444 offline tests, TypeScript, changed-file ESLint and whitespace pass.
Disposable PostgreSQL integration passes actual initialization, subsequent program/
plan configuration update, exact reopen and stale initial revision refusal alongside
the retained policy/ACL checks. Browser coverage now includes an absent account,
zero writes on open, first school-details save and reload, in the original editor.
Evidence: `/private/tmp/pulse-onboarding-first-save-{all-tests,types,sql,browser}.log`.

Still not complete: main-app consumer agreement across all settings and safe changes
to scheduling-sensitive configuration once operational policy exists. The current
candidate still preserves that wrapper restriction; do not claim every onboarding
field is fully integrated merely because initial save works. Real-auth/hosted SQL,
fresh hosted compatibility, release approval and bounded account acceptance remain
outstanding. No UI redesign, production change, commit, push or merge.

## Completion — staff availability, duties and shared lessons

November 30, 2026 (Pacific). ODE-19's staff-availability/duties outcome and ODE-13's
shared-lesson outcome are implemented against the school's real data:

- 211 active enrolments all have an operational schedule: 190 series plus 34 active
  shared-roster seats. Zero active enrolments lack a series or roster seat.
- Ten shared sessions carry their real rosters, including the Wednesday Performance
  band, La Paz/Josh, ManiaC/Scott, Anomaly Syndrome and the Thursday bands.
- Fourteen staff records are saved: thirteen teachers have evidence-backed service
  assignments, levels capped at Level 3, weekly availability and all ten duties;
  Cohen Roden is admin-only with all ten duties and no teaching assignment.
- Bruno Wong remains Band-only. Level 4 folds to Level 3; Foundations maps to the
  parent instrument at Level 1; Tiny Keys, Little Rockers and Band keep their own
  services.
- Staff saves now ignore pending a-la-carte requests; active lessons still require a
  series or roster seat (`202611300012_staff_active_only_gate.sql`).

Verified through `operational_onboarding_gateway` at revision 224: 19 teacher rows,
Noah 5 availability blocks/8 assignments, Drew 7/10, Cohen 0/0 with 10 duties.

Limits, stated plainly: OPUS truncates qualification lists ("and N others"), so the
saved assignments use only services proven by teaching history or named in the
owner's excerpt; hidden services were not invented. The seven stale pending
a-la-carte requests were cleared on November 30; their full rows are backed up at
`/Users/brunowong/odeon-private/calendar-reconciliation-20261130/pending-7-backup.json`
(SHA-256 `9cd81e29a3fcf397fc3464b7222cc74ab39cebb531023d5bccd6c108a5f8b9e8`).
Provisioned lessons still have no in-app edit/move/cancel path;
corrections use the audited data path the owner accepted.

## Acceptance — owner setup save/reopen, November 30, 2026 (Pacific)

Signed-in acceptance used a one-time recovery session for the existing owner
membership. The password was not changed. The UI resolved to Bruno Wong and the
school's own 19 teachers / 18 services.

- Changed only the school phone: 202-555-0100 → 202-555-0199. Saved, left the
  editor, reopened on desktop 1440px and mobile 390px; both showed 0199.
- Restored 202-555-0100 and saved. A fresh session then read 0100 on desktop and
  mobile. Workspace revision moved 224 → 226; no other field changed.
- Evidence: `/Users/brunowong/odeon-private/ode18-acceptance-20261130/`
  (`saved-mobile-0199.png`, `reopened-desktop-0100.png`,
  `reopened-mobile-0100.png`, `setup-overview.png`, `verify.log`).

Identity mapping resolved with owner approval: the owner membership now links to
the `bruwong@gmail.com` auth user (previously `admin@headlinermusicacademy.com`).
The previous membership and both auth users are backed up in
`owner-membership-backup.json`. A personal recovery session returned
`isOwner: true`, `email: bruwong@gmail.com`, `canUpdateCredentials: true`, and
opened `/school-setup` with the school's 19 teachers. Evidence:
`personal-owner-session.png`. The `admin@` auth user remains but is no longer the
owner membership.

## Release — ODE-6 native enrollment composer live

The native enrollment composer and its API are on `main` and deployed to
production at `https://app.headlinerma.com`. Feature commit `48462776`; route
fixes `cac70ecb` and `e48518ba`; policy-optional SQL migration
`202611300014_native_enrollment_without_policy.sql`.

Production flags added: `ENABLE_NATIVE_ENROLLMENT=true`,
`ENABLE_OPERATIONAL_CALENDAR_CORRECTIONS=true`,
`NEXT_PUBLIC_ENABLE_NATIVE_ENROLLMENT=true`, and a dedicated 32+ byte
`OPERATIONAL_CALENDAR_PREVIEW_SECRET` (value not recorded here). The additive
invitation schema `202611260006_account_holder_invitations.sql` is applied; the
native enrollment tables/functions already existed.

Verification: 16 API tests, TypeScript, ESLint and the production build pass.
The signed-in owner page loads real inputs — 316 people, 296 students, 190
series and 4,940 occurrences. Three adaptations were required for the current
school: no reviewed policy is required, no-room lessons remain in teacher/student
conflicts with empty room fields, and setup/reservation validation derives
service and occupancy from the real enrollment/roster when policy is absent.

**Booking accepted.** Shaun Bass, Voice Level 1, Josh Brent, Thursdays 17:00,
Rolling Stones, 30 minutes, 2026-12-10 through 2027-06-05. Enrollment
`dd17b507-fc2c-44af-843e-909d726745d7`; series
`59335d2a-4433-4138-ac8d-01749f954a1f`; 26 confirmed occurrences through
2027-06-03. The existing Kay Bass account now has Kay as its account holder using
the owner-provided `kaybass414@gmail.com` / `+19259636699`; Shaun remains attached
to that account.

The calendar API returns 4,966 occurrences, including all 26 Shaun lessons. The
student profile shows “Voice · Level 1, Private · 30 min, Thursday at 17:00,
Josh Brent.” A deliberate duplicate preview was refused with “Calendar resource
overlap.” Active enrolments are 212, with zero active enrolments lacking a
schedule; workspace revision is 227. Invitation tables remain empty; publishing
terms is required only before inviting an account holder. Payment remains
uncollected by design.

Release package: `/Users/brunowong/odeon-private/ode6-release-20261130/release-package.md`.

## Account payer support — enabled globally

The existing-account payer path is enabled in production with
`ENABLE_ACCOUNT_PAYER_ENROLLMENT` and `NEXT_PUBLIC_ENABLE_ACCOUNT_PAYER`. It uses
an existing account summary as the payer without creating a person or account
and without copying any contact value onto a student.

- The production API returns 222 eligible account summaries.
- Production test: `Tim Shaw (account)` selected in the real contact picker, with
  Alison Shaw shown as the child; preview returned 200 with 26 occurrences and
  `contact_person_id: null`.
- No apply was made for that family. No person, account, family link or student
  phone/email was created or changed; native operations remain 1 (Shaun only).
- Migration `202611300015_account_payer_enrollment.sql` adds the existing-account
  branch to `create_native_enrollment`.
- Account summaries remain display-only in Contacts; they are used only as the
  payer for an enrollment, never as messaging recipients or student details.

## Enrollment UI corrections — December 1, 2026

- The account-holder card now contains the **Classes are for this person**
  toggle, instead of placing it below the card.
- Enrollment uses one stable 960px wizard width across steps; scheduling no
  longer expands the whole task to 1100px.
- Selecting an available time keeps that block in place and only applies the
  selected treatment; it no longer becomes a booked block or changes lanes.
- The Back/Continue footer is sticky at the bottom of the viewport.
- The explanatory **Review enrollment** notice is removed from the final native
  step.
- Native **Save & close** is relabeled **Save draft**, because it writes a
  draft and stays on the page. It shows **Draft saved** beside the action after
  a confirmed save; the page URL resumes that draft. Embedded/prototype editors
  that collapse to a saved record retain **Save & close**. Leaving through a page
  link now opens the styled **Leave without saving?** dialog; refresh/tab close
  retains the browser-level warning.

- Native enrollment uses the dashboard’s full task width instead of the 960px
  wizard column, including step 1. Its calendar starts lessons only on the hour
  or half hour; quarter-hour grid rows remain for layout. A chosen availability
  slot keeps its position because lanes are computed from the full option set;
  overlapping alternatives remain clickable so choosing another replaces the
  current choice without reflowing the calendar. A teacher already selected for a
  different overlapping lesson remains unavailable; only the active lesson’s own
  alternatives are switchable. Availability results are cached by day/time and
  lesson signature, so changing the selected time reuses the grid. Service
  selection defaults to Level 1 when it is offered. The calendar stays mounted
  across active-lesson switches, and its scroll position belongs to the calendar,
  not the lesson. The selected treatment is unchanged. The room picker is
  replaced by a read-only **Best available room** outcome; the proposal assigns
  the smallest compatible room that is free for every occurrence. A signed-in
  browser pass is recorded below.

The existing 44 enrollment tests exercise the **prototype** editor, so 12
native tests cover the native label and render, draft status, dashboard width,
half-hour starts, Level 1 defaulting, contact-card footer, selected-slot lane
stability, switchable overlap alternatives, calendar-level scroll persistence,
cached availability, styled navigation warning, best-room assignment and
final-step heading. They do not replace a browser pass.

## Contacts service column — December 1, 2026

- Contacts now shows **Service** by default, before **Funding**. The column uses
  current enrollment instruments, with session/plan/class names as fallbacks; it
  aggregates unique services on family rows and keeps the full value in the
  title.
- Existing Contacts table preferences migrate once to include Service without
  restoring columns a user later hid. Service remains available in Table
  Preferences.
- Verified in a fresh local session: the Contacts headers are Name, Phone, Email,
  **Service**, Funding, Instructor. Evidence:
  `/Users/brunowong/odeon-private/enrollment-ui-verification-20261201/contacts-service-column.png`.

## Enrollment UI browser verification — December 1, 2026

A one-time owner session was used on `app.headlinerma.com`; no password was
changed. The live signed-in page was checked at 1440px and 390px. **No draft was
saved and no enrollment was applied.** Production verification was rerun after
deployment `dpl_5FNZ7Fc1ag5ks87NYH4kx18y58NK` (commit `c433ddc7`, containing
`eb91b290`).

- Desktop task width measured 1132px; mobile measured 334px. The 960px cap is
  gone, including step 1.
- Step 1 showed read-only **Room: Best available room** and no room picker.
- Voice Level 1 open options were only `:00` or `:30` (for example 2:00, 2:30,
  3:00, 3:30, 4:30, 6:00). No `:15`/`:45` starts appeared at either size.
- A 60-minute Bass check produced 18 calendar blocks before and 18 after
  selecting 3:00 pm with Drew Johnson. Clicking the overlapping 3:30 pm option
  then switched the same lesson to 3:30; all 18 blocks stayed in their original
  positions. The selection update completed in 49 ms locally and 26 ms on
  production instead of the previous two-second delay. The selected styling was
  left as it was; color was not part of this change.
- With two lessons on the form, selecting Bass set **Level 1** automatically on
  both. Setting the calendar scroll position to 420 and switching between the
  lesson cards preserved 420. The calendar remains a single mounted surface.
- Leaving the dirty form via **Contacts** opened the styled Pulse dialog
  **Leave without saving?** with **Keep editing** and **Leave without saving**.
  Keep editing returned to the unchanged form; Leave without saving reached
  Contacts. No browser confirmation appeared.
- A preview-only request for Voice Level 1, Tuesday 2:30 pm, assigned
  `room-carole-king` (“Main / Carole King”) automatically. The review modal said
  no records had been saved; **Create reviewed enrollment and schedule** was not
  clicked.

The switchable-overlap and cached-availability correction is live in commit
`c433ddc7` (code `eb91b290`). A teacher already selected for another overlapping
lesson remains unavailable.

The Level 1 default and calendar-scroll correction is commit `a167a060`. Its
production deployment `dpl_6Di5moSJAW27Q4ndDj8cm11JtT1Q` was still building
when last checked; the two-lesson Level 1 and 420px scroll-preservation check is
local evidence at this writing.

Evidence: `/Users/brunowong/odeon-private/enrollment-ui-verification-20261201/`
(`desktop-step1.png`, `desktop-step2.png`, `desktop-preview.png`,
`production-warning-modal.png`, `production-selected-stable.png`,
`mobile-step2.png`, `local-warning-modal.png`, `local-level-scroll.png`).

## Calendar booking chooser

The live calendar now opens the existing booking-type card chooser instead of
forcing **Block / unavailable**. Lesson and Single lesson cards route to
`/dashboard/enrollment`; Studio, Band rehearsal, Event, Staff duty and Block
continue through the existing booking modal. The Resource Blocks editor keeps
its intentional block-only mode. Signed-in browser verification is still
outstanding.

## ODE-18 acceptance — owner confirmed, Done

Live owner evidence is recorded in
`/Users/brunowong/odeon-private/ode18-acceptance-20261130/`:

- Changed only the school phone, saved, left, reopened on desktop 1440px and
  mobile 390px; both showed the new value.
- Restored the original value and confirmed it in a fresh session on both sizes.
- Workspace revision moved 224 → 226; no other field changed.
- The owner membership now links to `bruwong@gmail.com`; a personal recovery
  session returned `isOwner: true` and opened `/school-setup` with the school's
  19 teachers.
- The settings branch is merged into `main`.

The owner confirmed the acceptance test passed on December 1, 2026. ODE-18 is
Done in Linear. This closes the school-settings save/reopen boundary only.

## ODE-7 prerequisite audit — December 1, 2026

Read-only production schema check:

- `terms_versions` and `account_invitations` exist, and
  `publish_terms_version`, `create_account_invitation` and
  `accept_account_invitation` are installed. Both tables currently contain zero
  rows, so no terms are published and no invitation has been issued.
- At audit time, the band-removal migration was **not** applied. Its helper
  `remove_band_member_with_calendar` and both calendar-review triggers were
  absent. The migration file existed only in checkpoint `cb946bbf`, not in the
  current tree. The migration was applied later on December 1; see below.
- At audit time, the live `DELETE /api/bands/members` path deleted the membership
  first and then ended matching band enrollments. The **Remove from band** dialog
  only confirmed that the band enrollment would end; it did not review affected
  lessons.
- Band workspace writes are enabled by default.

Implication: invitation infrastructure is present, but registration still needs
published terms and an invitation decision. Band removal is now installed and
has passing live checks below; ODE-7 must not be marked done until registration
is complete.

### Prepared branch — safe band removal

Branch `feat/ode7-safe-band-removal` adds the checkpoint migration and wires the
band removal path to `remove_band_member_with_calendar` when calendar corrections
are enabled. It requires the account owner, rejects cross-origin requests, never
falls back to the old delete/end path, returns an explicit calendar-review
requirement, and links to the affected calendar series. The Remove dialog now
holds the user on the review step instead of pretending removal completed.

The migration was applied to production on December 1, 2026, and the removal
function and both protective triggers were verified present. The branch was
merged into `main` as `46c56f27`. The safe-removal code is live through
`dpl_4gZ9LVbbDMuqv5BPEpDWCWDNyXpZ`; the later documentation commit
`2fbf6eeb` was still building when last checked.

Live owner verification:
- **Young Thursday Band / Alek Kurdin:** the API returned 409 with
  `calendar_review_required: true` and series
  `cab69e60-0c36-432a-8136-4d38bdc31c56`; the modal showed the calendar-review
  link. No membership or enrollment was changed.
- **AJ Athena Band / AJ Parrera:** this was a duplicate/legacy band record. The
  owner approved canonicalising **New Thursday Band** and archiving AJ Athena.
  The stale AJ Athena prospect memberships were removed, Elijah Shifrin was
  moved to New Thursday as a prospect, and the ended Athena enrollment and its
  attendance history were preserved.
- The follow-up migration `202612010001_band_removal_scope.sql` was applied to
  production. It scopes the membership-delete guard to the band being left, so
  a stale membership in one band is not blocked by another band's lessons;
  ambiguous band/group enrollments remain conservatively blocked.
- A post-cleanup live API check returned 409 with
  `calendar_review_required: true` and series
  `18379d3d-3ed4-44d2-b432-5cd2fb41b5b5` for **New Thursday Band / AJ Parrera**.
  The archived AJ Athena Band no longer appears in the working band list, and
  New Thursday shows AJ, Athena, and Rowan confirmed with Elijah as a prospect.
- No membership or active enrollment was changed by the New Thursday check.
  The old AJ Athena enrollment remains ended and intact.

The cleanup therefore resolves the false block without weakening the real
calendar-review guard. Registration and real signed-in acceptance remain open;
no terms or invitations were created.

Validation on the merged branch: 38 focused band route tests, TypeScript and
ESLint pass.

## ODE-7 account-holder registration — terms published

The account-holder invitation support is recorded as applied in production
(`account_holder_invitations`, migration history `20261201011913`). Runtime
checks exposed two missing grants in the original installation:

- `service_role` had execute permission on the invitation functions but no
  direct table access; the terms list and invitation functions therefore failed
  closed with 503.
- The invitation functions call `operational_onboarding_owner`, but
  `service_role` lacked execute permission on that helper.

`202612010002_account_invitation_service_access.sql` restores only the required
table access, and `202612010003_account_invitation_owner_helper_access.sql`
grants the helper execution permission. Anon and authenticated access remains
revoked.

The existing public **Headliner Music Academy Terms and Conditions** page dated
August 11, 2026 was approved as the registration terms and published in
production as version `2026-08-11`:

- Body length: 2,405 characters
- SHA-256: `638d80511a08de18d45c199a67428f16682f9db96d353f5f77e167e14df35ec2`
- Published at: December 1, 2026 at 20:32 UTC
- Invitations created: none

The registration page displays the exact published body before acceptance.
Families must check the acceptance statement themselves; staff have no path to
accept terms for them. The acceptance record retains the terms version, body
hash, timestamp, user agent, and single-use invitation evidence.

Controlled acceptance — December 1, 2026:

- The owner created a single-use invitation for the existing **Bruno Demo
  Account** (Noah Demo Account, `bruwong@gmail.com`); no email was sent.
- A clean browser context with no staff cookies loaded the invitation page and
  received the published `2026-08-11` terms.
- Acceptance returned 200 and recorded invitation
  `2c70a7d9-46d1-4be5-abba-1d91a5163c5e` at
  `2026-12-01T20:46:57.921337Z`.
- Stored acceptance hash:
  `638d80511a08de18d45c199a67428f16682f9db96d353f5f77e167e14df35ec2`;
  it matches the published terms hash exactly.
- Browser evidence: HeadlessChrome/147 on macOS; acceptance recorded a
  non-empty user agent.
- `enrollments_updated: 0` because the demo account has no native enrollment
  carrying `registration_status = required`; the invitation acceptance itself
  is persisted and verified.

The public acceptance route fix is commit `9523b63f`; the middleware
regression test passes. The owner approved the link-only acceptance scope:
possession of the single-use link is the identity check, there is no family
login, no email verification, and invitation email delivery remains
intentionally unimplemented. ODE-7 acceptance is complete.

## Contacts enrollment entry point

The owner confirmed that Contacts **Enroll new student** should open the native
enrollment form. The live action now links to `/dashboard/enrollment`; the
prototype form remains available only in its prototype area and is no longer the
Contacts destination. The anchor styling and middle-click/open-in-new-tab
behavior are unchanged. The enrollment API still enforces the owner check.

## ODE-22 local correction — school-local booking window

The connected workspace now derives its eight-week booking window and calendar
date from the saved school timezone. The fictional demo keeps its fixed
`2026-11-04` preview date; connected accounts use their current school-local
date. This is the bounded fix described in ODE-22 and does not add a new screen
or control.

Verified locally: 3 new date/window tests, TypeScript, and the existing family
booking/reschedule tests pass. Commit `170ab79c` is the Ready production
deployment `dpl_AAwSXdyBzLUNw8DTmYm7Z4bz2Bny`, assigned to
`app.headlinerma.com`. Signed-in browser acceptance has been recorded.

Signed-in owner acceptance on December 1, 2026:

- Opened the connected calendar at
  `/odeon-demo?tenant=00000000-0000-0000-0000-000000000001&screen=calendar`.
- Saved school timezone is `America/Los_Angeles`; expected school-local date is
  December 1, 2026.
- The calendar opened on **Tue, Dec 1**, not the sample November 4 week.
- The workspace API returned 200; no page errors or writes occurred.
- Evidence: `/Users/brunowong/odeon-private/ode22-acceptance-20261201/`.

A related `beta-reschedule-availability.test.cjs` assertion fails identically
on the untouched previous `HEAD`, so it is pre-existing and not attributed to
this change.

## Group service duration correction

Little Rockers and Tiny Keys are 45-minute group classes. Their saved service
catalog entries were corrected from `30, 60` to `45` in production through
`202612010004_group_class_durations.sql`. The workspace revision advanced from
230 to 231; formats, levels, plans, and all other services were unchanged.

Band remains a 60-minute group service. The group services still have no pricing
plans attached, and the live native enrollment path still accepts only private
lessons. This correction does not enable group or semi-private enrollment.

Payment choice is enrollment-level and is shared with private lessons
(`Monthly subscription` / `À-la-carte`, with payment not collected by this
flow); there is no separate group payment type to configure.

### Native group enrollment

Group services now use one shared calendar series with a roster rather than one
series per student. **Band**, **Little Rockers**, and **Tiny Keys** are the
initial group services. The editor allows multiple students in the same group
service, time, teacher, room, level, and cadence; the database enforces one
shared service/time/room and room capacity, and checks teacher, room, and
student conflicts.

The native proposal now accepts `group` format, selects one shared room and
series, and the UI shows the group format. The existing private path remains the
fallback. Payment choices are unchanged: `Monthly subscription` or
`À-la-carte`, with payment not collected.

Validation status: the group creator was exercised in a rollback-only
production database transaction with two synthetic students and produced one
shared series, a two-person roster, and capacity acceptance. No production
group enrollment or student was created. The focused native-enrollment suite
and TypeScript pass. A signed-in UI acceptance is still pending.

Semi-private lessons use the same shared-series path with a two-student cap.
The native editor now offers a format choice when a service supports both
private and semi-private, while group-only services remain Group. Semi-private
one-off lessons use the same `À-la-carte` payment choice as private lessons.

Live UI check — December 1, 2026:

- Piano now offers **Private** and **Semi-private** formats.
- Selecting Semi-private for two students produced
  **Semi-private · Piano · Weekly · 30 minutes** for both.
- Shared semi-private availability was shown; no enrollment was saved.

## Studio booking service

The first standalone service is configured as **Studio booking** with
30/60/90/120-minute single appointments. The live calendar exposes
**Add booking → Studio booking** and the room/engineer fields.

Studio engineering is stored as a staff expertise level. Noah Campos is
**Level 3**; Drew Johnson was saved as **Level 2** after correcting his missing
engineering value. Live checks confirmed **Noah at 16:00** and **Drew at
17:00**.

Acceptance save — December 2, 2026:

- Created one disposable **Studio booking** for Drew Johnson in the Control
  Room at 17:00.
- The workspace saved it (revision 235 → 236) and the calendar rendered the
  booking block.
- Removed that exact booking by ID; the workspace returned to **0 calendar
  bookings** at revision 237.

## Band rehearsal space

**Band rehearsal** is a room rental for an internal or external band, billed
at **$50/hour**. It is separate from the band program and does not attach a
La Paz/Anomaly Syndrome program roster. The live calendar exposes **Add
booking → Band rehearsal** with a **Band name** field, room selection, and the
existing space-booking rules. A teacher is not required.

No band-program group selector or participant roster is used for rehearsal.
The four known rehearsal names — Andrew Hernandez, Jennifer Bell, Bertie Gogo,
and Rob Ridge — belong in the Band name field.

Acceptance save — December 2, 2026:

- Created one disposable **Andrew Hernandez** rental in the Performance Room at
  15:00. The saved record had no group, no roster members, and no band-program
  linkage.
- The workspace saved it (revision 243 → 244) and the calendar rendered the
  rental block.
- Removed that exact booking by ID; the workspace returned to **0 calendar
  bookings** at revision 245.

## Event space

**Event space** is configured as a 60/120/180/240-minute single appointment with
`bookingKind: event`. The live calendar exposes **Add booking → Event** with
required capacity, room selection, and the existing event fields.

Acceptance save — December 2, 2026:

- Created one disposable **Event space** booking in the Performance Room at
  15:00 with required capacity 10.
- The workspace saved it (revision 241 → 242) and the calendar rendered the
  event block.
- Removed that exact booking by ID; the workspace returned to **0 calendar
  bookings** at revision 243.

Live production preview — December 1, 2026:

- Called `/api/academy/enrollments` with a two-student **Little Rockers** group
  proposal.
- Returned `200` with **2 enrollments**, **1 shared series**, and **1 shared
  occurrence set**; a preview token was issued.
- The preview left zero synthetic operations, enrollments, series, or people in
  production.
- The signed-in enrollment form now lists **Band**, **Little Rockers**, and
  **Tiny Keys**. Selecting Little Rockers for two students showed **Group**,
  **45 minutes**, Level 1, and group availability slots with Drew Johnson.
- The approved disposable production save was then exercised with Kay Bass,
  Shaun Bass, and Grant Bass:
  - preview `200`
  - apply `200`
  - 2 group enrollments
  - 1 shared series
  - 1 occurrence
  - 2-person roster
  - capacity 30
  - payment not collected
- Cleanup removed the two enrollments, shared series, roster, occurrence,
  identities, and operation; all return zero records.

## Enrollment review discard confirmation

Closing the native enrollment review via X, backdrop or Escape now asks:
**Discard unsaved changes?** **Keep editing** returns to the review.
**Discard changes** restores the last saved draft, or the starting state for a
new enrollment, and closes the review. It does not delete a saved draft or
create a booking; **Save draft** remains the explicit draft action. Page
departure is separate: while the draft is dirty, the enrollment navigation
guard asks first and the browser controls refresh/tab-close warnings. A
confirmed save clears that dirty state.

The behavior is covered by 15 focused native-enrollment tests, TypeScript and
ESLint. The discard change is in commit `35a4f554`; its production deployment
`dpl_cLRmfGq1EDgpXTARS9eYrGmMWpuW` reached Ready and was assigned to
`app.headlinerma.com`. A signed-in browser pass of the two actions has not been
recorded.

## Calendar horizon moved to December 1, 2026

The 190 imported series now start from a Dec 1 horizon while keeping every
weekday, time, teacher and room. Monday classes still first meet Dec 7; Tuesday–
Saturday classes gained their first occurrence on Dec 1–5.

- Added 139 confirmed first-week occurrences: Tue 38, Wed 41, Thu 22, Fri 16,
  Sat 22; Monday 0.
- Total calendar: 5,105 occurrences; earliest Dec 1 14:30; latest Jun 5.
- Shaun Bass’s Dec 10 booking is unchanged at 26 occurrences.
- No existing occurrence was moved or deleted; through dates are unchanged.
- No teacher/room/student overlap was found. No teacher has time-off, week or
  date exceptions covering the new week.
- Backup tables: `_backup_calendar_series_dec1_20261130` and

## Teacher's Day foundation

The existing **My teaching day** screen now reads the signed-in teacher's
operational lessons instead of the empty preview snapshot. Teacher records link
to the real person record by person ID, and a teacher account can only open its
own day; the owner retains the existing teacher-preview control.

Acceptance — December 2, 2026, using Noah Campos's real teacher account:

- Loaded **6 sessions / 7 students** for Wed Dec 2 from the operational
  calendar, with the correct lesson, room, student and teacher data.
- Saved **Present** attendance and a lesson note through the screen.
- Reloaded the page and confirmed both records came back from the server.
- Saved a family SMS follow-up as **Draft · not sent**; it survived reload and
  was never shown as delivered.
- Removed the exact attendance, note, and draft test rows; all three return
  zero records.

Persistence uses `operational_lesson_attendance`,
`operational_lesson_notes`, and `operational_lesson_message_drafts`, scoped by
tenant, occurrence, and student person. Reads are batched by occurrence.

Remaining gap: follow-up messages are saved as drafts only. The screen does not
send SMS/email and must not claim a draft was delivered. Real teacher-account
acceptance is recorded; the first write attempt exposed a missing
`service_role` occurrence grant, which was fixed before the successful pass.


## Teacher day promoted to Operations

The live teaching day now has a real Operations destination at
`/dashboard/teacher`. It mounts the same `TeacherExperience` component and
layout used by Beta — same header, Day/Week controls, summary, tabs, cards and
modals — with the live API behind it.

The existing Beta route remains available as **Teacher day preview** so the
fictional sample stays separate from the real school. The real sidebar link is
**Teacher day** under Operations.

Live check — December 2, 2026, signed in as Noah Campos:

- `/dashboard/teacher` loaded the real day with **6 sessions / 7 students**.
- Sidebar showed **Teacher day** under Operations and **Teacher day preview**
  under Beta.
- No sample-data banner, unlinked-account notice, or live-load error appeared.
- The layout and controls matched the Beta teacher design.


## Bruno's owner teacher day

The owner is also a teacher. Opening `/dashboard/teacher` now defaults the
existing **Preview teacher** selector to the signed-in owner's own linked
teacher record, rather than the first teacher in the catalogue. The owner can
still switch the selector to preview another teacher.

Live check — December 2, 2026, signed in as Bruno Wong:

- Selected teacher: **Bruno Wong**
- Today: **1 session, 4 students**
- 6:00–7:00pm · Band · Performance Room
- Students: Breannah Gonzalez, Brooks Henderson, Harper Cole, Rhett Walde
- No sample-data banner, unlinked-account notice, or load error.

  `_backup_calendar_segments_dec1_20261130` (190 series and 190 segments).
## Teacher Day simplified layout

The live Operations teacher day now uses one continuous view instead of tabs:

- Removed **Profile**, the **To do** tab, the **Schedule/Availability** tab bar,
  and the separate **Student roster**.
- Preview teacher remains for owners and admins only; teacher accounts stay
  locked to their own person record.
- The lesson card is the shared `LessonCard` with the agreed order:
  date heading outside, then time, then program · room, then student names.
- Private lessons keep **Present / No-show** attendance on the card.
- Group lessons list each student inside the card with individual
  **Present / No-show** actions. There is no whole-group attendance pack and no
  teacher-facing **Excused absence** action.
- Availability is a read-only weekday time-block summary; the School Setup
  calendar editor is no longer embedded here.
- Switching the preview teacher clears the previous day and shows the shared
  **Loading teaching day** skeleton until the new teacher resolves.

Live check as Bruno Wong (owner):

- `/dashboard/teacher` selected Bruno, showed **1 session / 4 students**.
- Card rendered `6pm–7pm`, `Band · Performance Room`, then the four student
  names, with Present/No-show and Add note per student.
- No tabs, Profile, roster, group-level attendance, or Excused absence control.
- Switching to Noah Campos showed the loading skeleton before his live day.
- Bruno has no availability blocks configured, so all weekdays correctly show
  **Unavailable** rather than invented hours.

Cancellation reasons and teacher/student last-minute distinctions remain
unavailable because the operational occurrence only carries a status today; the
UI does not infer them. The live check found no cancelled occurrence to render.

### Teacher Day visual cues — acceptance

Deterministic browser-clock check on Bruno's December 2 band lesson:

- At **18:30**, the 18:00–19:00 group lesson showed **In progress**.
- At **19:30**, after the lesson ended without marks, each student row showed
  **Attendance needed**; the card did not turn red and there was no animation.
- The student rows continued to show Present/No-show and Add note.

### Events complete-experience integration — December 9, 2026

- Owner chose connecting the complete existing Events experience, extending
  persistence for its fields, with actual payments and publishing gated. This
  supersedes the smaller staff-booking form as the intended delivery scope.
- Local first increment: migration `202612090008` and `/api/academy/events/drafts`
  preserve full unpublished editor state with school-scoped access, scheduling
  permissions, revision conflicts and a database audit trail. Saving a draft
  creates no room reservations, participants, invoices or public pages.
- The existing five-step creation composition now has one shared owner,
  `EventWorkflowEditor`, consumed by both WorkflowEditor and operational Events.
  Create event opens this editor; Save & close retains unpublished drafts and
  the existing Event drafts table resumes them. Operational Review
  hides publishing via an opt-in prop; prototype defaults remain unchanged.
  The smaller operational creation form has been removed. Booked-event details
  still use the prior operational composition and await reconciliation.
- Checked: 1,591 security tests, TypeScript, changed-file lint and whitespace
  pass. Migration 008 and draft integration assertions pass in disposable Docker
  database `event_editor_rehearsal_1209` on `pulse-rehearse-68613`. The uninstalled
  migration now includes compact workflow progress and an 8 MB ceiling so the
  established under-5-MB image uploader can save base64 images.
- Synthetic browser flows pass at 1440/390: independently delayed draft/list
  reads, configured type selection, uploaded image, multiple-day weekdays,
  multiple sessions, price/deposit/approval, policies, save/reload/resume,
  failed-save and stale-save draft retention, and gated publishing. Existing
  booking fixtures exercise Calendar/staffing/roster/waitlist/denied access;
  those bookings are explicitly seeded, not created by the new draft flow.
  Real logo and synthetic account identity now render in the review fixture.
  Screenshots live at `/tmp/pulse-events-editor-screens`; the uploaded red image
  is a synthetic one-pixel fixture. No owner acceptance or full visual parity claimed.
- Adapter increment `aae46080` adds a pure booking-proposal adapter. It resolves
  configured type/location/room/staff references,
  rejects ambiguous name matches, expands only selected weekdays using UTC date
  arithmetic, and retains separate sessions, capacities and room sets. Nine
  regression cases cover inclusive boundaries, leap days, DST, missing references,
  unsupported times and legacy free-text session schedules. Existing Calendar
  half-hour/06:00–22:00 constraints are enforced without rounding; no payment,
  publishing or reservation action is executed by the pure adapter.
  Validation for this adapter increment: all 1,600 security tests pass,
  TypeScript and changed-file ESLint pass, and whitespace checks pass. No UI,
  API, migration or production behavior was changed by this increment.
- Current local booking increment supersedes the draft-only Save event limit:
  completion validates the full configuration and calls one transaction that
  preserves the editor state, creates one event with separate session/room records,
  reserves only selected weekdays, and applies optional initial instructors through
  the existing availability authority. Rooms remain reserved while unstaffed.
  A conflict rolls back the complete booking and retains the prior saved draft;
  identical completion retries return the existing booking. Booked configurations
  disappear from the draft list and cannot be overwritten by draft saves.
- Migration `202612090009` is local/unreleased. Fresh Docker apply and service-role
  integration assertions pass in `event_sessions_verified_1209` on
  `pulse-rehearse-68613`: multiple rooms/sessions, selected dates, initial staffing,
  stale/foreign/reader denial, failure atomicity, unselected-day availability,
  secondary-room conflicts in both directions, cancellation, draft audit retention
  and retry idempotence. Existing 007 booking/staffing and 008 draft assertions
  also pass. Node suite: 1,601 passed; TypeScript, changed-file lint and whitespace pass.
- Browser checks at 1440/390 now complete the editor booking request before
  Calendar/staffing/roster/waitlist checks; no booked event is pre-seeded. RPC results
  remain synthetic browser adapters, with database behavior proved separately above.
  Reviewed Overview, mobile session details and mobile Review screenshots. A headed
  local review mode keeps the adapters active in its Chrome window; opening the
  loopback URL in another browser does not install those adapters.
- Review/release limits: saved detail editing and the complete established
  participant composition still await reconciliation. The existing event-wide
  roster conservatively uses the lowest session capacity; session-specific enrollment
  and per-session staffing are not implemented. Initial teachers reserve the entire
  event schedule. Calendar/saved operational details still display the primary room,
  although all selected rooms are reserved. Full visual parity and owner acceptance
  are not claimed. Payments/publishing remain gated; review is local/synthetic only.
- Release stays blocked. Migrations 007/008/009 were not installed in production by
  this work; re-plan the bounded release after integration and owner review. Do not
  replay already-installed migrations or push/deploy this incomplete increment.

### Events owner review corrections — December 9, 2026

- Owner approved simultaneous activities only (example: beginner music and advanced
  music), plain entry for ages/capacity, image upload at the top, unassigned rooms,
  removing the approval switch, participant-first reopening and Bands' Actions menu.
  Checkout definition/delivery is Billing › ODE-90; the existing EventReview/Sharing
  iframe markup uses `academy.example.invalid` and is not operational checkout.
- Local changes: editor copy/fields/image placement; retired approval cleared when
  operational drafts resume/save; unassigned rooms omitted from reservations;
  Participants opens first; saved Details uses readable fields and loads the saved
  image; participant Actions supports removal without deleting student/contact data.
  Shared OverflowMenu corrects coordinates within transformed Bands drawers.
- Migration 010 extends 009 and the existing roster transaction. Interested/prospect
  registrations create one canonical `lead_intakes` service inquiry per event/person,
  independent of other open inquiries or lesson enrollment. It follows BandOS's
  person-linked opportunity pattern with event-scoped deduplication. Registration
  and opportunity creation roll back together. Removal preserves prospect history.
- Docker `event_actions_verified_1209` passes migration apply, sessions/actions,
  existing booking/staffing and draft assertions, including rollback when prospect
  creation fails. Full security suite: 1,605 passed. TypeScript, changed-file lint
  and whitespace pass. Events browser checks pass at 1440/390 with synthetic RPC;
  the saved image, plain fields, participant removal and selected-session copy are
  asserted. Shared drawer menu checks pass at both widths for positioning,
  Escape/focus, Tab, outside click and action. Visual screenshots were reviewed.
  The broader Beta workflow script remains failing before the Band menu: lesson
  slot lookup timed out; Band-only mode timed out at Create band. Neither run is
  counted as a pass. Menu regression uses the actual shared components in an
  isolated local drawer fixture; full BandOS workflow acceptance remains open.
- Still unfinished: Edit event persistence and later room-assignment action,
  early room availability/capacity feedback, contact creation for new participants,
  session-specific roster capacity, public checkout/publishing and owner acceptance.
  No payment actions are shown without working delivery. No production schema or
  data writes and no deployment belong to this review increment.

### Teacher Day note placement and cancellation card

Browser check against production `600ab174`:

- Normal group card: **4 attendance groups**, **1 Add note** action; the note
  action is outside the attendance groups and appears after the student rows.
- Mocked same-day cancellation: the lesson card stays visible with the same
  time, program, room and student names, shows the **Cancelled** badge, and has
  **0 attendance groups**, **0 Present buttons**, and **0 No-show buttons**.
- The cancellation check intercepted only the browser response; no live
  booking, attendance, note, or cancellation record was changed.
- Screenshots: `teacher-day-note-placement.png` and
  `teacher-day-cancelled.png` in the local Odeon acceptance folder.

### Teacher Day student-level notes

Superseded later on December 2 by the student-context drawer below. The separate
per-student **Add note / Edit note** action and lesson-note dialog no longer
exist in the lean Teacher Day.

### Teacher Day date heading and student context drawer — December 2, 2026

- The date is no longer inside a card. In Day and Week views it is a page-level
  section heading above the lesson cards, so it reads as the date label rather
  than card content.
- Student names in private and group cards are buttons with the small expand
  arrow. They open the shared `StudentWorkspaceV3` with `teacherContext`, not a
  replacement panel.
- The drawer shows Account and Notes only. It suppresses Billing, Makeups,
  subscriptions, enrollments, contact editing, contact channels and the
  underlying Contacts table. Notes use the existing per-person
  `student-notes` and `internal-notes` APIs.
- `GET /api/academy/teacher-day/student` is lazy and teacher-scoped. It requires
  `student_context.read`, verifies the student is on the teacher's day
  (owners/admins may preview), and returns only basic account/student details
  plus family and internal note histories. Billing, subscription, scheduling and
  family-management data are not fetched.
- The summary is now **Sessions / Students / Attendance to mark**. The old
  “Lesson notes to add” count and its note actions were removed rather than left
  as dead controls.

Acceptance — December 2, 2026, Bruno Wong (owner) at `/dashboard/teacher`:

- The page showed **1 session / 4 students / 4 attendance to mark**, with
  `Today, Wed Dec 2` outside the lesson card and no “Lesson notes to add” card.
- Zero per-student Add note actions remained.
- Clicking **Breannah Gonzalez** opened the V3 drawer on Account. Notes showed
  **Shared with family / Internal only** and the Add note composer; Call, Send
  SMS, Send email, Billing and Makeups were absent.
- Family and internal notes each saved through the existing contact-note APIs
  with `201`, appeared in the drawer, and were removed after the acceptance
  check.
- Screenshots: `teacher-day-date-final.png` and
  `teacher-day-notes-final.png` in the local Odeon acceptance folder.

## Teacher role and capability foundation

Added a seeded **Teacher** role under Settings → Roles. Existing Owner/Admin
roles retain full access; no instructor membership was reassigned automatically.
The live role count is currently **0 assigned teachers**, so the role is ready for
configuration rather than silently changing production access.

New permission keys:

- `student_context.read` — basic student/account context only
- `billing.read` — invoices, balances and payment methods
- `subscriptions.read` — plans, pricing and renewal details
- `scheduling.manage` — availability/rescheduling administration
- `families.manage` — family links, holders and contact details

Teacher defaults: `staff.read`, `student_context.read`, `notes.read`,
`notes.manage`, `communications.read`, and `communications.send`. Teacher does
not receive billing, subscriptions, scheduling administration, family
management, roles, staff management or tenant settings.

The teacher-day API returns explicit capability flags for student context,
billing, subscriptions, scheduling, families, and owner/admin preview. The lean
student-context drawer is now enabled for owners, admins and permitted teacher
accounts; it is backed by the scoped `/api/academy/teacher-day/student` adapter
and saves notes through the existing contact-note routes. The separate
per-student note action has been removed.

Settings role/permission groups now label the new capabilities. Owner/Admin
continue to receive the new permission keys; UI hiding is not treated as the
security boundary — the API must omit/fetch only permitted data.

## Family relationship list, pending SQL

Run on production on December 7, 2026: the relationship migration, 19 empty shells,
the Tallman and Smith merges with five shells, and the Lorena link (no-op, already
`Self`). Held-back accounts fell 45 → 21. The merge file needed one correction,
recorded below.

A second problem surfaced during the run: both merge blocks moved
`student_accounts` rows before deduplicating, which violates the unique key when a
student already holds a link on the kept account. Both blocks now delete the stale
duplicate pointer first. Grayson Tallman is the case that exposed it.

The run log, pre-checks and restore point live in
`docs/family-cleanup-run-order-20261207.md`.

`202612041300_one_relationship_list.sql` carries a stray `$$;` after the function
body, which made the whole file fail on its first statement. It is removed. The
file was then applied to an empty Postgres 16 with stub family tables: it creates
the function, and a save sending `grandchild` stores `Grandchild` while an
unknown value is still refused. Run it before the deploy that offers Grandchild
and Friend in the panel, or those saves are rejected by the installed function.

## Staff-managed Events — December 9, 2026

### Owner review correction — release blocked

- Local placement correction: operational event components now live under
  `components/events`; `/dashboard/events` mounts them inside the existing dashboard
  shell and has an Operations Events navigation entry. Calendar carries event and
  instructor IDs to that destination. School onboarding no longer mounts or lists
  operational Events; Event types remains there. The route retains the Events flag.
- This is a placement correction using the existing operational composition, not
  full reconciliation with the broader EventExplorer creation/details workflow.
  Publishing, payments and multi-session UI are unchanged and not newly exposed.
  Owner review and full reference-experience reconciliation remain release gates.

- Owner rejected operational Events inside School onboarding. This supersedes
  prior placement/readiness claims: onboarding owns Event types and staffing
  requirements; the main app's Events experience owns event creation, instructor
  assignments and participants. Calendar must reopen events there. That correction
  remains outstanding; do not release the existing operational placement.
- Event types now uses a dedicated composition of shared Input, Textarea, Switch
  and FieldGrid controls, reusing Services' setting-row spacing and alignment.
  Available and Requires staff are switches; Minimum staff stays with its switch.
  Existing header save/cancel, validation and draft values are preserved.
- Local browser checks passed at 1440/390px: switches, conditional minimum,
  retained minimum after toggling, save/reload and no horizontal overflow.
  Screenshots: `/tmp/pulse-book-staff-screens/event-type-{1440,390}.png`.
  These checks do not constitute owner acceptance. No deployment or live writes.

### Booking before staffing — local follow-up, December 9

- Owner-approved behavior: book and reserve the room while instructors are
  **To be assigned**. Keep the event on Calendar and its roster/waitlist usable.
  Event types expose **Requires staff?** and a conditional **Minimum staff**;
  each new event retains its target. Staffing progress is advisory. Staff can
  assign multiple instructors and remove/reassign them using the existing
  Details screen. Full-event availability and collision checks still apply.
- Local migration `202612090007` validates the room for every occurrence and
  protects its reservation against later lessons/duties/settings validation.
  It permits back-to-back events, retains staffing cancellation/audit history,
  uses event-level staffing revisions, and seals the old single-instructor writer.
- Production read-only preflight found zero events/assignments, six available
  types, and the direct Admin validator (no freeze wrapper or freeze helper).
  Both the direct and wrapped layouts passed the new migration and rollback-only
  workflow fixture in disposable PostgreSQL. The fixture also covers unstaffed
  rosters, waitlists, staffing permissions, foreign-school isolation, stale saves,
  multiple instructors, removal/reassignment, unavailable staff, immutable targets,
  multi-day overlaps, adjacent bookings, cancellation and lesson/event collisions
  in both directions. Existing production migrations were not replayed.
- Desktop 1440px and mobile 390px browser checks passed type save/reload,
  booking with no instructor, Calendar reopen, two assignments, removal and
  roster/waitlist reopen. Type-checking, changed-file lint and all 1,582 security
  tests passed, including the Calendar identity regression. Screenshots were
  reviewed separately; the synthetic school logo is intentionally unreachable.
  The full-page mobile capture repeats the existing fixed navigation position;
  no navigation or branding changes were made.
- **Not deployed.** Apply only migration `202612090007` after explicit production
  approval, then deploy the application batch. Do not use the old staffing API
  after the migration; the old application needs Events disabled during a rollback.
  Preserve tables, event records, assignments and audit history. Database recovery
  is a rehearsed forward repair; never replay installed migrations or drop data.
  Saved school staffing targets have not been changed, and no live event or
  participant write test has been run. Exact production smoke records/actions
  still require approval. This section supersedes the older no-go snapshot below
  for the installed base Events schema; it does not claim owner acceptance.

- Calendar › ODE-77: the gated Events API lists saved events and creates one
  using the school's saved Event types and rooms. Locally, staff can assign an
  instructor, see the event in Calendar and reopen the same saved record from it.
  The existing writer supports a single day or a contiguous series
  of days; the preview's other scheduling and publishing options remain unwired.
- Onboarding › ODE-84: the approved Participants model is Prospect, Interested,
  Waitlisted, and Confirmed. Only Confirmed reserves a spot. Staff can confirm
  directly, or explicitly waitlist when full and manually confirm when a spot
  opens. The waitlist displays oldest first. No automatic promotion, check-in,
  or messaging at launch.
- The gated roster API saves one status per existing student per event and
  reopens the saved roster. Existing enrollments carry forward as Confirmed.
  Student lookup returns up to 25 same-school name matches with saved statuses.
  Under the Events flag, School Setup now lists Events alongside Event types.
  Staff can create and reopen an event, then manage the saved roster in Participants.
  The live Events workspace uses Beta as its UX reference and imports shared
  Odeon controls only; it does not use the Beta editor, data, or state.
  Event details are read-only after creation apart from instructor staffing. No publishing, multi-session setup,
  check-in, or messaging controls are exposed.
- **Production no-go, December 9.** An enforced read-only production catalog
  check confirmed the base Events schema from `202612080001` is present and the
  roster and staffing schema is absent. The migration ledger does not reflect
  all installed objects; use catalog checks to confirm the exact pending batch.
  The rollout needs `202612090001`–`202612090005` in order. The staffing migration
  preserves both the direct Admin validator installed in production and the newer
  freeze-aware wrapper. The workflow passed on disposable databases with both
  layouts. The legacy full-tree script reported PASS on the December 5 snapshot
  under its existing public-object checks; the stricter Events-only replay used
  `ON_ERROR_STOP` and tested the workflow through the service role.
- The live workspace had zero saved, enabled Event types at preflight. Staff
  configure types in the existing School Onboarding → Event types editor. Events
  reads that school's saved types marked Available. The desktop and mobile
  browser fixture verifies save, reload, and event creation through the real
  workspace and Events API handlers with simulated storage. Staffing also needs
  a reviewed room binding and a date inside the school's reviewed Calendar window.
  After an approved deploy, verify read-only behavior first. If rollout must
  stop, disable the Events flag and roll back the app. Preserve any saved events,
  rosters, assignments and audit entries; do not drop their schema as an app
  rollback. If database behavior regresses after commit, rehearse a targeted
  forward repair against the installed definitions and saved data before applying
  it. Standalone RSVP, paid camp registration and external form prospects are
  separate and unchanged.
- Live Onboarding returned 422 when saving an Event type. The database log
  recorded `Use owner scheduling onboarding to review resource settings`:
  the installed workspace writer classed `eventTypes` as a scheduling edit.
  Migration `202612090006` routes only that catalogue through the existing
  owner-only settings save. Calendar checks, revision conflicts and the Admin
  trigger remain in place. The retained PostgreSQL rehearsal reproduced the
  rejection before the migration and passed save, reopen, permission and
  conflict checks afterward. Applied to production on December 9, 2026;
  an enforced read-only check confirmed the function body matches the committed
  SQL and the Admin trigger remains enabled. Live save/reopen is still unverified;
  no school settings were written during the repair.

## Headliner Studio AI blocker follow-up — December 11, 2026

### AI-first local slice — December 11, 2026

The owner approved proceeding with template + photo + copy composition, prompted
refinement, visible palette combinations and explicitly requested face replacement.
The existing editor now calls a budgeted, schema-constrained composition action;
its allowlist cannot replace photos, change approvals or publish. Null model fields
preserve current settings. Saved brand colors provide named background/accent
combinations beside the prompt; requested early-childhood/earth/dark palette concepts
have not been invented as school brand definitions. Manual controls remain under
disclosures, Details is Platform details, filenames are quieter, and Art style no
longer rounds/clips the photo region. Save/export/publication paths are unchanged.

Photo-content editing now permits explicit face replacement, including children's
faces, and otherwise preserves appearance. Originals and separate version saving
remain unchanged. The external-processing consent checkbox is retained. Composition
sends copy, design settings and a photo-present flag; photo pixels are not sent.
Template geometry and existing automatic scaling/cropping determine placement.
Subject-aware image analysis and direct drag/keyboard crop adjustment remain future
work; existing secondary position sliders remain accessible.

Implementation commits `d32dd65a` and `00d9ce87` remain local on the existing Events
line. Exact `00d9ce87` verification in
`/private/tmp/pulse-headliner-ai-first-d32dd65a` passes 1,692 security tests,
TypeScript and changed-file lint (zero warnings/errors). The suite needs
`HEADLINER_REVIEW_ROOT=/Users/brunowong/headliner-app` in scratch checkouts for its
existing sibling-website test. Session identity was checked again with this hash.

Isolated staging review runs on loopback port 3293; ports 3291/3292 are unchanged.
Real compose and spacing-refinement requests returned 200 and preserved supplied
palette/copy. These text-only requests used a photo-present flag, without uploading
or inspecting a real photo. Browser traversal opens the actual template/editor at
1440/390px with no horizontal overflow. Full-page mobile capture shows repeated
editor sections; the cause/parity with the prior editor remains unverified.
The selected staging brand supplied no usable palette combinations, so selected
swatch browser acceptance remains open (palette construction is regression-tested).
Save/reopen/export were not repeated for this slice; prior evidence remains dated.
Private evidence: `/tmp/headliner-ai-first-{committed-suite,committed-types,committed-lint,live,browser3,final-session}.log`
and `/Users/brunowong/odeon-private/headliner-ai-first-{1440,390}.png`.
No
push/deployment, production configuration write or migration-history repair is
authorized. Real-photo quality and owner UX acceptance remain outstanding.

Local implementation `72f3c408` restores schema-constrained template analysis and
replaces the retired image model with `gpt-image-2.6-sunburst`. The existing UI,
permissions, separate-photo save workflow and production configuration are unchanged.
No push or deployment was performed.

- Real staging requests on the isolated loopback review at port 3292 returned 200
  for template generation, regeneration and synthetic-photo editing. Generated and
  regenerated template settings survived save/reopen. The edited synthetic photo
  saved separately and reopened; source metadata and existing content records were
  unchanged. This does not establish preservation of real people's appearance or
  owner acceptance of image quality.
- Image request drops unsupported `input_fidelity`; medium quality and existing
  dimensions remain. Token estimates use $5/M text input, $8/M image input and
  $30/M output, retaining the $0.30 reservation. The live attempt recorded 2,037
  tokens and estimated $0.040885. Provider behavior and pricing are dated evidence.
- Strict JSON Schema uses existing layout IDs, direction choices and typography
  bounds. Existing validation remains; refusals and incomplete completions fail
  safely. Regression coverage includes object observations and unsupported layouts.
- Exact implementation commit passes 1,683 security tests and TypeScript in
  `/private/tmp/pulse-headliner-ai-72f3c408`. Changed-file lint has zero errors and
  two existing unused-variable warnings. No UI files changed.
- Read-only staging history inspection found only six older entries, none of the
  Studio migrations. Relevant Studio tables exist. Five Studio numeric identifiers
  collide with Events migrations, with two additional older duplicate identifiers.
  No history repair or blanket migration push was run. Reconcile actual effects,
  dependencies and identifiers in Docker before any approved history write.
- Private evidence: `/tmp/headliner-ai-fixed-live.log`,
  `/tmp/headliner-ai-save-reopen.log`, `/tmp/headliner-ai-committed-suite.log`,
  `/tmp/headliner-ai-committed-types.log`, and
  `/Users/brunowong/odeon-private/headliner-ai-save-results.json`.
- Review artifacts remain unpublished: template
  `d57d2089-6710-427b-87d6-5c711ccd9f71` and synthetic edit attempt
  `fa5d7610-b11a-407f-baf3-0ba049b73459`. Original review on port 3291 remains
  pinned to its previous merge; use port 3292 for this fix.

Production promotion requires separate owner approval. Headliner Studio remains
In Progress; real-photo quality acceptance, migration-history reconciliation and
release approval remain outstanding. ODE-96 was not advanced.

### Reference-led Studio composition — December 11, 2026

The owner accepted templates as reference images with reusable guidance and
complete image-model output. Individually draggable text and shapes are a separate
future capability. This supersedes the fixed-family interpretation above for
photo-based standalone Studio designs; existing contextual website renderers
remain available.

- New design opens the template library. Upload a reference, review its AI-named
  template and editable guidance, assign categories, and approve it. The library
  shows the actual reference. Refining guidance updates the instructions; it does
  not claim to redraw the reference image.
- Generate sends the full eligible source photo, selected template's actual image
  and saved guidance, brand design/voice, and matching general brand references to
  the existing budgeted image provider. Tenant, template approval, reference
  revision and placement approval are checked server-side. Private template
  references can remain retired from the general brand feed.
- Regenerate receives previous artwork; changing the source photo or template
  starts a fresh composition. Source photo records are preserved. Generated
  artwork is privately stored through the existing asset upload path and bound to
  its source crop. Storage now checks the selected placement, retaining website
  checks by default and existing public-delivery approval checks.
- Preview and PNG export use the generated image. The official logo is drawn
  separately using the existing brand asset. Changed copy/settings require a
  regeneration before final Save or export; Save as draft preserves work in
  progress. Saved input snapshots survive normal whitespace/hex normalization.
- Verification: 1,707 tests passed in the complete suite; additional focused tests
  cover reference metadata without fixed layouts, private template references,
  cross-tenant rejection, provider failure, previous-artwork revisions, source
  replacement, placement checks and save/reopen normalization. TypeScript and
  changed-file lint passed. Actual shared components were exercised at 1440px and
  390px with isolated fictional APIs through upload, approve, generate, revise,
  changed-copy protection, save/reopen and export. Image responses in this browser
  rehearsal were fixtures, not evidence of generated image quality.
- Live provider acceptance remains open: this Cloud checkout has no `.env.local`
  and no OpenAI/Supabase/Cloudinary credentials in its environment. The approved
  Little Rockers chat artifact has not been imported automatically into the
  school's template library. Import it as a reference and run a real photo/copy
  composition in a configured environment to judge the result. Current standalone
  generation requires a source photo. Exact image-model aspect ratios are fitted
  within the selected output without cropping; unmatched ratios may leave margins.
- No production deployment, database write or migration-history repair was run.
  The earlier migration-history and owner visual-acceptance gaps remain open.

## Logo area checks, rejection and recovery

- Generation reserves a rectangle for the official logo and tells the model to
  keep it empty. The prompt is guidance; the check on the finished artwork is a
  **heuristic**, not proof. It measures two things inside that rectangle (share of
  pixels that change sharply against a neighbour, and the height of variation) to
  decide whether the panel reads as empty, and counts small isolated blobs along
  the top band to spot a stray drawn mark. A flat panel of any color passes, and
  the logo variant follows its contrast; letters, a photo or a texture in the
  rectangle fail. A quiet texture elsewhere in the image can still pass, so a
  pass means "no defect of the kind we have seen", not "verified clean".
- A failed check never regenerates anything. The attempt's master and raw output
  are stored first, the draft is left exactly as it was, and the response says the
  image was billed to the AI allowance. Nothing is retried automatically, and a
  logo-placement defect never spends a second image on its own.
- Placement on the saved master is offered only when the saved rectangle is clear.
  The same heuristic decides again at that moment: a busy rectangle is refused
  with the design unchanged rather than covered, and the master stays available to
  inspect. A design rejected for a stray top-edge mark can take the logo this way,
  and the screen says the mark is still there: it is not presented as a clean,
  finished export.
- Costs are recorded per attempt: `reserved_micros` is the allowance held while
  the call runs (about $0.30 for an image), `estimated_micros` is the cost priced
  from provider usage by the rate card (about $0.085 for one 1088x1360 image),
  and `settled_at` marks settlement. Settlement books the estimate; there is no
  separate confirmed-charge record, so the estimate is the best available figure
  and should be described as such.
- Recovered artworks survive save, reopen and download: the delivered picture,
  its private master and the attempt reference are kept on the draft, while a
  published **website** snapshot keeps only the delivered picture. A standalone
  Studio design is never publishable and answers "Download your design from Studio."
- Verification: the focused suite covers rejection without a draft write, the
  request's charge fields, placement refused on a busy rectangle with zero model
  calls, placement allowed after a stray mark, and save/reopen/publish of a
  recovered artwork.

## Headliner Studio review and refinement — December 12, 2026

When a design has been generated, I see the whole artwork, and I can either use it or describe a change.
The reviewer keeps the design on the left and a narrow rail on the right: **Approve design**, **Refine**, the
platform and dimensions as quiet read-only text, and **Save as draft** alone in the header. Choosing Refine
shows Style (Straight / Balanced / Playful), Spacing (Tighter / Balanced / Airier), color combinations from
the school's saved brand, Photo framing (Show more photo / More room for text) and an optional
"Anything else?" note. Content, Template, Photo and Logo stay available in collapsed sections beneath
them. One line lists the selections next to one Regenerate button. No art-style or spacing sliders and no
Size section: a different size remains a step in the existing export flow.

After a regeneration the rail offers the same two decisions plus a quiet **Restore previous**. Restoring
brings back the earlier artwork, its logo-free master, its raw output and attempt, and the copy and settings
that produced them, from the saved input snapshot; it makes no model call and leaves the draft complete
enough to export. A failed attempt keeps the design on screen, and copy that has not been generated cannot
be approved (Approve is unavailable with the line "Regenerate to include your changes.") or exported.

- Presets are instructions, not canvas edits. Selecting one changes nothing and generates nothing: the
  request carries the preset values in its styling, plus the reader's words and the draft's own copy,
  template and photo. Only a successful generation writes the chosen art style, spacing, colors and photo
  share to the draft, so saved copy and settings always describe the picture beside them.
- The misleading Reject action is gone. It only reopened the controls; reopening them is now what Refine
  and Close do.
- Local implementation `306d8ed7` on `feature/operational-events`. The suite passes 1,767 security tests,
  including six new checks in `scripts/security/studio-refinement.test.cjs` for preset requests, the summary,
  and a restore that rebuilds the prior state and then needs no regeneration. TypeScript and changed-file
  lint are clean in a clean worktree of the commit.
- Browser review on the isolated staging review at `127.0.0.1:3294` (staging `xpnygavujqmzkdmcktdm`), using
  saved artwork and intercepted responses for every case except one live regeneration. At 1440x900 the
  artwork is shown whole (539x673 within a 900px viewport), at 1366x768 it is 433x541 inside a 959x580
  preview, and 390px stacks the rail above the artwork; none of the three scrolls sideways. The first
  result was approved and downloaded as stored (SHA-256 match, 1080x1350). Selecting every preset produced
  zero generation requests and the request then carried style 100, line spacing 116, photo share 62 and the
  typed note. A fixture revision became reviewable, Restore previous returned the earlier artwork with zero
  model calls, and a fixture 409 left the design unchanged with its saved-artwork link. One live staging
  regeneration returned 200 in 38 seconds; its revision was approved, the export screen showed that
  artwork, and the download matched it byte for byte (454,755 bytes).
- Staging image usage for this slice: one `edit` attempt, reserved 300,000 micros ($0.30) held during the
  call and settled, with the rate-card estimate 103,391 micros ($0.103391) — reservation and estimate are
  separate figures and neither is a confirmed charge. No production request, deployment, migration or
  configuration write was made.
- Private evidence: `/Users/brunowong/odeon-private/studio-refine-initial-{1440,1366,390}.png`,
  `studio-refine-open-{1440,1366,390}.png`, `studio-refine-revised-{1440,1366,390}.png`,
  `studio-refine-live-revised-{1440,390}.png`, `studio-refine-failure-1440.png`,
  `studio-refine-ungenerated-1440.png`, the two export screenshots, and the run logs in
  `/private/tmp/studio-review-{a1,a2,b,c}.log`. The 1366 revised capture uses a fixture picture for
  layout only; the live revision is the 1440/390 pair.
- Still open: owner visual acceptance of the revised rail, real-photo quality of a regenerated design, and
  the existing migration-history reconciliation. The mobile stack places the decision rail above the
  artwork, unchanged from the previous revision of this editor.


## Video Studio UI shell — December 12, 2026 (Pacific)

When preparing a school video, the owner wants the same first-result → Approve /
Refine experience as image Studio, using Drive footage and reusable brand assets.
This slice builds the shell; footage analysis, Drive authorization/content listing,
CapCut editing and Remotion rendering remain unwired.

- Entry: Designs header → Video Studio, route
  `/dashboard/website-content/studio/video`. The existing website administrator
  middleware gate and owner/admin account check apply. Dashboard navigation is
  hidden through the same focus context as image Studio.
- Actual reuse: the image workspace/fit-to-preview styles, focus context and shared
  UI controls. Video-specific state and player are a new composition using those
  primitives; the photo/image generation path is unchanged.
- Setup includes platform/placement, duration, video type, Drive folder/file links
  and direct hosted footage links, content, logo inclusion and inspiration links
  with notes. No multi-GB file upload. A direct hosted clip can be previewed as
  source footage; a Drive link does not claim to enumerate or import files.
- A service adapter owns first-cut/revision/render and export operations. The
  default route has no adapter: Create first cut is disabled with a plain
  disconnected state. No fabricated cut, CapCut connection or generation call.
- A supplied result activates Approve video / Refine, pacing/focus/captions/audio
  presets, free text, pending-copy protection and Restore previous. Selected
  instructions do not mutate rendered settings or call a service until explicit
  creation. Failed renders keep the last successful cut; Cancel restores its brief.
- Drafts save links, content, pending refinements and review/restore metadata to
  browser localStorage scoped by tenant. This is one local draft per tenant in
  that browser, not a server-backed project library. A private/signed direct video
  link can expire. Local filesystem paths are not remote footage sources.
- Automated tests cover accepted/unsafe links, safe draft hydration, by-value
  comparison, pending refinements and instruction construction. Isolated browser
  verification uses the actual component with a fictional local-service adapter
  and a synthetic test clip; it is not evidence of AI editing or a real connector.
- Browser images and logs: `/tmp/video-studio-{setup,review,refine}-*.png`,
  `/tmp/video-shell-browser*.log`. Unit/full/type/lint evidence:
  `/tmp/video-shell-{unit2,full-suite,types5,lint5}.log`.
- No provider calls, connected Drive access, production data writes or deployments.

Verification for code commit `def5df39`: clean detached checkout passes 1,773 tests,
TypeScript and changed-file lint. Browser checks pass at 1440×900, 1366×768 and
390px, including a visibly sized player, no horizontal overflow, zero service calls
on preset selection, failure preservation, pending-copy approval protection,
restore without a call, and the supplied download callback. Source links and
pending directions survive draft hydration. Fixture readiness is explicitly awaited
before interaction; no claim of real footage analysis, rendered edits or MP4 export.
Final evidence: `/tmp/video-shell-committed-{suite,types,lint}.log` and
`/tmp/video-shell-browser-final.log`. Review captures are copied to
`/workspace/shared/video-studio-shell/` (setup-desktop, refine-desktop, refine-mobile).
