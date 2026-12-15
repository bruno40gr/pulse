# Brand guidelines

How `/dashboard/content/brand` presents and edits the school's brand. The page is a
brand book: it reads as the finished guide, and every section edits in place.

## Anatomy

| Column | Sections |
| --- | --- |
| Left (40%) | Logos, Brand colors, Color palettes, Typography, Visual guidelines, Reference designs |
| Right (60%) | Writing guidelines — Voice and tone, Editorial guidelines, Writing examples, Source documents |

Columns are equal-start and stack on a single column below 1024px. Each section is a
`DenseSectionPanel` with one `Edit` action; an empty section shows an `EmptyState` whose
action opens the same editor and the header action is hidden, so there is never a second
way to do the same thing.

## Editing

Every section opens a slide-over (`SlidePanel` + `SlidePanelHeader` + `SlidePanelContent` +
`SlidePanelActionBar`) with a single `Cancel` / `Save changes` row. Changes are held in the
editor until save; validation messages appear above the action row and the editor stays
open, so nothing typed is lost. A save refreshes the book and shows a success notice.

`Add source` is the one dialog: GitHub, upload, paste, or the school's website. It imports
first and shows what arrived; "Use this source" places it in the writing editor, where it
still has to be saved, so an import never overwrites approved guidance on its own.
Personal access tokens are sent for the import only and never stored.

## Persistence

| Section | Stored in |
| --- | --- |
| Logos | `tenant_settings.logo_on_white_url`, `logo_on_dark_url` |
| Voice and tone | `tenant_settings.brand_voice` (Markdown) |
| Editorial guidelines | `tenant_settings.brand_markdown` (Markdown) |
| Writing examples | `tenant_settings.brand_writing_examples` (one per line; `Instead of \| We say` for a comparison) |
| Source documents | `tenant_settings.brand_source` plus `design.website` |
| Brand colors, palettes, typography, visual guidelines | `tenant_brand_design` through `/api/brand-settings/portal`, saved with a revision check |

The book only shows stored values. A colour without a valid HEX, or a palette with no
saved colour, is left to its editor rather than displayed as a placeholder value.

### Known schema gaps (not faked)

- There is one writing source and one website, not a list of documents. `Source documents`
  therefore shows at most those two rows.
- No import history, last-sync time, or manual re-sync is stored, so none is shown. A
  GitHub import is a one-time copy; it is not linked for later syncing.
- Typography stores two font names only: no weight, letter-spacing, line-height, case, or
  spacing scale. The page exposes exactly those two choices.
- Palettes are `{ name, program, colors }` inside the design document; there is no
  separate palette table.

## Markdown

Saved guidance is rendered with `lib/markdown.ts` and `components/ui/Markdown.tsx`:
headings, paragraphs, lists, emphasis, inline code, links, quotes and code blocks. Raw
HTML is never rendered and links must be `http(s)` or `mailto`. Long guides are excerpted by
whole blocks with `View full guidelines` opening the editor, which previews what it saves.

## AI

Opening the page never calls a model. `Generate writing guidelines` sits inside the writing
editor, uses the saved editorial text as source, and returns a proposal that must be
accepted and saved. Reference-design analysis stays in the reference editor.

## Empty and partial states

`docs/empty-states.md` applies: icon, title, one sentence, one action. A school with no
`tenant_brand_design` row still sees its logos and writing guidance, with honest empty
states for colours, palettes, typography and visual guidelines. If the visual identity
request fails, the page says so in a notice and keeps logos and writing visible.
