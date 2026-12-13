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

Pages share one rhythm so a dashboard fits a laptop screen: `gap-4` between the sections of a page, `p-4` on a statistic and `px-4 pt-4 pb-2.5` on a card header, one display line (`text-xl` extrabold monospace) per page and one headline figure (`text-2xl`) per statistic, with a ceiling on both so neither can grow into the other. `scripts/layout-render.mjs` holds that contract (706 checks: the flush frame, the one scroller, every band, the drawer, and the rhythm on all 29 destinations of the three roles); `scripts/viewport-audit.mjs` measures it in a real browser.

**Print** — `PrintLayer` renders the notice board into a body-level `#print-root`; `@media print` hides the app and shows only that paper sheet, ink-first, A4 landscape.

## Design tokens

`src/index.css` holds the token layer. Surfaces are layered near-black (`void #080b14` → `surface #101625` → `elevated #161d2f`) with low-alpha white hairlines instead of hard borders. Indigo `#4f46e5` carries brand actions; gold `#f2b33d` is reserved for **time** — the live rail, the bell countdown, the period progress. Type is Space Grotesk (display), Manrope (body), JetBrains Mono (periods, codes, rooms).

Semantic badges: cyan = science and labs, purple = core academic, emerald = free period, rose = conflict, amber = substitution.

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
npm install --no-save jsdom esbuild && node scripts/layout-render.mjs      # 706 checks: the app shell in a DOM — one frame, one scroller, a sidebar that cannot move, one navigation per band, the phone drawer, the spacing rhythm on every page of all three roles
npm install --no-save jsdom esbuild && node scripts/dashboard-render.mjs   # 96 checks: the real admin dashboard in a DOM, ten data scenarios
npm install --no-save jsdom esbuild && node scripts/teacher-render.mjs     # 241 checks: the real teacher portal in a DOM, clock states, covers, notices, privacy
DUMP=1 node scripts/teacher-render.mjs                                    # print every teacher page as the signed-in teacher reads it, and stop
npm install --no-save jsdom esbuild && node scripts/student-render.mjs     # 557 checks: the real student portal in a DOM — the class gate, every clock state, covers, cancellations, an empty board, another school day, privacy
DUMP=1 node scripts/student-render.mjs                                    # print every student page as the signed-in student reads them, and stop
STUDENT_AT=11:50 node scripts/student-render.mjs                          # pin the whole run to another moment of the school day
node scripts/shot.mjs        # drives a Chrome on :9222, screenshots every portal at 1366x657, audits overflow + console errors
node scripts/print-check.mjs # emulates print media and writes shots/notice-board.pdf
```
