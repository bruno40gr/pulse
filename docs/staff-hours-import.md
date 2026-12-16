# Opus1 → Pulse: staff hours import

Source: Opus1 Staff Editor, pasted 8 Dec 2026. The paste was to teach the shape of the data; **past
weeks are ignored**. Only this week onward matters. Nothing here has been written to Pulse yet.

## The two decisions this settled

1. **Breaks are calculated**, from the hours booked that day: lessons plus booked admin time. The
   school's hand-written "30-Min Break" / "10-Min Break" entries were that same calculation done
   manually, teacher by teacher — not a record to copy. So Pulse computes the break and draws it.
2. **Admin time is work.** Opus tracked it by tagging "unavailable" blocks `Admin`; in Pulse that is
   paid admin time — a duty block — and it counts toward the break requirement, whatever its priority
   (`hold` blocks the slot, `yield` stays bookable, both count as booked hours).
3. **The school's rulebook decides the count, and the teacher decides whether to take it.** Settled from
   the owner's break sheet (8 Dec 2026):

   | Hours worked that day | Owed |
   | --- | --- |
   | 4 or more | one 10-minute break |
   | 5 or more | one lunch break + one 10-minute break |
   | more than 6 | one lunch break + two 10-minute breaks |

   A lunch that has been waived is still owed once the day runs past six hours. Waived 10-minute breaks
   are not scheduled at all. The preference is stored on the teacher record (`waivesRestBreaks`,
   `waivesMealBreaks`) and set per teacher in the app on the staff profile — Staff → the person →
   Hours & Pay → Breaks. `scripts/apply-break-preferences.mjs` writes the same two values in bulk.

## Where this sits against California's own rules

The sheet is the school's rulebook; the order is the floor. Settled 8 Dec 2026: **the app applies the
order's minimums to everyone, and keeps the sheet's flexibility for each teacher's own answer.** Where
the two disagreed, the minimum wins, because a break is not something the school may withhold.

| | The sheet | What the app applies |
| --- | --- | --- |
| First 10-minute rest | at 4 hours | from 3.5 hours |
| Second 10-minute rest | past 6 hours | past 6 hours |
| Third 10-minute rest | none, however long the day | past 10 hours, and a fourth past 14 |
| Lunch | 5 or more hours | 5 or more hours — the sheet is one hour more generous than the order |
| Waived lunch | still owed past 6 hours | still owed past 6 hours |
| Second lunch | past 10 hours | past 10 hours, and not waivable past 12 |

Why the first row moved: the rule reads "ten minutes net for each four hours or major fraction
thereof", and the Division of Labor Standards Enforcement treats anything over two hours as a major
fraction of four, while stating that no rest is required below three and one-half hours. The same
arithmetic that puts the second rest past six hours puts a third past ten — hence the third row, which
the sheet capped at two.

Rests are never pulled earlier than the moment they are owed, and never run past the end of the day: a
rest due at the hour someone leaves is the last ten minutes of their shift, not ten minutes after it.

**Preferences remain per teacher and editable** — nobody is an exception in code, and nothing is
hard-coded for one person:

- A **lunch** may be waived where the law allows it: a work period of six hours or less (§512). Past
  six hours it is owed anyway, and the second lunch is not waivable past twelve.
- A **10-minute break** cannot be waived in California, only declined. The app records the decline and
  schedules nothing for that teacher, which is the sheet's flexibility; the obligation stays with the
  school, which must authorize and permit the break and must not impede it (Brinker v. Superior Court).
  A rest that is worked through is an hour of premium pay for that workday (§226.7) — accepted risk,
  recorded here rather than hidden.

Two further points that are policy, not arithmetic: a missed or late meal/rest is one hour of premium
pay per workday (Labor Code §226.7), and rest breaks cannot be waived in California — only the meal
can. A teacher declining their 10-minute break is recorded, but the school still owes them the time.

## Final classification (settled 8 Dec)

The CSV exports `Block type` (`Weekly listing` / `Dated exception`) and `Availability`, so nothing is
inferred. The only judgement left is what a *note* means, and the owner has supplied it:

