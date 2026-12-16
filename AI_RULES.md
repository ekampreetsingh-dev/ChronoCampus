# ChronoCampus — AI Rules

ChronoCampus is a multi-role school timetable & academic operations platform (admin / teacher / student portals). It runs fully interactive with no backend configured (Pitch Mode, demo school persisted to localStorage) and reads/writes live Supabase rows when keys are provided.

## Tech stack

- **React 18** — UI library; files are `.jsx`, not TypeScript. Do not add TypeScript unless asked.
- **Vite 6** — dev server (port 5175) and production build; config in `vite.config.js`.
- **Tailwind CSS v4** — styling via `@tailwindcss/vite`, `@theme` design tokens, `@utility` and `@layer` in `src/index.css`. No arbitrary utility classes outside the token system.
- **React Router DOM v6** — routing with `BrowserRouter`, `Routes`/`Route`, `NavLink`, `useNavigate`, `useParams`, `Outlet`. All routes live in `src/App.jsx`.
- **Supabase** (`@supabase/supabase-js`) — Postgres backend, auth (Google OAuth + email/password), row-level security, triggers. Client in `src/lib/supabase.js`; migrations in `supabase/migrations/`.
- **Framer Motion** — animations and transitions only where motion adds meaning (page entries, rail, toasts). Respect `prefers-reduced-motion` and `data-motion="full"`.
- **Lucide React** — the only icon library. Import icons per-file; never inline SVGs or icon fonts.
- **React DOM** — `createPortal` for overlays (toasts, modals, drawers) appended to `document.body`.
- **Custom UI primitives** (`src/components/ui/primitives.jsx`) — Button, Card, Modal, Drawer, Tabs, Segmented, Dropdown, SearchSelect, Toaster, etc. This app does **not** use shadcn/ui; extend `primitives.jsx` instead of adding a new component library.

## Library usage rules

| Purpose | Library / file | Rule |
|---|---|---|
| UI framework | React 18 | Functional components + hooks only. `.jsx` extension. |
| Styling | Tailwind CSS v4 + `src/index.css` | Use Tailwind classes for layout/spacing/color. Custom surfaces, tokens, tones, and glass elevations live in `src/index.css` (`--tone`, `--glass-*`, `--color-*`). Reference them via `data-tone` and Tailwind utilities, not hardcoded hex values. |
| Icons | Lucide React | One icon set for the whole app. No mixing with other icon libraries. |
| Routing | React Router DOM v6 | Keep all routes in `src/App.jsx`. Role-gated routes wrap layouts in `ProtectedRoute`. |
| Data / auth | Supabase client (`src/lib/supabase.js`) | All Supabase calls go through the shared client. RLS is enforced in Postgres; the UI never bypasses `checkSlot()`-style guards. |
| Demo / offline data | `src/lib/pitchStore.js` | Pitch Mode builds a clash-free demo week and persists to `localStorage`. Do not duplicate demo data elsewhere. |
| Animations | Framer Motion | Use sparingly; gate behind `data-motion="full"` and `prefers-reduced-motion`. |
| Portals | React DOM `createPortal` | Toasts, modals, and drawers render into `document.body` via `createPortal`. |
| Forms | Custom primitives (`Field`, `Input`, `Select`, `Textarea`, `Checkbox`, `Switch`) | Use the primitives in `src/components/ui/primitives.jsx` for consistent labels, errors, hints, and validation styling. |

## File placement rules

- Pages → `src/pages/` (and `src/pages/Admin/`, `src/pages/Groups/` subfolders).
- Shared UI → `src/components/ui/primitives.jsx`; page-specific components → `src/components/`.
- Shell/layout → `src/components/shell/` (AppShell, CommandPalette, NotificationPanel).
- Business logic → `src/lib/` (conflicts, csv, groups, schoolSeed, subjects, supabase, pitchStore).
- React context → `src/context/` (AppContext, useSchool).
- Route config → `src/config/navigation.js`.
- Routes → `src/App.jsx` (single source of truth; do not scatter routes across pages).
- Entry → `src/main.jsx` (`BrowserRouter` → `AppProvider` → `App`).
- Verification harnesses → `scripts/` (do not edit unless adding a check).

## Styling & design rules

