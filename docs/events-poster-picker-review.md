# Events poster and People Picker — local review, December 10, 2026

## Approved corrections

- Shared saved-event/editor poster: prominent event name without `Title:`, event type right-aligned, image before description, `Instructor`, and facts at description size.
- Capacity and age range use saved session values. Different limits retain session names; capacities are never added together. Event roster capacity behavior remains unchanged.
- Shared picker: equal existing/new heading inset, explicit `Add student` heading for Events/Bands student-entry contexts, unchanged `Contact details` default for contact/family callers.
- Additional space below the registration choice; fixed dialog and existing save/draft behavior retained.

## Evidence

- Full security suite: 1,625 passed; `/tmp/events-poster-suite.log` and `.exit`.
- TypeScript and scoped ESLint: exit 0; `/tmp/events-poster-types.log`, `/tmp/events-poster-lint.log` and corresponding `.exit` files.
- Events browser fixture: passed at 1440/390, including owner fixture, equal picker inset, headings, image ordering, fact sizing, per-session capacity/ages, save/reopen, failed-save retention and canonical student retry. `/tmp/events-poster-browser-verified.log` and `.exit`.
- Inspected desktop/mobile saved posters, mobile editor review and picker screenshots in `/tmp/events-poster-screens/`.
- Review host: `/tmp/pulse-book-staff.M18KMc`, port 3289. API/storage behavior is synthetic; no production writes.
- The standalone People Picker browser fixture could not run here: this isolated host has no `/people-picker-review` route. Events browser coverage exercises the shared picker; unit coverage includes Band adapter headings and draft restoration.
- Screenshot limitations: the isolated shell's logo asset is missing, and the editor fixture uses a synthetic red image. Saved-poster owner screenshots use the existing piano image. Neither asset was changed.

## Still open

Owner acceptance remains pending. ASAP typography, policy/session section placement, Beta sharing and full-page enrollment remain exploratory. `Enroll student` still confirms the roster directly; it does not collect registration answers, policy agreement or payment. Beta sharing remains browser-local/example behavior. No new navigation, publishing endpoints or enrollment screens were added.

The original final-step loop remains unreproduced. Passing save/reopen checks do not establish its cause or resolution. No push, deployment, migration or production write is authorized by this pass.