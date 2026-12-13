# ChronoCampus

Timetable and academic operations for a school: one weekly board, three doors (principal, teacher, student), built with React + Vite, Tailwind CSS v4, Framer Motion, Lucide and Supabase.

Runs fully interactive with **no backend configured** — Pitch Mode loads a complete demo school. Add Supabase keys and the same screens read and write live rows.

## Quick start

```bash
npm install
npm run dev          # http://localhost:5175  — Pitch Mode, demo school
```

To go live:

```bash
cp .env.example .env # paste VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY
# run supabase/schema.sql once in the Supabase SQL editor
npm run dev
```

Flip between the two at any time with the **Pitch Mode / Live Mode** switch in the navbar.

## Routes

| Route | Who | What |
| --- | --- | --- |
| `/login` | anyone | Google OAuth or email/password. Role is never chosen here. |
| `/admin` | admin | 4 tabs: Timetable Builder, Substitutes, Staff & Class Codes, Workload & Print |
| `/teacher` | teacher | Own week, free periods, substitution banner, homework drawer |
| `/student` | student | Read-only class board, Live Now & Up Next, homework per period |

Role comes from `public.profiles`, which a database trigger fills from `allowed_admins` / `allowed_teachers` on first sign-in. Everyone else lands as a student and must verify a class code before the board unlocks.

## The parts worth knowing

**Conflict engine** — `src/lib/conflicts.js` is pure over a slot array, so it behaves identically against Supabase rows and demo data. `checkSlot()` runs before every save and returns the exact clash plus the free teachers and rooms; `auditConflicts()` scans a whole imported board. The same rule is enforced again in Postgres by the `slot_conflict_guard` trigger, so a bad write cannot bypass the UI.

**Substitutions** — marking a teacher absent lists their periods for the day, and each row offers only teachers whose timetable is empty at that exact bell, subject-matches first.

**Class codes** — `verify_student_class_code(p_class_section, p_access_code)` compares the code server-side and updates the profile only on a match. Codes are never readable by students. The same modal is reused when a student moves class, and it is the *only* way a class or section changes: a student account cannot edit its own enrolment, its academic record or its directory row. In demo mode the move runs the same `enrollInDemo()` seating an office promotion runs — supersede the active enrolment, write the new one with its provenance, mirror the profile, move the ChronoConnect group membership and file the audit row — so a student who verifies a code lands in the class group too.

**Pitch Mode** — `src/lib/pitchStore.js` builds the week with a most-needed-first scheduler, so the seeded timetable is clash-free by construction and persisted to `localStorage`. Outside real school hours — and on a weekly off or a published holiday — the navbar clock runs a labelled `SIM` day so the live rail is always demoable; it plays the next day the school actually runs, and rolls forward to it when the simulated day ends. The switcher can jump it to any period, and a jump holds until that simulated day finishes.

**Dashboard arithmetic** — every figure on `/admin` comes from `src/lib/timetableStats.js`, `src/lib/attendance.js`, `src/lib/calendar.js` and `src/lib/schoolTime.js`, all pure and all carrying their own denominator. Weekly completion (the whole master timetable) and today's coverage (the day the school is on) are separate calculations and are never blended. Attendance is read from absence records only: a teacher with no record is *not marked*, never *present*, and `lib/schoolTime.js` dates everything in the school's own timezone.

**The school clock** — `src/lib/schoolClock.js` is the single time service. `dayPlan()` answers, once, what state a day is in (before school, a period running, between bells, after school, weekly off, holiday, no schedule) and which bells are next; `slotWindow()` times a row on *its own class's* schedule, so a senior P4 at 11:00–11:40 is never reported as the school-wide 11:20–12:00; `substitutionView()` gives a cover its date, status and original teacher. The states are mutually exclusive, so a screen cannot print "between periods" beside "last period of the day". Every status on `/teacher`, `/student` and `/admin` is derived from it — nothing is hardcoded.