- Tailwind v4 only; no CSS-in-JS, no styled-components, no separate `.css` files per component.
- Design tokens live in `src/index.css` (`@theme`, `@utility`, `@layer components`). Use `var(--tone)`, `var(--glass-*)`, `var(--color-*)` and the `data-tone` attribute for semantic coloring.
- Responsive contract: base `<768px` mobile (fixed bottom bar + **More raises the sidebar as a sheet from the bottom**), `md` 768–1023 tablet (rail on screen, collapsed), `lg` 1024–1279 desktop (collapsible sidebar), `xl` ≥1280 wide (expanded sidebar). One navigation affordance per band, never two.
- An administrator's destinations are filed into four categories (`ADMIN_CATEGORIES` in `src/config/navigation.js`: Academic Operations, People, Structure, Configuration) and the rail shows one at a time behind four tabs (`.seg.cat-tabs`, two by two, one shared `.seg-pill` that slides between them; a plain pill in the sheet, where a slide would never be seen). Collapsed to 74px the tabs are icons with the whole category name in the tooltip beside them. `NAV.admin` is derived from the categories, never written beside them. The route decides which category is open; an explicit choice holds until the next navigation; `ADMIN_SHARED` (Class Groups) belongs to none, so it appears in all. **Categories are organisation, not permission** — what a role may do stays in the backend, and hiding a link is never the enforcement.
- **Nothing the shell names is shortened.** `.school-name`, `.school-meta`, `.cat-tab-label` and `.theme-row-label` wrap (`overflow-wrap: anywhere`) and carry no `text-overflow` and no `white-space: nowrap`; no `truncate` utility on a name the shell is responsible for. A hover tip is portalled to `document.body` and placed in viewport coordinates (`.tip` is `position: fixed`), because a tip rendered where it is triggered is a tip the collapsed rail cuts in half — its list scrolls and its glass is a containing block.
- WCAG 2.5.5: touch targets minimum 44px (`--tap-min`).
- Two themes, one design: dark in `:root` (canvas `#08090d`) and light in a single top-level `:root[data-theme='light']` override layer (canvas `#f5f6f8`). A theme changes colours, surfaces, shadows and contrast — never layout, structure, spacing, radii or motion. No `data-surface` anywhere: a component never switches tokens for a surface, and never branches on the theme.
- No rule outside the token blocks may paint a colour literal, and no rule may declare the same colour property twice (the second wins silently). Every colour the dark theme declares, the light theme answers; the only exemptions are `--paper*` (print is paper in both) and `--on-brand` (near-black clears 4.5:1 on both oranges). `scripts/motion-integrity.mjs` §11 fails on any of the four.
- The theme is a reader preference held in `src/lib/theme.js` and `AppContext` (`theme`, `themePref`, `chooseTheme`): `light`, `dark` or `system`, stored under `chronocampus.theme`, resolved against `prefers-color-scheme` and re-resolved when the OS changes its mind. `index.html` sets `data-theme` before first paint so a light reader never gets a dark flash. The control is a labelled row (`.theme-row`) in the sidebar's footer: it names the theme that is *on* — `Light mode` / `Dark mode`, including when the stored preference is `system` — beside the three icon buttons that choose it. The footer is also the sheet's, so it is reachable on a phone.
- Glass is a bounded list: `.nav-rail`, `.bottombar`, `.nav-sheet`, `.scrim` and the overlay family (`.modal`, `.drawer`, `.pop`, `.toast`) pair a `--veil-*` with a `--blur-*` and `saturate(var(--saturate))`. Plus the sticky table head (`.tbl thead th`) and the login shell: ten rules, each with its own `--veil-*`, and both themes declare all ten veils. Nothing else gets a `backdrop-filter` — a card holds content and blurring a flat colour pays for nothing. `scripts/motion-integrity.mjs` §4 fails an eleventh.
- Pill for anything pressed (`--radius-pill`), card radii (8/12/16/22/26) for anything read.
- Contrast is computed, not eyeballed, **in both themes**: 4.5:1 for text, 3:1 for a graphic, measured on the canvas, on a panel, and *through each veil* composited over both. Ink on a saturated fill is `--on-brand` in dark; the one pairing that inverts is the badge, which reads `--badge-mix`/`--badge-ink` and never picks a colour itself (white on `#ff6a1a` is 2.9:1, and on the light theme's `#ea580c` it is 3.6:1). A tone appears as tint + ink + edge; small text never sits on a tone fill.
- No rule may set both `font-size` and `opacity` — secondary text is a colour, never a fade.
- Motion lives in `src/lib/motion.js` and nowhere else: no component types a duration, an easing or a spring. Only `transform` and `opacity` animate (exceptions: the rail's width, a bar fill that is static once set).
- Print: `@media print` hides the app shell and shows only the print layer.

## What not to do

- Do not add shadcn/ui, Radix as a direct dependency, or any second UI component library.
- Do not add TypeScript unless the user explicitly asks.
- Do not create new routing files; all routes stay in `src/App.jsx`.
- Do not hardcode colors, radii, or spacing values that duplicate `src/index.css` tokens.
- Do not bypass Supabase RLS or the conflict engine (`src/lib/conflicts.js`) when writing timetable data.