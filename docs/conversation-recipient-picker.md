# Communications text recipients

The new-text and edit-recipient dialogs share the same Family/Student picker.

- Family view groups people by linked account. Searching a member keeps the
  family visible. Selecting a family selects its holders; selecting an adult
  member directly opens that person's own number and SMS history.
- A direct adult text requires the same eligible saved number at send time.
  Never substitute the holder. Keep holder-destination messages with that
  destination even if their historical contact reference is the adult student.
- Selecting a band, Select all, and bulk sends retain configured routing even
  for a single result. Minor safeguards and email routing are unchanged.
- Switching views preserves selection. Delivery deduplicates destinations.
- No contacts are merged or deleted. Server authorization, opt-outs and recipient
  resolution remain authoritative. Missing/invalid destinations are not selectable.
- The shared wide modal provides space for family rows and remains viewport-bound.
- Search and view controls share a toolbar row (search left, view right), stacking
  on narrow screens. Phone display uses `(202) 555-0102`; raw routing values stay unchanged.
- The table uses the shared grouped-row geometry, TablePersonName parent/detail
  typography, alternating family backgrounds, shared hover overlay and selected
  surface color. Nested students align with the name column without custom indentation.

The fictional example at `/dashboard/design/contacts-table` reuses the production
picker without sending. Browser regression coverage exercises both views, search,
selection, view changes and editing at desktop/tablet/mobile widths.