**Teacher arithmetic** — `src/lib/teacherStats.js` counts one teacher's week from the board and always carries its denominator: `total = own + cover`, `perSchoolDay = total ÷ configured school days`, `perTeachingDay = total ÷ days they are actually timetabled`, and "ended this week" means the bell has rung (the school records no per-period register for staff). `teacherCovers()` joins the board rows to the office's `timetable_substitutions` records, so a cover card and the timetable can never disagree — and a record whose slot has since been moved is reported as *off the board* rather than dropped.

**Student arithmetic** — `src/lib/studentStats.js` counts one student's week from *their class's* board and carries its denominator everywhere: `scheduled` is the standing weekly board on the school's configured working days (a row published against a weekday the school does not run is reported as `offBoard`, never counted), `expected = scheduled − periods falling on a published holiday`, and today reconciles as `held + running + still to come = scheduled`, with cancellations taken from the office's cover records. "With homework set" counts a period **only** when a teacher published a note against it (`timetable_slots.homework_note`) — this school keeps no homework table, so there is no due date, no submission and no completion to derive, and no screen invents one: the only status shown is whether that period has been held yet this week. `nextClassPeriod()` names the next period *of that class*, not the next bell, and gives its date when it falls on another day; `classFacts()` and `enrolmentFacts()` read the section and enrolment records a student is allowed to see. The layout computes one `dayPlan`, one week and one homework list and shares them with every student page, so the hero, the four statistics, the board and the homework page cannot disagree.

**App shell** — `src/components/shell/AppShell.jsx` is one flex row inside `.app-frame`, which is exactly `100dvh` tall and clips, so the document behind it has nothing to scroll. The sidebar is a flex child of a box that cannot move: the mark is pinned at the top, the account and sign-out at the bottom, and only the navigation between them scrolls when it runs out of room. `<main>` is the app's one scrolling region — `flex-1 min-w-0 min-h-0`, `overscroll-behavior: contain`, a stable scrollbar gutter so pages do not jump sideways, and bottom padding that clears the phone bar. The header sits above it, outside the scroll, so it cannot be scrolled away.

One navigation affordance per band, never two that both mean "menu": a phone gets the fixed bottom bar, whose **More** slides the *same* sidebar out as a modal drawer — background locked, `Escape`, scrim, **Close menu**, and a tap on a destination closes it even when that destination is the page already open. From `md` up the sidebar is on screen, collapsed to a 74px rail by default until `lg`. The rail remembers an explicit choice in `localStorage['chronocampus.rail']` and re-applies the band default only while nobody has made one.

A page is one element. Every destination returns a single root — `flex flex-col gap-4 min-w-0` — and hangs its sections from that, rather than returning a fragment of siblings that each ask for their own `mb-4`. Six admin pages did the latter, which meant the page had no root for anything to measure, and two of them had a page header sitting flush against a section title with nothing between them. `SectionTitle` no longer ships a bottom margin either: inside a stack a margin is *added* to the gap rather than replacing it, so a component that owns one can never be a stack's child without doubling the space. The seven call sites whose parent is not a stack ask for `mb-3` themselves, which is where the spacing is actually decided.

