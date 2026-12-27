# Service catalogue model

School Onboarding defines the catalogue. Enrollment resolves the selected axes;
Billing consumes the selection and plan without changing existing agreements.
`lib/service-types.ts` decomposes historical labels for compatibility.

## The problem

The imported catalogue encodes several independent axes as one enumerated
"service type". Every combination becomes its own record:

- level × instrument × duration each mint a new service type;
- instructors are manually assigned per service type;
- two payment-plan variants are duplicated per type;
- a makeup needed "Makeup of [the whole previous type]" — another full type.

Consequences: the catalogue grows multiplicatively, the same teaching
arrangement appears many times, and any filter has to be expressed in opaque
service names rather than in the terms staff actually use.

## Target model — dimensions, not names

A service is the **combination** of axes, resolved at enrollment. It is not a
catalogue row per combination.

| Axis | Values | Notes |
| --- | --- | --- |
| **Format** | Private · Semiprivate · Group | Owns which programs are valid. |
| **Program** | Instrument or branded program | One program can support multiple formats. |
| **Duration** | School-defined lesson lengths | Independent axis, never part of the name, filterable on its own. |
| **Level** | Level 1–3 | Three levels; a fourth imported label is the same rung. |
| **Payment plan** | e.g. weekly / fortnightly | A pricing axis orthogonal to the service. |
| **Instructor** | Assignment, not a field | Who teaches this service/student. A departure is an assignment change, never a catalogue migration. |
| **Makeup** | Session attribute | A makeup *of* a missed session (reason + link to it). Never a service type. |

Every lesson requires enabled progression levels, including Band and Little Rockers.
Formats and lengths remain separate choices. Without `offeredPairs`, every selected
format offers every selected length. An explicit JSON list of `{format, minutes}`
pairs must cover both axes. An unavailable pair differs from a missing required
price. With multiple formats and lengths, Pricing → Offered starts with all pairs
checked for unrestricted services. Unchecking excludes that pair from Enrollment
and removes its service-specific rate on save, without changing school plan rates.
A service with its own restricted prices supplies explicit rates per pair.
`defaultFormat`, when supplied, must be offered. Never use plan order as a default.

Headliner example (not a global default): Tiny Keys offers Group 45 minutes ($35)
and Private 30 minutes ($40), both Levels 1–3. Group is the initial selection.

Remaining questions:

- Which programs are valid for each Service, and who owns that list?
- Which payment plans are eligible per Service/Duration, and how does that
  interact with funding?
- How do existing enrolled students map onto the new axes, and what is the
  compatibility window for the old service types?

## Camps

Owner direction (December 3, 2026): a camper signs up for the camp itself — the
camp is the thing being sold, not a stand-in for some other programme. A camp is
also day-limited, so it sits closer to an event than to a group programme.

Evidence for the event model:

- School onboarding files Camp under **Event types** (Performance, Camp,
  Workshop, Birthday party), described as a themed programme with a start and end
  date. **Group types** (Band, Ensemble, Practice team) are defined by a recurring
  schedule, and **Services & programs** own the lesson format and plans.
- Group enrolment schedules a recurring series: weekday, time, start date, and
  `lessonOccursOn` repeats it weekly or every other week. The event model instead
  carries a date range, activities/sessions per day, whole-event/day/session
  signup, capacity, waitlist, approval, price and deposit.
- The sample catalogue's camp is exactly that shape: a week of activities ending
  in a showcase, with registrations.

So a camp place is a **camp registration and fee**, not a block of weekly lessons.
Adding a camp to the group programme list would book recurring lessons against a
day-limited camp, so the lead-to-enrolment draft must not do that.

Until real event registration exists, camp interest is captured as a lead. No camp
event, camp type or placeholder record is created for it, and Beta's **Create
opportunities** form does not offer a camp.

- Public capture: the camp page posts to `POST /api/intake` with
  `intake_type: "lesson_inquiry"`, `program_label: "Christmas Carols Camp"` and
  `service_label: "Group"`. The lead reads as a Group-service camp inquiry.
- Staff capture: Leads → Lesson requests → new lead, then Service **Group** and
  Program **Christmas Carols Camp**. Program lists only after Service, because the
  service owns its programmes.
- Lead intake records camp interest in the Program picker under **Headliner
  camps**, beside **Headliner group lessons** (Tiny Keys, Little Rockers, Band).
- Deposits are taken by existing invoicing this cycle. There is no online deposit.
- Not built: places/capacity, waitlist, per-child activities and online deposit.
  The real slice, when it is built: migration → atomic
  `capture_event_registration` RPC → `POST /api/events/public/register` →
  `/events/[slug]` page → staff roster.
- After the camp ends, the camper is recorded as an **Event attendee**, not a
  Service client (owner decision, December 3, 2026). The contacts projection
  already derives that client type from non-cancelled event registrations.
  Enrolled / Disenrolled / À la carte / Service client keep their existing
  meanings — lesson subscriptions, one-off lessons, and room/rehearsal/studio
  bookings. A former camper who also takes lessons carries both, which is correct.

## External service categories

Enquiry forms (the school website, Yelp) publish their own categories. Normalize a
received category to the service type we sell — `EXTERNAL_SERVICE_CATEGORIES` in
`lib/lead-value.ts`, checked before the keyword fallback. Add an entry only for a
category we have actually received. Never broaden our types with foreign
near-synonyms, and never invent a type for wording we do not sell.

- "Recording and rehearsal studios" normalizes to **Recording studio** (owner
  decision, December 3, 2026): the enquiry asked to film self-tapes in a studio, so
  the `rehearsal` keyword must not win and value it as the practice room.
- Lead service types are presented as our own categories; unrecognised wording is
  shown exactly as captured. Editing and saving a lead stores the normalized type.
- Beta re-exports the canonical module. Do not keep a second copy of these helpers.

## Consequences

- **Filters** become Service → Program → Duration/Level, with Program options
  driven by the selected Service. "Makeup" becomes a session filter, not a
  service name.
- **Enrollment** composes a service instead of picking from an ever-growing list.
- **Pricing** attaches to the plan axis rather than being duplicated per type.
- **Migration** keeps the existing service types as a compatibility mapping while
  the axes are populated; nothing is deleted until every enrollment resolves.

This is a data-model, enrollment and pricing change. It must not ride along with
table or toolbar work.
