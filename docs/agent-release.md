# Staff Agent release candidate

Integrations › ODE-27 and Reporting › ODE-113

The dedicated Agent page opens under Operations → Daily work. Owners and admins with reporting access can ask about income, payments, tuition, makeups and staff hours. Each question checks membership and report permissions. Compensation has additional access rules. Show work opens the source details. Following the report link is optional. New chat clears the conversation.

The staff page uses Odeon’s rule-based report interpreter and calculators. Questions travel in the POST body. The existing reporting drawer uses GET and keeps its report context. Direct matches use local calculations. With ODEON_AGENT_OPENAI=1 and OPENAI_API_KEY configured on the server, unresolved staff questions can use GPT-4.1 mini to select a report. Reporting drawer and family requests remain local. The parent experience stays on its existing release. Fictional scheduling, browser storage, offline model experiments and action simulations remain outside the dashboard route.

## Before release

- Build the review branch with NEXT_PUBLIC_ODEON_AGENT=1 in an isolated test environment. The default build hides the page and rejects Agent POST requests. The flag does not control changes to existing reporting views or GET.
- Verify an authorized test admin and a restricted test account against a configured test school. Compare the net collection answer and the follow-up “And this month?” to Income. Check a denied payroll request, revocation, school switching, retries and New chat.
- Verify source report parity before making enrollment attribution available. The optional read_reporting_enrollment_links function needs separate database review. Missing history must remain visible.
- Confirm parent Ask stays family-scoped. No booking, cancellation, payment, refund, message, credential change or migration is part of this release.
- Obtain release approval before merging. To withdraw the page, unset the flag and rebuild. To withdraw the reporting changes as well, revert the integration merge against its first parent and rebuild.

## Model verification

The staff route sends only a normalized question made of allowed reporting words, a previous report category and an allowed period. It sends no report rows, account identifiers, search values or chat history. Avoid entering personal information. Vocabulary checks cannot distinguish every name from a common word. A ten-call limit per membership per minute applies within each server instance. Set provider budget limits before a wider rollout.

Test “How much did we bring in last month?” and “And this month?” with fictional records. Verify both answers against Income. Try a restricted staff-hours request and a refund request. A missing key, rejected plan or unavailable provider should lead to clarification without a fabricated total. Disable ODEON_AGENT_OPENAI to return to local matching only. Production activation and a real provider check remain separate.

## Staff calendar lookup

ODEON_AGENT_CALENDAR=1 enables one-off teacher and room checks within the staff page. It requires native enrollment, operational calendar corrections, operational events and complete duty and workspace reads. Admins also need staff read and scheduling management permissions. The public demo session remains excluded.

Try “Find Alex’s piano availability on Friday” followed by “Looking at 4pm ideally” and “60 minutes”. The first search uses the shortest offered private lesson length unless specified. Every follow-up reloads the school schedule. Dates and times use school time. Weekdays mean the next matching day including today. Use an ISO date for a specific week. No student is selected. These are advisory teacher and room openings only. Student conflicts, credit eligibility, tuition and recurring moves require separate checks. Calendar requests run locally on the server without a model call.

## Response layout

Use structured values from Odeon for dates, times, rooms and financial amounts. Keep plain text for simple answers, missing data and explanations. The conversation uses the shared compact table for start and end times with the room listed once when all options share it. Older availability results collapse and remain accessible. Financial summaries lead with the relevant figure and retain the period, supporting values, source link and incomplete-data notices. The separate rescheduling pilot uses Current and Proposed detail fields with common details shown once. It does not enable changes to staff records.

## Student lesson checks

Ask “Move Sarah’s next piano lesson to Friday at 4pm.” The staff lookup uses the next scheduled private lesson, checks the teacher, room and student together, and preserves its length. It requires a unique student and enrollment, staff calendar correction permission and enabled private makeups so booked replacements can be excluded. A change to the source schedule invalidates time follow-ups.

Ask “Does she have a makeup credit?” followed by “Friday at 4pm.” The extra lesson leaves the regular booking in place. Only the enrollment-scoped list and time checks run. No confirmation, reservation, money movement or messaging is available. The time search covers the next two hours for one unused credit. Multiple available credits require review in Makeups. A move remains advisory until staff complete Calendar review, including policy and billing.

## Private school pilot

Build with NEXT_PUBLIC_ODEON_AGENT=pilot and set ODEON_AGENT_PILOT_TENANT on the server to the approved school ID. Keep ODEON_AGENT_CALENDAR=1 for schedule checks. The pilot checks owner membership and tenant on every Agent POST, skips hosted interpretation and uses native billing only. An empty income or payments source yields an unavailable answer. The separate Reporting drawer retains its existing access and source settings.

Before opening access, verify the school owner, a denied admin, a different school and revocation. Compare the next lesson and teacher with Calendar, then check an occupied time. Compare makeup answers with the enrollment ledger. Verify billing coverage before accepting totals. Remove the public flag and rebuild to close the pilot.

## Owner front desk questions

ODEON_AGENT_DESK=1 enables a constrained GPT-4.1 mini tool selector only in the single-school owner pilot with Calendar enabled. Removing it and rebuilding restores the prior pilot. The previous report selector remains disabled for this audience. Calendar responses come from Odeon. A server-approved vocabulary, one previous tool name and a strict single-enum response keep rows, unrecognized names, membership IDs and chat history out of prompts. A name that is also an ordinary approved word cannot always be distinguished. The owner can ask up to 30 model questions per minute per instance before local routing takes over.

The optional ODEON_DESK_CHECK_SHA must equal the exact production Git SHA to run the fixed 25-question model check at build time. It records tool labels only. Leave it unset after testing. There is no database connection in the build check.

Counts cover scheduled lessons. Week means Monday to Sunday in school time. The Performance Room comparison covers booked lesson minutes. Duty reductions are upper bounds based on overlapping assignments for the same duty and location. The Agent cannot certify band readiness or change staffing. A complete weekly rehearsal roster, confirmed trials and a family-wide waitlist need dedicated sources. Time off checks identify conflicts with scheduled lessons.
