# Admin dashboard audit — `/admin`

**Branch** `arena/58e02afc-chronocampus` · **Base** `cfd9f6d` · **Date** 10 Dec 2026
**Scope** data integrity, honest labelling and polish. Not a rebuild: navigation, Liquid Glass styling,
typography, layout, chart components and every existing section were kept.

**Verification** `node scripts/dashboard-integrity.mjs` → **PASSED · 101 checks**.
`node scripts/dashboard-render.mjs` → **PASSED · 95 checks** (the real React app mounted in a DOM, 11 sections).
`npx vite build` → clean, 1671 modules.

Every number below is read from the seeded demo school on its demonstrated day
(Thursday 10 Dec 2026, `Asia/Kolkata`): 78 registered teachers, 3 administrators, 56 active sections across
16 grades, 2,459 timetable rows, 401 periods scheduled on Thursday, 2 absence records.

---

## 1. Issues identified

### Attendance (requirement 1)

| # | Defect | Why it is wrong |
| --- | --- | --- |
| **D1** | `presentCount = Math.max(0, teachers.length - absences.length)`; donut slice "Present"; headline **"Everyone on staff is present."** | Presence was *inferred from the absence of an absence record*. No table in the schema records presence, so 76 unrecorded staff were reported as present. |
| **D2** | Only two states existed: Present / Absent. | No **not marked**, no **on leave**, no **late**, no **attendance not recorded** state. |
| **D3** | `db.listSlots` (demo path) set `slot.absent` from **every** `teacher_absences` row, ignoring `on_date`, while `listAbsences(date)` was date-scoped. | A teacher on leave on Tuesday appeared absent on all six days of the week; the board and the register disagreed. |
| **D4** | `teacher_absences` rows were written without `marked_by`, and no audit row was produced for marking or restoring the register. | The register could not be attributed, and Recent activity never showed attendance work. |
| **D5** | The demo seed cached its absence rows in `localStorage` under a fixed key, dated the day the store was first built. | On any later morning the register was empty → the dashboard showed "0 absent / everyone present", exactly the reported symptom. |
| **D6** | No denominator was ever stated for an attendance percentage. | "0 of 78" and "0% present" are different claims; neither said what it divided by. |

### Weekly completion vs daily coverage (requirement 2)

