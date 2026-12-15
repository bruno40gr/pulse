# Empty states

Status: convention proposed 14 December 2026. Live catalogue: `/dashboard/design` →
**Empty states**. Every example there is the real component rendered with fictional data.

## What an empty state is for

An empty state answers three questions, in this order: what is missing, why it matters, and
what to do next. It answers them once. It never claims the request succeeded when it did not,
and it never explains how the system works.

## Rules

1. **Only after the data settles.** While the first request is pending the surface shows its
   skeleton. A table's loading rows are not an empty state either. Any empty state that can
   appear before the request finishes is a defect.
2. **A failure is not an empty state.** A failed request shows the error and its retry. “No
   funding programs yet” next to a failed load is a lie the reader cannot see through.
3. **Name the missing thing, not the absence of everything.** “No events yet”, not “No data” or
   “Nothing to display”. One muted line icon names the record: 28px on a page empty or an
   `EmptyState` node in a table, 24px inside a compact panel. A filtered result uses the search
   icon. A title-only table empty (E3), an inline line and an add slot carry none.
4. **Separate an empty collection from a filtered one.** Unfiltered list: “No <things> yet”.
   Filters or search with no matches: “No matching <things>” or “No <things> match your search”,
   with the way back (Clear filters).
5. **One sentence of help, only when it adds the next step.** Say what will appear here or the
   single next action. If the action button already says it, the sentence can go.
6. **The action is the next real step**, in the shared `Button`, and only if this person can take
   it. No dead buttons, no “Learn more”, no links to documentation.
7. **The same job gets the same pattern**, whichever screen it is on: page empty, panel empty,
   table empty, one-line note, add slot. Do not invent a local treatment for one screen.
8. **No system explanation.** Not what a template is, not how matching works, not which service
   sent the data. The reader wants their records, not architecture.
9. **No blame and no jokes.** “Choose a template to start” is help; “You haven’t added anything”
   is a scolding.
10. **A prompt is not an empty state.** “Select a lesson”, “Search for a contact” and “Choose a
    date range” guide a choice; they do not claim the collection is empty, so they never start
    with “No”.

## Patterns

| | Pattern | Use when | Anatomy |
|---|---|---|---|
| **E1** | Page empty | The page's whole content is the collection | One icon, title, one description sentence, one action |
| **E2** | Panel empty | A card or panel holds the collection | `EmptyState variant="embedded" density="compact"`, icon, title, short description; action if the panel creates |
| **E3** | Table empty, title | A table is empty with nothing useful to add | Plain string `emptyContent`; the table renders the shared title in a status region, no icon |
| **E4** | Table empty, next step | A table is empty and one action starts the work | `EmptyState` node in `emptyContent` with icon, description and action |
| **E5** | Filtered result | Filters or search returned nothing | Search icon, title in the “matching” form, Clear filters action |
| **E6** | Inline line | A small sub-section of a populated panel is empty | One muted line, `emptyTextStyle`, no icon, no box |
| **E7** | Add slot | A repeatable slot is empty and is also the add target | Dashed box + `emptyTextStyle` label, add control in the panel header |
| **E8** | Not an empty state | Loading, or a failure | `LoadingSkeleton`; or `Notice variant="error"` with retry |

Titles are labels: sentence case, no trailing full stop. Descriptions are one sentence ending in
a full stop. Table and card empties use the same component and therefore the same voice.

## Do and don't

| Do | Don't |
|---|---|
| “No events yet” | “No events found.” (full stop, wrong tense for an unfiltered list) |
| “No matching contacts” + Clear filters | “No contacts yet” while a search is active |
| Title, then one sentence, then the action | A paragraph explaining what templates or funding programmes are |
| Skeleton until the request settles | “No templates yet” for the first second of every visit |
| Error notice with retry | Empty state over a failed request |
| The shared `EmptyState` / `emptyTextStyle` | A new local block, colour or font size for one screen |
| One muted icon naming the record | A coloured icon, the school logo, or an illustration |
| “Choose a template to start” | “You haven’t created anything yet” |

## Reviewing the set

Open `/dashboard/design#empty-states`. Every pattern shows the situation it is for in one line,
using the production components. Decide the set there before new surfaces adopt it; the screens
already converged on E1–E8.

## Code

- `components/ui/EmptyState.tsx` exports `EmptyState` (page, panel and embedded variants) and
  `emptyTextStyle` (the one-line treatment). It owns the icon: pass a bare Lucide icon and it is
  rendered decorative, muted at 28px (24px in a compact panel).
- Tables take a plain string as a title or an `EmptyState` node when they need a description or
  action; `DataGridTable` renders the string as the shared title inside `role="status"`.
- `docs/ui-layout-rules.md` carries the short version; this page is the full pattern set.
