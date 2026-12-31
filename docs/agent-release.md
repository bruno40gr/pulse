# Staff Agent release candidate

Integrations › ODE-27 and Reporting › ODE-113

The dedicated Agent page opens under Operations → Daily work. Owners and admins with reporting access can ask about income, payments, tuition, makeups and staff hours. Each question checks membership and report permissions. Compensation has additional access rules. Show work opens the source details. Following the report link is optional. New chat clears the conversation.

The staff page uses Odeon’s rule-based report interpreter and calculators. Questions travel in the POST body. The existing reporting drawer uses GET and keeps its report context. Neither path uses a hosted model. The parent experience stays on its existing release. Fictional scheduling, browser storage, offline model experiments and action simulations remain outside the dashboard route.

## Before release

- Build the review branch with NEXT_PUBLIC_ODEON_AGENT=1 in an isolated test environment. The default build hides the page and rejects Agent POST requests. The flag does not control changes to existing reporting views or GET.
- Verify an authorized test admin and a restricted test account against a configured test school. Compare the net collection answer and the follow-up “And this month?” to Income. Check a denied payroll request, revocation, school switching, retries and New chat.
- Verify source report parity before making enrollment attribution available. The optional read_reporting_enrollment_links function needs separate database review. Missing history must remain visible.
- Confirm parent Ask stays family-scoped. No booking, cancellation, payment, refund, message, credential change or migration is part of this release.
- Obtain release approval before merging. To withdraw the page, unset the flag and rebuild. To withdraw the reporting changes as well, revert the integration merge against its first parent and rebuild.