Pages share one rhythm so a dashboard fits a laptop screen: `gap-4` between the sections of a page, `p-4` on a statistic and `px-4 pt-4 pb-2.5` on a card header, one display line (`text-xl` extrabold) per page and one headline figure (`text-2xl`) per statistic, with a ceiling on both so neither can grow into the other. `scripts/layout-render.mjs` holds that contract (833 checks: the flush frame, the one scroller, every band, the drawer, the one page root and its rhythm on all 32 page visits across the three roles, a period moved across the master board, the crosshair that marks today's column and the running row, five destinations clicked back to back, two overlays stacked, the pointer's light behind the page, a teacher's workload opened from the table into the pane beside it, and nothing shouted at the console); `scripts/viewport-audit.mjs` measures it in a real browser.

**Reading a workload.** The teacher table is the reference's: a face and a name with the subject and staff code under it, what they teach, how many sections they hold, their periods, a bar for the share of a 54-bell week, and a verdict from one vocabulary of three — **Optimal**, **Near Capacity**, **Overloaded** — in green, amber and red. A row is a control: click it, or focus it and press Enter, and the pane beside the table opens that teacher's week — the same bar, the same chip in the same colour, the count checked against the board's own slots, the bells still free, their periods day by day, and one button, *Rebalance periods in timetable*, which opens the master board in the teacher reading on that teacher rather than on the first class in the list. Enter on an open row closes it, because a control that opens on the keyboard has to close on it too. Nothing is chosen until a row is, and the pane says so instead of quietly showing whoever sorts first.

**Print** — `PrintLayer` renders the notice board into a body-level `#print-root`; `@media print` hides the app and shows only that paper sheet, ink-first, A4 landscape.

## Design tokens

`src/index.css` holds the token layer, and it holds one design: light only, with `chronocampus.theme` and every `[data-theme]` rule retired. The page is a cool off-white `#f5f6f8`, a panel is `#ffffff` with a hairline `rgba(15,18,25,.075)` and a real lift — `--shadow-ambient`, `--shadow-raise`, `--shadow-pop` — because on paper depth is the only way one surface can sit above another, and a flat white rectangle on a white page reads as a hole rather than a card. Text is `#121417` (18.5:1), `#4b5158` (8:1) and `#697077` (5:1); the shell is flush, with no blur anywhere (`backdrop-filter` appears in this file only inside a comment). Brand orange carries actions — `#ea580c` as a fill, `#c2410c` as the ink that reads on white at 5.2:1 — with olive `#5f9c0b` for a healthy metric, red `#dc2626` for overload and conflict, blue `#2563eb` for notices and information, green `#16a34a` for success and amber `#d97706` for a warning.

Two faces, each doing the one job it is good at, and both bundled locally so no reader waits on a network font. **Inter Variable** carries prose and headings: a parent reading a notice, a teacher reading a register and a principal reading a summary are reading sentences, and a monospace sentence at 12px is work — so headings take the sans at a heavy weight and tight tracking, and body copy sits at 13px on a 1.55 line. **JetBrains Mono** keeps every figure, code, timestamp and small-caps label, where a column of digits has to line up and a zero has to be a zero. The scale runs 11→31px with an 11px floor.

The navigation is the one dark surface: the rail, the phone's drawer (which is the same sidebar) and the phone's bottom bar carry `data-surface="ink"`, which re-sets every token their descendants read — surfaces, hairlines, the three steps of text and the ink of all eleven tones — so nothing inside them has to know. A menu that opens *from* the rail portals to the body and stays light, because it floats over the page and not over the rail. The destination you are on is a lit `--color-brand-strong` pill with white ink at 5.2:1, on the rail and on the bar alike, and a count badge deepens its tone by a fifth so the digit on it clears 4.5:1 too.

Secondary text is a *colour*, never a fade. On a dark canvas "less important" was spelled with `opacity: .78`, and pale ink at 78% over near-black still read; on paper the same trick is simply a low-contrast colour, and it survives review because the element is still there and still the right size. So a period card's time and room are `--text-2` on the subject's tint rather than the subject's ink faded down, a bell's start time is `--text-3` at full strength, a count badge on an inactive tab is full strength too, and §11 fails if any rule that sets a type size also sets an opacity. Whole components may still be dimmed — a period that has already run, a control that is disabled — because dimming a row is a statement about the row.

Nothing in the palette is declared twice or read by nobody. An `@theme` entry is consumed one of two ways — as `var(--x)` by a rule, or as the Tailwind utility it generates (`--color-brand` → `bg-brand`) — and §11 fails on a token neither reaches. That is what removed `--color-shell` and `--color-ink`, which were a second name for `--bg-base` and `--text-1`; `--shadow-inset`, a white highlight down the top edge of a panel that gave a surface its shape on a dark canvas and is white on white here; and `--ease-out-soft`, whose one consumer was a JS constant spelling the same curve. The stylesheet now spells exactly one curve, `--ease-glass`, and §11 checks it is the same four numbers as `EASE` in `src/lib/motion.js` — a CSS transition and a Framer animation are one gesture drawn by two engines.

Contrast is measured, not eyeballed. `scripts/motion-integrity.mjs` §11 computes the WCAG ratio of every text token against the panel *and* the page, and of every tone's fill and ink against white — then does the same for the ink surface against its own near-black — and fails under 4.5:1 for text and 3:1 for a graphic. It also holds the rule the palette is built around: **a saturated tone fill never carries small text**. There is no honest single colour for it — white on the amber is 2.1:1 and near-black on the blue is 3.4:1 — so a tone appears as a tint (`--tone-soft`), an ink that reads on that tint and on white (`--tone-ink`) and an edge (`--tone-line`), and a solid fill is left to bars, dots, rings and the one button whose colour is the brand's own. The period running right now is a tint with a 2px edge and a ring rather than a filled stamp, and a heat cell's mix stops at 44% of its tone for the same reason. The tooltip is the one surface that stays dark, because it floats over whatever is beneath it.

Eleven tone families (`neutral`, `brand`, `accent`, `success`, `warning`, `danger`, `info`, `sky`, `sage`, `clay`, `rose`) carry `--tone`, `--tone-soft`, `--tone-line` and `--tone-ink`. `SUBJECT_TONE` in `src/lib/subjects.js` maps a subject to one of the decorative families and never to a status tone, so a timetable cell cannot be mistaken for an alert; the semantic tones — success, warning, danger, info — are reserved for state.

## Motion

`src/lib/motion.js` is the whole vocabulary: six durations, two curves, one snappy spring, and presets named for what they do — `PAGE`, `RISE`, `STAGGER`/`STAGGER_ITEM`, `MODAL`, `SCRIM`, `DRAWER_LEFT`/`DRAWER_RIGHT`, `POP`, `TOAST`, and the two gestures (`HOVER_LIFT`, `PRESS`). Nothing outside that file types a duration or an easing of its own, and `scripts/motion-integrity.mjs` (131 checks) reads the source to prove it stays that way — the motion rules and, in §11, both palettes' contrast.

Only `transform` and `opacity` animate. The rail's width is the single exception in the app, because a sidebar has no other way to collapse; a bar's fill sets its width once from `--pct` and arrives on a `scaleX`, and a chart column does the same from its baseline, so a chart that has finished drawing is pixel-identical to one that was never animated. Two animations loop — the spinner and the skeleton sheen — and both are bounded by a loading state.

`src/components/shell/PageTransition.jsx` puts one page out and one page in with `AnimatePresence mode="wait"`, keyed on the pathname alone, and `<main>` is deliberately *not* keyed on the route: keying it rebuilt the scroller on every navigation and threw away its scroll position, which is the layout jump a transition exists to remove. The rail, the tabs and the segmented control each share one indicator between their items, so choosing moves a highlight instead of swapping which one is lit. Modals, drawers, menus, toasts and the phone navigation animate out as well as in, which is what presence is for — and the four keyframes that used to introduce them are deleted, because a running CSS animation outranks an inline style and would have won.

Overlays stack, and the top one owns the keyboard. The period editor opens a confirmation over itself; both bind Escape and a focus trap to the document, and `stopPropagation` cannot arbitrate between two listeners on the same node — it only stops *other* nodes from hearing the event. So `useOverlay` keeps a stack, and the overlay mounted last is the one that answers a key: one Escape closes the confirmation and leaves the editor and its work intact, and Tab from the top overlay does not walk into the one buried under it.

The analytics screen is loaded when its route asks for it and not before — `React.lazy` over `./AnalyticsTab`, with a fallback in the shape of what is coming rather than a spinner. Four kinds of chart, a data table and a print sheet are a lot to parse for somebody who only wanted the student directory.

`<MotionConfig reducedMotion="user">` sits at the root, so a reader who asked their system for less movement keeps every fade and loses every travel, and the stylesheet's own clamp covers the transitions Framer does not own. `Reveal` holds content back only where an `IntersectionObserver` exists and only for a reader who has not asked for less motion; where either is missing the content is simply visible. `AmbientGlow` — one pool of brand light following the pointer on two springs, one rAF-throttled listener — is not mounted at all on a touch device or under reduced motion. It lives inside the scroller as its first child, because the shell paints an opaque canvas and a light mounted beside the frame would be behind it and never seen; `.app-main > *:not(.ambient-glow)` is lifted a layer, so the light reads in the gutters between panels and never washes over a figure somebody is trying to read.

**Moving a period.** On the master timetable a lesson can be picked up and dropped into another cell. The board owns the gesture and nothing else — it imports no data layer, and a drag ends in a *request*: the page underneath runs the same conflict engine the editor runs before it will save, so a move cannot land something a click-through edit would have refused. Three states are painted and they are not interchangeable — the card in the air (which leaves the pointer's way, or the cell underneath could never be found), the cell that will take it, and the cell that will not, whose reason is on the cell itself. The card it came from keeps a dashed outline, so a long drag across a wide board still has a visible home to snap back to, and momentum is off: a period on a timetable is not a puck. Nothing is written until a confirmation names the lesson, both ends of the move, and the fact that the school is checked again first. `db.moveSlot` keeps the row's identity and changes only where it sits, in one write, logged as `timetable.move` with both ends — because `saveSlot` finds its row by day, period and class, so saving a moved period at its destination would have written a second lesson and left the original where it was. Alt + arrow is the keyboard equivalent and walks the identical path; a drag-only interaction is an interaction only some readers have. The move is offered in the class reading alone: in the teacher and room readings the board is one person's or one room's week drawn across every class, so a cell there is not a cell this period could occupy.

The analytics screen is the one place with enough below the fold to reveal: its four chart cards arrive staggered, and the section underneath them rises when the reader reaches it, once, and stays put when they scroll back up. A section that fades out again on the way past is scroll-jacking with extra steps.

## Scripts

```bash
npm run dev      # vite
npm run build    # production build to dist/
npm run preview  # serve the build
```

Verification harnesses live in `scripts/`:

```bash
npx esbuild scripts/check-engine.mjs --bundle --platform=node --format=esm --outfile=engine.mjs && node engine.mjs   # conflict engine, 14 assertions
npx esbuild scripts/check-seed.mjs   --bundle --platform=node --format=esm --outfile=seed.mjs   && node seed.mjs     # demo school integrity report
node scripts/dashboard-integrity.mjs   # 101 rules: every admin KPI recomputed from its source records
node scripts/motion-integrity.mjs      # 131 checks: one motion vocabulary, transform and opacity only, nothing looping, listeners returned, a drag that never writes, and a palette whose contrast is computed
npm install --no-save jsdom esbuild @fontsource-variable/inter @fontsource/jetbrains-mono && node scripts/layout-render.mjs      # 833 checks: the app shell in a DOM — one frame, one scroller, a sidebar that cannot move, one navigation per band, the phone drawer, the spacing rhythm on every page of all three roles, a lesson moved on the master board, rapid navigation, stacked overlays, the ambient light, the workload table and its pane, which surfaces are dark, console noise
npm install --no-save jsdom esbuild && node scripts/dashboard-render.mjs   # 96 checks: the real admin dashboard in a DOM, ten data scenarios
npm install --no-save jsdom esbuild && node scripts/teacher-render.mjs     # 241 checks: the real teacher portal in a DOM, clock states, covers, notices, privacy
DUMP=1 node scripts/teacher-render.mjs                                    # print every teacher page as the signed-in teacher reads it, and stop
npm install --no-save jsdom esbuild && node scripts/student-render.mjs     # 557 checks: the real student portal in a DOM — the class gate, every clock state, covers, cancellations, an empty board, another school day, privacy
DUMP=1 node scripts/student-render.mjs                                    # print every student page as the signed-in student reads them, and stop
STUDENT_AT=11:50 node scripts/student-render.mjs                          # pin the whole run to another moment of the school day
node scripts/shot.mjs        # drives a Chrome on :9222, screenshots every portal at 1366x657, audits overflow + console errors
node scripts/print-check.mjs # emulates print media and writes shots/notice-board.pdf
```