| Note | Bucket | Paid? |
| --- | --- | --- |
| (Available) | availability | — (the canvas) |
| `Admin`, `Admin - …`, `Meet w/ …`, `Audition …` | admin | **paid** |
| `Recording` (Studio Recording service) | service | **paid** |
| `In a Band`, `Block for Band`, `Save for Band` | band | **paid** |
| `30-Min Break`, `10-Min Break` | break | excluded — breaks are calculated, these are a cross-check |
| `Save for …`, `Reserved for student`, `Makeups only`, `No Students…` | blocked | **unpaid** — a calendar block with a reason, paid only when honoured |
| `Taking a Drum Lesson` | personal | **unpaid** — the staff member is a student then |
| `R/O`, `Sick`, `Unavailable`, `All day`, `Last Day` | off | **unpaid** |

Run `node scripts/import-opus-hours.mjs <csv>` to see the split; it writes `/tmp/opus-hours.json` and
never touches Pulse. Bridget Pique is ignored by request.

## Follow-up requirement (not built)

Drew's `Save for …` rows are time blocked from the main calendar. The owner asked that **blocking a
staff member's time from the main calendar carries a reason**, and that blocked time is unpaid until
the slot is honoured. That is a main-calendar change and has not been made.

## Weekly availability (the canvas)

| Person | Weekly available hours |
| --- | --- |
| Mae Strider | Wed 16:00–21:00 |
| Collin Franks | Tue 15:00–18:00 |
| Noah Campos | Mon–Fri 14:00–20:00 |
| Scott Gaona | Mon 13:00–20:00 · Wed 14:00–21:00 |
| Jessica Suase | Sat 09:00–15:00 |
| Jacob Rogelstad | Sat 09:00–12:30 |
| Josh Brent | Mon 13:30–20:30 · Tue–Thu 14:00–21:00 · Fri 14:00–20:00 |
| Alexander Bird | Mon, Thu, Fri 14:00–21:00 |
| Marshall James-Solano | Mon, Tue 16:00–20:00 · Wed 16:00–19:00 · Fri 15:30–18:00 |
| Drew Johnson | Mon, Wed 16:00–21:00 · Tue 17:00–21:00 · Thu 15:00–19:30 · Fri 14:00–19:00 · Sat 09:00–15:00 |
| Isaias Pallib | Mon, Tue 15:00–19:00 · Sat 09:00–15:00 |
| Alyssa Abbott | Mon 14:00–17:30 · Wed 14:00–20:00 · Thu 16:30–21:00 |
| Cohen Roden | **admin only** — no available hours in Opus; his admin shifts are below |

## Cohen Roden — admin only

His paid time sits under *Unavailable Hours / Days*, noted `Admin`. Read as a weekly admin shift:

| Day | Admin blocks |
| --- | --- |
| Mon | 12:00–15:00, 15:30–20:00 (a variant has 11:30–15:00) |
| Tue | 12:00–15:00, 15:30–19:00 (variants: 11:30–16:00, 16:30–18:00) |
| Wed | 12:00–15:00, 15:30–19:00 |
| Thu | 12:00–16:00, 16:30–20:00 (variant: 11:30–16:00) |
| Fri | 11:30–15:00 |

Plus ~45 dated entries Oct–Nov 2026 and one sick day (2 Nov, 6 h).

## Conflicts found (not resolved)

- **Cohen, Tue**: 11:30–15:00, 11:30–16:00, 15:30–19:00, 15:30–18:30, 16:30–18:00 all appear as weekly.
- **Cohen, Wed**: 12:00–15:00 + 15:30–19:00 versus 15:30–18:30.
- **Scott, Fri**: 12:00–14:00 and 12:00–15:00 both weekly; plus "Mon–Fri 12:00–13:30 unavailable till 1:30".
- **Alexander, Thu**: 15:00–19:00 and 16:30–19:00 both weekly, each noting "Admin + 10-Min Break @ 5:00 PM".

## Recorded breaks (their practice, kept)

30-minute breaks appear for Scott, Jessica, Josh (5 dates), Drew (3), Andrew; 10-minute breaks for
Drew, Isaias, Alyssa. These are the breaks the school actually gave. Pulse should show these as
taken, and only compute a break where none is recorded.

## Not in this paste

Bruno Wong (Sunkast band only, ~1 h, sometimes 2 h Wed 17:00–19:00), Lorena Rudha (owner, no hours),
David James and Mel Solano-Rojas (inactive, occasional subs), Vanessa Perez, Julia Janecek,
Briana Lopez, Bridget Pique.

## Blocked on

1. **Writing availability** needs the owner-gated save (`operational_onboarding_gateway`); direct
   writes are refused with `permission denied for function validate_operational_admin`.
2. **Writing admin duties** needs `202612080001_operational_events.sql` applied to MAIN: today
   `write_operational_admin` returns `42501 permission denied`.
