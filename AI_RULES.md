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
- Responsive contract: base `<768px` mobile (bottom bar + More sheet), `md` 768–1023 tablet (hamburger drawer), `lg` 1024–1279 desktop (collapsible sidebar), `xl` ≥1280 wide (expanded sidebar).
- WCAG 2.5.5: touch targets minimum 44px (`--tap-min`).
- Dark theme supported via `[data-theme='dark']`; always check both light and dark variants.
- Print: `@media print` hides the app shell and shows only the print layer.

## What not to do

- Do not add shadcn/ui, Radix as a direct dependency, or any second UI component library.
- Do not add TypeScript unless the user explicitly asks.
- Do not create new routing files; all routes stay in `src/App.jsx`.
- Do not hardcode colors, radii, or spacing values that duplicate `src/index.css` tokens.
- Do not bypass Supabase RLS or the conflict engine (`src/lib/conflicts.js`) when writing timetable data.