| # | Defect | Why it is wrong |
| --- | --- | --- |
| **D7** | One card, "Completion & coverage", mixed a weekly progress bar (`2,459 of 2,592`) with daily rows ("Covered by a substitute today", "Bells needing a decision"). | Two different denominators presented as one measure. |
| **D8** | "Bells needing a decision" = `uncovered + unstarted + conflicts.length`. | Adds periods, sections and clashes — three different units — into one number. |
| **D9** | The word "classes" denoted **grades** in the KPI sub (`classesRunning = new Set(active.map(s => s.grade))`) and **sections** in the today card (`new Set(today.map(s => s.class_section))`). | Two populations under one word; the today card's "Classes running" never said what it counted or how many staff that implied. |
| **D10** | The denominator `cells` was computed but never explained on screen. | 2,592 looks arbitrary unless the reader is told it is 6 working days × each active section's own bell schedule. |
| **D11** | Rows outside the board (archived section, non-working day, period beyond that section's bell schedule, duplicate cell) were counted into `slots.length` progress. | Completion could exceed the periods that actually exist, or count rows the scheduler would reject. |
| **D12** | A non-working day fell through to the generic "Nothing scheduled today" empty state. | Indistinguishable from "the timetable has not been built", and coverage of an empty day could read as 100%. |

### Weekly activity chart (requirement 3)

| # | Defect | Why it is wrong |
| --- | --- | --- |
| **D13** | One `AreaLine` plotted **"Bells placed"** (0–432) against **"Changes logged"** (0–4) on a single shared scale. | The audit series was visually flat and unreadable; two unrelated units compared as if commensurable. |
| **D14** | Audit rows were bucketed by **weekday** (`dayIndex(new Date(a.at))`) into a 6-slot array. | A change on Sunday was silently dropped, and a change from April landed in the same "Thursday" bucket as this week's — the chart implied a weekly series that the data does not have. |
| **D15** | Bucketing used the **browser's** timezone, not the school's. | A change at 20:00 IST appears on the previous day for anyone west of Kolkata. |
| **D16** | No window, no date range, no truncation disclosure. | "Changes logged" gave no way to know which rows were counted, or that the feed is capped at the newest 30. |

### Timetable preview (requirement 4)

| # | Defect | Why it is wrong |
| --- | --- | --- |
| **D17** | Button read **"Show all 401"** and the caption never said how many rows were visible. | Correct total, but no visible-count, no remaining-count, no ordering explanation. |
| **D18** | The order was `[...head, ...problems, ...next]`, and `next` filtered out `head` but not `problems`. | Any period after the running bell that also needed cover was listed **twice**; the visible list could exceed the day's real length, and the caption gave no way to notice. |
| **D19** | The live banner called `periodAt(livePeriod)` with **no** section's schedule, while the rows called `periodAt(n, periodsFor(s.class_section))` with their own. | The same period could carry two different clock times on one screen — the banner's default senior bell and the row's real one. |
| **D20** | That banner printed the raw label: **"0 is running now"** for the zero period. | The period's own label is "0", which reads as a count. |
| **D21** | Rows were not memoised. | Widening a 401-period day re-rendered every row's derived bell times on each keystroke of state. |

### Recent activity (requirement 5)

| # | Defect | Why it is wrong |
| --- | --- | --- |
| **D22** | `recentCount = (audit || []).length` shown as the KPI "Recent changes / last 30 privileged edits". | The number was the **fetch cap**, not a count of changes. It read as "30 changes happened". |
| **D23** | Rows printed `shortTime(a.at)` (browser timezone), raw `a.actor_role` and the raw `a.action` string (`code.generate`). | Times disagreed with the rest of the app; actors were roles, not people; actions were API strings. |
| **D24** | No relative-time label, no statement of how many rows were loaded vs shown, no link to the full log, bare "Nothing recorded yet." empty state. | A capped feed looked like the whole history. |

### Labels (requirement 6)

| # | Defect | Why it is wrong |
| --- | --- | --- |
| **D25** | "Teachers absent today" / "of 78 on staff" beside a donut of Present vs Absent. | "Not marked absent" was presented as "Present". |
| **D26** | "Pending code verifications — students without a class". | Two different populations in one tile; the number counted directory rows lacking `class_section`. |
| **D27** | "Student accounts 5" next to "Classes & sections 56" with the sub "signable in the directory". | 5 vs 56 reads as a contradiction unless the tile says what it counts. |
| **D28** | "Teaching staff 78 / 3 administrators". | Did not say whether the 3 are inside or outside the 78 (they are outside). |
| **D29** | "Uncovered periods" with sub "401 bells scheduled today". | Named a weekly-sounding measure with a daily denominator. |

### Calendar & alerts (requirement 7)

| # | Defect | Why it is wrong |
| --- | --- | --- |
| **D30** | `calendar.filter(e => e.date && new Date(e.date) >= start)` rendering `e.title`. | Rows stored under `name` were dropped; `new Date('YYYY-MM-DD')` is UTC midnight compared against a locally-midnighted `now`, so an event can be dropped or kept by one day depending on the viewer's offset. |
| **D31** | Multi-day events ignored `ends_on`. | A holiday that is still running was treated as over on its first day. |
| **D32** | Alerts card showed only `auditConflicts` clashes, or "Board is clean". | Real open items — periods needing cover, unassigned weekly cells, students with no class — never surfaced; a resolved clash stayed until the next fetch. |
| **D33** | Dead ternary `c.kind === 'teacher' ? c.who : c.who`. | Room clashes were labelled exactly like teacher clashes. |

### Quick actions, polish, testing (requirements 8–10)

| # | Defect | Why it is wrong |
| --- | --- | --- |
| **D34** | Eight quick actions existed but were never exercised; their subs repeated the misleading counts ("1 unverified", "56 active"). | A decorative button is indistinguishable from a working one until it is clicked. |
| **D35** | Only the today card had a loading skeleton; the KPI tiles, both charts, the progress bar, the audit feed, the alerts and the calendar rendered their empty/zero state while data was still in flight. | First paint showed `0%`, `0`, an empty donut and "Nothing recorded yet." — the loading state was indistinguishable from bad data. |
| **D36** | The mini-stats carried a value and no definition, and no `title`; truncated columns had no `title` fallback either. | A truncated name or a bare "13" had no way to be read in full, and nothing defined what the number counted. |
| **D37** | No automated test covered any dashboard figure. | Nothing prevented a regression of D1–D33. |

---

## 2. Issues fixed

**New pure-logic modules** (all arithmetic left `AdminSection.jsx` and became testable):

* `src/lib/schoolTime.js` — the school's clock and calendar: `dateKeyInZone`, `formatInZone`, `formatTimeInZone`,
  `formatDayMonth`, `formatDateTimeInZone`, `relativeLabel`, `keyWindow`, `weekIndexOfKey`, `isWorkingDayKey`,
  `schoolDayFrom`, `zoneLabel`, `formatCount` (en-GB thousands). Fixes **D15, D19, D23**.
* `src/lib/attendance.js` — `buildRegister`, `classifyAbsence`, `attendanceRates`, `registerHeadline`,
  `registerSlices`, `outTeacherIds`. Fixes **D1, D2, D6, D25**.
* `src/lib/timetableStats.js` — `weeklyTimetable` (A), `dailyCoverage` (B), `prioritiseToday`, `weeklyActivity`,
  `boardStaff`. Fixes **D7–D14, D16, D18, D21, D22, D29**.
* `src/lib/calendar.js` — `normaliseEvent` (accepts `title` **or** `name`, honours `ends_on`), `upcomingEvents`,
  `calendarSummary`, `kindMeta`. Fixes **D30, D31**.

**Data layer** (`src/lib/supabase.js`, `src/lib/pitchStore.js`, `src/hooks/useSchool.jsx`, `src/context/AppContext.jsx`):

* `schoolToday()` derives the date key in `settings.timezone`; demo `listSlots` flags `slot.absent` only for rows
  dated today (**D3**).
* `listAbsences`/`setAbsence` are date-scoped in both modes and write `marked_by`, `register_edited_on` and
  `attendance.absent` / `attendance.restore` audit rows (**D4**).
* `SEED_VERSION` 7 → 8 plus `refreshDemoDay`: seeded (`seeded: true`) rows move to the demonstrated day, while a
  day the office has edited is never re-seeded (**D5**).
* `AUDIT_PREVIEW_LIMIT = 30` is now surfaced to the UI as `auditLimit`, so the cap is disclosed rather than
  displayed as a count (**D22**). `AppContext` exposes `dayName`, `isWorkingDay`, `todayKey`.

**Dashboard** (`src/pages/Admin/AdminSection.jsx`, ~1,420 lines):

* **Attendance card** — headline "2 of 78 staff have a record today · Thu 10 Dec", slices *On leave 1 / Absent 1 /
  Not marked 76*, a rate line "2/78 of staff with a record today", and an explicit statement of what the model
  cannot record: *"The register records absences only — this data model has no present or late marker — so the
  76 staff with no record are reported as not marked, never as present… lateness cannot be reported at all."*
  Zero-record days read **"Attendance not recorded"** (**D1, D2, D6, D25**).
* **Two separate cards** — "Weekly timetable completion" (A: 95%, 2,459 assigned, 133 open, denominator stated as
  *"2,592 periods = 6 working days × each active section's bell schedule. 2,459 assigned + 133 open = 2,592."*,
  plus per-section reconciliation rows and `excludedNote` for any row left out) and "Today · Thursday 10 Dec"
  (B: 401 scheduled of 432 those sections sit, 388 covered, 13 needing cover, 56 classes running across
  16 grades) with a sentence that keeps them apart: *"the two percentages answer different questions and are
  never interchangeable."* Non-working days report `scheduled: 0`, `coveragePct: null` and point at the next
  working day (**D7–D12, D29**).
* **Today card** — mini-stats now read "Periods scheduled 401 / of 432 the sections sit on Thursday",
  "Classes running 56 / 16 grades · 78 staff teaching", "Covered 388 / 1 held by a substitute", "Needing cover
  13 / 13 held by staff out · 0 with no teacher" (**D9**).
* **Two visualisations, one card** — an `AreaLine` of periods placed per weekday (432/432/411/401/386/397) and a
  `BarChart` of privileged changes per calendar date over an explicit rolling window labelled
  *"05 Dec 2026 – 11 Dec 2026 · Kolkata"*, with the honest empty state *"No privileged change was recorded in
  these 7 days — the 2 loaded rows run from 01 Apr 2026 to 01 Apr 2026."* Card sub: *"Two measures that are not
  comparable, each on its own scale"* (**D13, D14, D16**).
* **Preview** — `prioritiseToday` de-duplicates by row id, so the running bell, then the uncovered periods, then
  the rest of the day in time order can never list a period twice; caption *"Showing 6 of 401 periods — the running bell first, then 12 more needing cover, then the
  day in time order"*, button "Show all 401" / "Show less", ordering de-duplicated, rows memoised, each row's bell
  times taken from **its own section's** schedule, live banner *"Zero period (08:00–09:00) is running now"*
  (**D17–D21**).
* **Recent activity** — KPI now "Recent changes 2 / newest 30 rows of the audit log"; rows show a relative label
  ("8mo ago"), the actor's **name** resolved from the teacher/admin/mentor maps, the action, and
  `01 Apr · 13:50 · admin · 11-A Science` timed in the school timezone; footer *"2 rows shown of 2 loaded ·
  2 of them older than the 7-day window the activity chart counts"*; empty state explains how the trail starts
  and links to the full log (**D22–D24**).
* **Labels** — "Recorded out today 2 / of 78 registered · 76 not marked", "Needs cover today 13 / of 401 periods
  scheduled on Thursday", "Teaching staff 78 / plus 3 administrators, counted apart", "Classes & sections 56 /
  16 grades · 0 archived", "Students without a class 1 / signed in, no class code verified", "Student accounts
  5 / 1 still without a class" (**D26–D28**).
* **Alerts** — three open items, each counted from live records and each with a destination: *13 periods need
  cover on Thursday* (with `Thu · P0`-style chips and the first five rows), *133 weekly periods are still
  unassigned* (51 of 56 sections), *1 student account has no class* (named: Gurpreet Singh Sandhu). Clashes are
  reported separately and labelled by kind; a resolved item disappears because the list is derived, not stored
  (**D32, D33**).
* **Calendar** — entries show title, kind and distance in days ("Christmas · Holiday · in 15 days"), dated in the
  school timezone, with a summary line and a useful empty state (**D30, D31**).
* **Quick actions** — all eight verified by clicking them in a mounted DOM and asserting the destination page's
  own marker text; subs now carry real counts (**D34**).
* **Polish** — a skeleton for every chart, list and progress bar while booting, so a loading dashboard never
  reads as a zeroed one; each mini-stat gained a definition line (`title` on all viewports, visible from `sm`);
  truncated columns and the clock column carry `title` fallbacks with the full period label and times; `min-w-0`
  throughout; `formatCount` on every figure so 2,459 never renders as 2459 (**D35, D36**).
* **Charts** (`src/components/ui/charts.jsx`) — `BarChart` gained `unit`, `emptyHint`, per-row `hint` and an
  empty figure; `DonutChart` gained `emptyHint`; `AreaLine` gained `label`, `zeroHint` and per-point `hints`, so
  every series names its unit and an all-zero series says so instead of drawing a flat line.

---

## 3. Files changed

| File | Δ | What changed |
| --- | --- | --- |
| `src/pages/Admin/AdminSection.jsx` | +706 −241 | The dashboard itself: `AdminOverview`, `TodayPreview`, `TodayRow`, `CoverageRow`, `excludedNote`, `greeting(now)`. Design, navigation and section order untouched. |
| `src/lib/pitchStore.js` | +143 −46 | `SEED_VERSION` 8, `buildDemoRegister` (2 dated absences, 1 substitution, 4 notifications), `refreshDemoDay`, `demo_day`, `register_edited_on`, persist-on-day-roll. |
| `src/lib/supabase.js` | +59 −25 | `schoolToday()`, `demoActor()`, date-scoped `listAbsences`/`setAbsence`, `marked_by`, register audit rows (demo **and** live), today-scoped `slot.absent`, `relativeTime` → `relativeLabel`. |
| `src/components/ui/charts.jsx` | +37 −11 | `unit` / `emptyHint` / `hint` / `label` / `zeroHint` on `BarChart`, `DonutChart`, `AreaLine`; screen-reader figure captions carry every value. |
| `src/hooks/useSchool.jsx` | +23 −4 | `AUDIT_PREVIEW_LIMIT = 30` exported as `auditLimit`; `todayKey` from the school timezone. |
| `src/pages/Admin/SubstituteTab.jsx` | +17 −6 | Register dated by `todayKey`; copy states what the register can and cannot say. |
| `src/context/AppContext.jsx` | +14 −3 | Exposes `dayName`, `isWorkingDay`, `todayKey`; `seedSimClock` via `schoolDayFrom`. |
| `vite.config.js` | +10 −2 | `server.allowedHosts: ['.e2b.app']` so the dev server can be previewed through the sandbox host. |
| `README.md` | +4 −0 | Documents the dashboard-arithmetic modules and the two new harnesses. |
| **new** `src/lib/schoolTime.js` | 216 | School clock, timezone formatting, date keys, relative labels, `formatCount`. |
| **new** `src/lib/timetableStats.js` | 397 | Weekly completion (A), daily coverage (B), preview ordering, activity aggregation, board staff. |
| **new** `src/lib/attendance.js` | 232 | Register states, classification, rates, headline, slices. |
| **new** `src/lib/calendar.js` | 81 | Event normalisation, upcoming window, summary. |
| **new** `scripts/dashboard-integrity.mjs` | 382 | 101 rule checks over the pure modules and the demo seed. |
| **new** `scripts/dashboard-render.mjs` | 533 | 95 checks with the real app mounted in jsdom across 11 data scenarios. |

---

## 4. Calculation rules used

**A. Weekly timetable completion** — *the whole master timetable.*
`expected = Σ over active sections (configured working days × that section's own bell-schedule length)` = 2,592
(6 days × 56 sections' schedules). `assigned` counts a row only if its section is active, its day is a configured
working day, and its period exists in that section's bell schedule. Duplicates, out-of-range periods,
non-working-day rows and unknown/archived sections go to `excluded` and are reported in words by `excludedNote` —
never into progress. `pct = round(assigned / expected × 100)` = **95%** (94.87); `pct` is `null`, not `0`, when
`expected` is 0. `reconciles` asserts `assigned + unassigned === expected` and the dashboard prints that equation.

**B. Today's coverage** — *only the day the school is on.*
`scheduled` = rows whose `day` is today's school weekday (401 on Thursday). `covered` = a row held by a teacher
who is **not recorded out**, or by an assigned substitute (388, of which 1 is a substitution). `needsCover =
uncovered (teacher recorded out, no substitute) + unstaffed (no teacher at all)` = 13 + 0. `coveragePct =
covered / scheduled` = **97%**. `completionPct = scheduled / expectedToday` (401 of 432) is reported **separately**
from `coveragePct`: the first says how much of Thursday is on the board, the second says how much of what is on
the board is staffed. `classesRunning` counts distinct **sections** (56) and reports the grade count (16) beside
it. On a non-working day: `isWorkingDay: false`, `scheduled: 0`, `coveragePct: null` — never 100%. **A and B are
never added, averaged or interchanged.**

**Attendance** — denominators are always named.
`registered` = 78 teaching staff (administrators counted apart). `recorded` = rows in `teacher_absences` for
today's date key = 2. `notMarked = registered − recorded` = 76. `recordedPct / outPct / notMarkedPct` divide by
`registered`; `presentPctOfRecorded` divides by `recorded` and is only shown when the model could support it.
Every rate is `null` when its denominator is 0. Counts always sum to `registered` (`checkSum`, `reconciles`).
**Unmarked is never present.** *On leave* is derived from the reason text and labelled as derived; *late* is not
reported at all, because no column stores it. Absence rows for a teacher who is no longer registered are listed
under `unmatched`, not silently dropped.

**Activity** — two measures, two ranges.
`bells` = timetable rows per weekday of the working week (a standing snapshot of the board, not of a week in
time). `changes` = audit rows per **calendar date** bucketed with `dateKeyInZone(at, settings.timezone)` over an
explicit rolling `keyWindow` of 7 days; the window's first and last dates and the timezone label are printed, the
fetch cap is disclosed via `auditTruncated`, and rows outside the window are counted in `changesOutsideWindow`
rather than dropped.

**Dates and numbers** — all date comparison is on `YYYY-MM-DD` keys; instants are bucketed in the school timezone
(verified: 19:00 UTC is 11 Dec in `Asia/Kolkata` but 10 Dec in `America/New_York`); relative labels keep their
future sign and step d → w → mo → y; counts render through `formatCount` (en-GB thousands); the zero period is
written "Zero period" in prose because its own label is `0`.

---

## 5. Tests performed

```bash
node scripts/dashboard-integrity.mjs                                  # 101 checks, no browser needed
npm install --no-save jsdom esbuild && node scripts/dashboard-render.mjs   # 95 checks, real app in a DOM
npx vite build
```

**`scripts/dashboard-integrity.mjs` — PASSED · 101 checks**, seven sections: weekly completion; today's coverage;
preview ordering and counts; attendance states; activity timestamps and timezones; calendar and alerts; demo seed
coherence. It recomputes every figure from the raw seed (`/tmp`-free, reads `src/lib/*` and `pitchStore` directly)
and asserts the reconciliations, including `2459 of 2592 (95%), 133 open, Mon 432 · Tue 432 · Wed 411 · Thu 401 ·
Fri 386 · Sat 397`; `401 scheduled on Thursday: 388 covered (97%), 1 by a substitute, 13 needing cover, 56 classes
running`; `demo register: 1 on leave, 1 absent, 76 not marked of 78`; and ordering 1,800 synthetic rows in ~3 ms.

**`scripts/dashboard-render.mjs` — PASSED · 95 checks**, bundling the real app with esbuild and mounting `/admin`
in jsdom as the signed-in principal, then walking ten data scenarios:

| § | Scenario | Asserted |
| --- | --- | --- |
| 0 | Signed-in principal | Page renders; header names the session, real weekday and date; navigation and identity intact. |
| 1 | Existing demo data | Every KPI against its source records; weekly card states its denominator; `assigned + open` reconciles on screen; today's card separates its measure; classes running counts sections; register reads 2 of 78 with 76 not marked; no unmarked teacher called present; leave told apart from absence; register dated; staff and admins counted apart; audit feed says how many rows it holds; no activity invented for the window; bells chart matches the board; 3 open alerts each backed by a count; calendar entry shows title, kind, distance; preview states how much it shows; 6 rows before widening → "Show all 401" → 401 unique rows → collapse back to 6. |
| 2 | Quick actions | All **8** clicked end-to-end, each landing on a page identified by its own marker: Build timetable ("Click any cell to assign or edit"), Substitute desk ("Staff register"), Workload analytics ("Period load per teacher"), Class codes ("Codes are stored as bcrypt hashes"), Student directory ("Students authenticate with these addresses"), Print reports ("One class per A4 landscape sheet"), Sections ("A section is the join between a grade"), School settings ("Working days, bell gaps and the school's identity"). |
| 3 | Zero attendance records | "Attendance not recorded"; 0 of 78 recorded; 78 not marked; no one called present. |
| 4 | Some absent, rest unmarked | 5 absent / 73 not marked; sums to 78; uncovered periods match. |
| 5 | Every teacher out | 78 of 78 recorded; coverage drops to the substitute-held rows only. |
| 6 | Approved leave | Leave classified apart from absence and labelled as derived from the reason text. |
| 7 | Empty activity log | Honest empty state; window disclosed; nothing invented. |
| 8 | Fully completed timetable | 100% weekly, 133 → 0 open; **exactly one alert left** (the unverified student), and no timetable alert survives. |
| 9 | Partially completed timetable | Completion never passes 100%; the alert names the open periods; today's numbers shrink with the board. |
| 10 | Restored demo school | A reset restores the seeded register on the demonstrated day and the whole board; KPIs reconcile again. |

`DUMP=1 node scripts/dashboard-render.mjs` prints the rendered text of every card verbatim — that output is the
source of the quoted strings in this report.

---

## 6. Remaining limitations

1. **No present / late / leave table exists.** Neither Postgres (`supabase/schema.sql`, migrations 0001–0010) nor
   the demo store models attendance beyond `teacher_absences {teacher_id, on_date, reason, marked_by}`. Per the
   brief, no records were invented: the dashboard reports *recorded out*, *on leave* (derived from reason text and
   labelled as derived) and *not marked*, and states in prose that lateness cannot be reported. Supporting real
   presence needs a new table — a schema change, deliberately out of scope.
2. **No browser in this sandbox.** `google-chrome`/`chromium` are absent and no Playwright cache exists, so the
   existing CDP harnesses (`verify`, `shot`, `audit-app`, `responsive-audit`, `contrast-audit`, `glass-audit`,
   `viewport-audit`, `capture`) could not run. Requirement 9's visual and responsive checks are therefore
   **inspection-based**: breakpoint classes, fixed-width truncating columns with `title` fallbacks, `min-w-0`,
   44px targets and skeleton/empty states were verified in the markup and in the mounted DOM, not at real
   viewports. Run `node scripts/responsive-audit.mjs` against a Chrome on `:9222` to confirm at 360/768/1024/1440.
3. **No test runner is configured** (`package.json` has only `dev`/`build`/`preview`), so requirement 10 is met
   with two node harnesses plus the production build rather than `npm test`. `jsdom` and `esbuild` are installed
   with `--no-save` and are not dependencies; the render harness exits with a clear instruction if they are
   missing.
4. **The audit feed is capped** at the newest 30 rows (`AUDIT_PREVIEW_LIMIT`). The dashboard discloses the cap and
   counts rows older than the activity window, but a school with heavy audit traffic should page the log rather
   than widen the cap.
5. **The seeded calendar is minimal** (Diwali 2026-11-01, Christmas 2026-12-25), so only one upcoming entry
   renders on the demonstrated day; multi-day events and `name`-only rows are handled in `calendar.js` and unit
   checked, but are not exercised by the seed.
6. **`vite.config.js` now allows `.e2b.app` hosts** so the dev server can be previewed in this environment. Remove
   that entry if the project should not accept sandbox preview hosts.
7. **Two charts still share one card.** They are separate visualisations with separate scales, labels, units and
   tooltips, and the card says the measures are not comparable — but a reader who wants them on independent axes
   in a single plot would need a dual-scale chart component, which was deliberately not added.
