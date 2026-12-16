# Design baseline (T1.6b)

One token set (five colour palettes since T9.2), one font pair, one spacing scale, shared patterns. Every business page reuses these; page-specific design is out of scope. Live reference: `/vi/styleguide` and `/en/styleguide` (needs sign-in like every page), source in `apps/web/src/features/styleguide/`.

## How it was produced

The skill `ui-ux-pro-max` (MIT, `.claude/skills/ui-ux-pro-max/`, one copy) holds searchable palettes and font pairings. Query: *B2B SaaS dashboard, invoice, data-dense, accounting*.

- Palette row **"Invoice & Billing Tool"** (`data/colors.csv` #105): navy primary `#1E3A5F`, blue secondary `#2563EB`, "paid" green `#059669`, neutral slate surfaces. The product row (`products.csv` #105) recommends Minimalism/Swiss style with a data-dense financial dashboard and status badges (Draft/Sent/Paid/Overdue), which matches our document statuses.
- Font row **"Financial Trust"** (`data/typography.csv` #31): IBM Plex Sans. We add IBM Plex Mono for amounts, tax codes and invoice numbers. Both have a `vietnamese` subset (`data/google-fonts.csv`), required for names like "Nguyễn".
- Ran on 2026-10-18: `python3 search.py "B2B SaaS dashboard invoice data-dense accounting" --design-system -p "Invoice Intelligence"` (run from `scripts/`; the owner ran it first, then the agent re-ran it with the exact query and got the same output; the owner's pasted command line lost a space to a copy artifact). Our choice came from the product-specific CSV rows above, then was compared with the generator output below.

### Generator output vs what we chose

| Item | Generator | We chose | Why |
|---|---|---|---|
| Style | Dark Mode (OLED), "light not recommended" | Light default + dark, Minimalism/Swiss | Spec requires light and dark. Accountants read tables for hours in daylight offices; the product row for invoices recommends Minimalism/Swiss |
| Pattern | Enterprise Gateway (marketing landing page: hero, client logos, Contact Sales) | none | It is a landing-page pattern; this is an in-app dashboard, out of scope here |
| Colours | Slate `#0F172A`/`#020617` surfaces, green `#22C55E` accent, `#EF4444` destructive | Navy `#1E3A5F` + slate, green only for "approved" | The slate surfaces match our dark theme in spirit; `#22C55E` and `#EF4444` fail 4.5:1 as text on light, so semantic colours are darkened for light and kept bright for dark |
| Fonts | Fira Code / Fira Sans | IBM Plex Sans / Plex Mono | Fira Code has **no Vietnamese subset** (`data/google-fonts.csv`), so amounts and names with diacritics would fall back. Fira Sans has one. Plex covers both |
| Checklist | visible focus, reduced motion, contrast 4.5:1, 375/768/1024/1440 widths | same, except widths | Focus, reduced motion and contrast are done and tested; responsive widths are not tested yet (T1.7 shell) |

## Why these colours (criteria, in order)

1. **Contrast first.** WCAG 2.x AA: text 4.5:1, borders and focus ring 3:1. The token build (`packages/design-tokens`) checks every pair in `tokens/contrast-pairs.json` for every palette and mode, and refuses to write `tokens.css` if one drops below it; `pnpm check:tokens` runs it in CI.
2. **Trust and calm for money screens.** Muted, earthy palettes with little saturation (navy and slate until T9.2); colour is kept for meaning (status), not decoration.
3. **Meaning is never colour alone.** Each status has a word and an icon (`status-badge.tsx`).

Three values differ from the raw skill palette, for different reasons: (1) "paid green" `#059669` is only 3.8:1 as text on white, so `--success` is `#047857` (5.5:1); we darkened it up front and `contrast.test.ts` (now formula tests only) has a negative case proving the raw value fails. (2) The input border `#94a3b8` was 2.5:1: this is the one the T1.6b contrast test actually caught (that check now lives in `packages/design-tokens`), so `--input` is `#64748b`. (3) `--destructive` is `#b91c1c` instead of `#DC2626`: the raw value passes on the page background (4.6:1) but leaves little margin on tinted surfaces, so it was darkened for headroom, not because a test failed.

## Tokens (`packages/design-tokens`, generated into `apps/web/src/styles/tokens.css`)

Source of truth since T9.1: token files in the shape of the Design Tokens Format Module 2025.10. `tokens/primitives.tokens.json` holds raw values (colours as `{ colorSpace, components, hex }`, layout sizes); `tokens/themes/<palette>.<mode>.tokens.json` maps the semantic names below to primitives by reference (`{color.navy.700}`), no hex. `pnpm tokens:build` writes `tokens.css` (variables and the Tailwind `@theme inline` colour mapping); never edit that file by hand, `pnpm check:tokens` fails when it is stale. To change a colour, change the primitive; to add a semantic name, add it to every theme file and, if it is text or a boundary, a pair to `contrast-pairs.json`. A lint rule in `apps/web` rejects Tailwind palette classes (`bg-slate-500`) and arbitrary colours in any string, and hex or colour functions in `style`; colour names in `style` and classes assembled at runtime are not caught, and `white`/`black` are allowed for the paper-white document viewers.

Five palettes since T9.2, each with a light and a dark mode: Burnt sienna, Golden ochre, **Sage green (default)**, Deep forest, Warm cream. Each palette's six source shades are primitives (`color.<palette>.<step>`, step = 10 x (100 - L*), so a bigger number is darker); every other value of the palette is derived from them, and its `$description` says how (a mix, or a shade moved toward black or white until a pair passes). Status colours (`success`, `warning`, `info`, `destructive`, the `-soft` pairs) and chart colours are shared by all palettes: their meaning must not change with taste. Golden ochre's primary button is a mid-tone with dark text, so its accent-as-text (`--link`, `--sidebar-primary`) is a darker ochre.

CSS variables: the default palette on `:root` and `.dark`, the others on `[data-palette='<id>']` and `.dark[data-palette='<id>']`, plus the dark values again for `.system` inside `@media (prefers-color-scheme: dark)`. Names follow shadcn (`--background`, `--primary`, `--ring`, `--sidebar-*`) so `components/ui` works unchanged; we add `--success`, `--warning`, `--info` and `-soft` pairs for badges and warnings (T3.4 uses `warning` for low-confidence fields), `--link` for the accent where it must read against the page (links, progress bars, the unread dot) and `--primary-hover` for the primary button under the pointer. The gate compares solid colours only: do not put text on a translucent fill (`bg-primary/80`), it cannot see the blend. Components use Tailwind utilities (`bg-card`, `text-muted-foreground`), which read the variables, so changing a colour is one edit and palettes and dark mode need no per-component code.

Lowest ratio of each pair over the five palettes (the build checks all 43 pairs for all 10 combinations):

| Pair (text / background) | Light | Dark |
|---|---|---|
| `foreground` / `background` | 11.3 | 13.9 |
| `primary-foreground` / `primary` | 4.5 | 4.6 |
| `muted-foreground` / `background` | 5.9 | 6.5 |
| `link` / `card` | 5.1 | 5.6 |
| `destructive` / `background` | 5.8 | 6.7 |
| `success` / `card` | 6.3 | 5.6 |
| `warning` / `card` | 5.8 | 6.1 |
| `info` / `card` | 7.0 | 5.3 |
| `*-soft-foreground` / `*-soft` | 5.1 to 9.8 | 5.9 to 10.5 |
| `brand-panel-foreground` / `brand-panel` | 6.9 | 6.9 |
| `brand-panel-muted` / `brand-panel` | 5.8 | 5.8 |
| `brand-panel-foreground` / `brand-panel-tile` | 5.5 | 5.5 |
| `ring` / `background` (3:1 needed) | 3.0 | 3.5 |
| `input` / `card` (3:1 needed) | 3.2 | 3.2 |

## Type, spacing, shape

- Fonts: `--font-sans` = IBM Plex Sans (400, 500, 600, 700), `--font-mono` = IBM Plex Mono (400, 500), loaded with `next/font/google` (downloaded at build, self-hosted by Next, no request to Google at runtime). Use `font-mono` and `tabular-nums` for numbers in tables.
- Spacing: Tailwind's 4px grid (`--spacing: 0.25rem`); common steps 1, 2, 3, 4, 6, 8, 12, 16 (4 to 64px). Table row height `--row-height` = 2.5rem; page width `--content-max` = 80rem.
- Shape: `--radius` 0.5rem.

## Theme

Two cookies, read by the server in `[locale]/layout.tsx`, so the first paint is already right (no flash):
- `theme` = `light`, `dark` or `system` (default light, `src/lib/theme.ts`): class `dark` or `system` on `<html>`. `system` needs no script: the `.system` blocks in `tokens.css` and the `dark` variant in `globals.css` apply inside `@media (prefers-color-scheme: dark)`, and `color-scheme` makes native controls follow.
- `palette` = one of the five ids (default `sage`, `src/lib/palette.ts`): attribute `data-palette` on `<html>`.

Any other value falls back to the default: cookies are user input. The choice is made on Settings › Appearance (`/settings/appearance`, every signed-in user, stored in the browser only, so it also works on the read-only demo); the header's `ThemeToggle` flips light/dark. Reading the cookies makes pages render per request.

## Shared patterns (`apps/web/src/components/`)

| Pattern | File | Notes |
|---|---|---|
| Data table | `common/data-table.tsx` | Required caption (screen reader), `scope="col"`, right-aligned tabular figures for amounts. A `sortable` column gets a header button with `aria-sort` (T2.6); paging is `ListPagination` |
| Page container | `common/page-layout.tsx` | `fill` for a page whose table owns the scrolling; otherwise a readable width and the main area scrolls |
| Data grid | `common/data-grid.tsx` | Table panel of `docs/ui/UI_TABLE_SPEC.md`: height from the space given (not the rows), sticky header, always-present horizontal scrollbar strip kept in step with `scrollLeft`, footer pinned. Loading, empty and error render inside it |
| Info banner | `common/info-banner.tsx` | Notice above the page (read-only mode); blocks nothing |
| List pagination | `common/list-pagination.tsx` (+ `lib/pagination.ts`) | "Showing 21–40 of 142", rows per page (10/20/50/100), first/previous/numbers with `…`/next/last, jump-to-page box; `nav` + `aria-current="page"`, every button named. Strings in `List`. The screen owns the state (the URL) |
| Applied filters | `common/applied-filters.tsx` | Removable chips plus "Clear all" |
| List header | `common/list-page-header.tsx` | Title, count badge, thin progress bar while a background refresh runs |
| Table skeleton | `common/table-skeleton.tsx` | Same header cells and row count as the table, so the page does not jump |
| Form field | `common/form-field.tsx` | Label `htmlFor`, hint and error linked with `aria-describedby`, `aria-invalid` |
| Loading / empty / error | `common/state-panel.tsx` | `role="status"` + `aria-busy`, nothing, `role="alert"` |
| Document status badge | `common/status-badge.tsx` | Seven statuses of the state machine (ARCHITECTURE section 8) |
| Theme toggle | `common/theme-toggle.tsx` | `aria-pressed` (none when following the system) and a translated `aria-label` |
| Sign-in page | `features/login/login-screen.tsx` | Brand panel beside the sign-in card from `lg`, a strip above it below that. The panel uses `brand-panel*`, the same deep shade in light and dark. Language is two links (`LocaleLinks`) that keep `callbackUrl` |
| Primitives | `ui/{button,badge,input,label,table,skeleton}.tsx` | shadcn style, token colours |

Strings are in `messages/{vi,en}.json` under `Styleguide`, `Status`, `Theme`.

## App shell and tables (`docs/ui`, T2.6b)

- The shell (`features/shell/app-shell.tsx`) is exactly one window high and never scrolls itself: top bar, then sidebar and main side by side. Sizes are tokens (`--topbar-height`, `--sidebar-width`, `--sidebar-collapsed-width`, `--page-padding-*`). Scroll owners: sidebar menu, `main` (pages without a table), the table viewport (rows) and the table's horizontal scrollbar strip.
- The sidebar groups the menu (`Nav.groups`), derives the active item from the route, and collapses to icons; the choice is the cookie `sidebar` (read on the server like `theme`, so no flash). Below `md` the drawer of T1.7 is unchanged.
- Active navigation uses `--nav-active` (cyan), still told apart by weight and `aria-current`. Table colours are tokens too (`--table-header`, `--table-row-alt`, `--table-row-hover`, `--scroll-*`), all covered by the token contrast gate.
- Default theme stays light (see Decisions); `.dark` is the dark enterprise look of the spec.
- Not built (no feature behind it): global search, version badge, row checkboxes and bulk menu. Read-only banner shows when `DEMO_READ_ONLY=true`; it informs, the API refuses the writes.
- Verified in a real browser by `apps/web/e2e/layout-table.spec.ts` (geometry at 0/1/5/many rows, header alignment after sideways scroll, no page-level scroll from 1920x1080 down to 1280x320, collapse, route changes, zoom as CSS viewports).

## Review form field states (T3.7)

Yellow is kept for a reason to doubt the value, so the reviewer can still see which fields matter (`fieldMark` in `features/review/weak-fields.ts`).

| State | When | Frame | Words | Icon |
|---|---|---|---|---|
| Warning | The AI rated its confidence below 80%, or a business rule failed | `warning` border on `warning-soft` | Under a labelled field; tooltip and a note under the line in a table | Triangle on the top right corner, outside the line of text |
| No confidence | The AI said nothing about this field | Dashed `input` border, same background as an unmarked field | One sentence per card (`NoMetaNote`), plus the control's own description | None |
| Unmarked | Neither | Default | Legend: unmarked is not verified, confidence is the AI's own rating (`SECURITY.md` section 6) | None; never a "checked" mark |

A dashed frame and words carry the difference, not colour alone. All colours are existing tokens covered by the token contrast gate; `e2e/review.spec.ts` also measures the rendered colours in both themes and that the icon stays off the value in the narrowest cell. Dates in the form show in the interface language and stay ISO 8601 as values (`date-text.ts`): a native `type="date"` follows the browser's language instead.

## Accessibility checklist

- [x] Text contrast at least 4.5:1, UI boundaries and focus ring at least 3:1 (tested, light and dark).
- [x] Every input has a `<label>`; hints and errors are tied to it.
- [x] Keyboard: skip link to `#content`, natural Tab order, visible focus ring (`focus-visible:ring-3 ring-ring`) on buttons and inputs.
- [x] Status never conveyed by colour alone.
- [x] Loading/error announced (`role="status"`, `role="alert"`); skeleton motion respects `prefers-reduced-motion`.
- [x] `<html lang>` follows the locale.
- [x] Lighthouse Accessibility at least 90: measured 100 on `/vi/styleguide` and `/en/styleguide`, light and dark (Lighthouse 13.5.0, production build, 2026-10-18). Keyboard walk with Playwright: skip link, language, theme, buttons, inputs, retry, all with a visible focus ring.

## For later tasks

- T1.7 (app shell): use `--sidebar-*`, `ThemeToggle`, `LanguageSwitcher`; layout width `--content-max`.
- T2.5, T2.6: `DataTable`, `StatusBadge`, `StatePanel`. Every list (approved invoices, review queue, members, notifications) uses `ListPagination`, `AppliedFilters`, `ListPageHeader` and `TableSkeleton` rather than its own table chrome; the API side follows ADR 0019.
- T3.4: `FormField`, `warning` tokens for low-confidence fields.
- T7.6 (done): `pnpm perf:web` measures LCP, CLS and INP of dashboard, list and review on every web change (`.github/workflows/lighthouse.yml`); results in [web-vitals-v1](../reports/web-vitals-v1.md). The theme cookie keeps the layout dynamic; measured, it is not the bottleneck (first byte about 40 ms locally).
