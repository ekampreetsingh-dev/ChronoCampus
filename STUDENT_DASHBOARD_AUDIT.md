# Student dashboard audit — `/student`

**Branch** `arena/58e02afc-chronocampus` · **Base** `cfd9f6d` · **Date** 10 Dec 2026
**Scope** accuracy of the live period and the clock, the weekly figures, today's timetable, homework, the
class and enrolment record, notifications, and student-only data; plus navigation and narrow-screen
behaviour. Not a rebuild: the Liquid Glass surfaces, the shell, the navigation, the typography, the board
component and every existing feature were kept, and the same clock service the teacher and admin portals
use now drives this one.

**Verification**
`node scripts/student-render.mjs` → **PASSED · 546 checks** (the real React portal mounted in a DOM, signed
in as one student, 15 sections including 11 staged data scenarios, a real class change and a restore).
515 of those are round 1; **§7 below is round 2**, which added 31.
`node scripts/teacher-render.mjs` → **PASSED · 243 checks**, `node scripts/dashboard-integrity.mjs` →
**PASSED · 101 checks**, `node scripts/dashboard-render.mjs` → **PASSED · 95 checks** — all re-run, because
`primitives.jsx`, `charts.jsx`, `useSchool.jsx` and `supabase.js` are shared with those portals.
`npx vite build` → clean.

Every figure below is read from the seeded demo school with the clock pinned to **Thursday 10 Dec 2026,
10:30 Asia/Kolkata** — a real instant, not a simulated one, so the day is genuinely in session — signed in
as **stu-01 Gurpreet Singh Sandhu** (`gurpreet.sandhu@student.chronocampus.edu.in`, admission `CC-2024-1187`),
who starts with **no enrolment at all** and is seated in **11-A Science** with the school's own code
`SCI11A-2026-K7Q`. That class: 30 published periods across Monday–Saturday, 5 a day, P0–P4 08:00–11:40 on
`bell-senior`; **14 of the 30 carry a homework note**; **0 cover records**; class teacher `tch-01`
Dr. Neelam Kaur (Physics), home room 1110; one unread notice (`ntf-4`, *Homework published for 11-A Science*,
scoped to that class and quoting a note really on its board — see §7.1 R2-5).
At 10:30 the class is in **P3 10:20–11:00** with **P4 Physical Education at 11:00** still to come.

---

## 1. Issues identified

Line references are to `src/pages/StudentPortal.jsx`, `src/hooks/useSchool.jsx` and `src/lib/supabase.js`
as committed at the base of this branch.

### The live period and the clock (requirement 1)

| # | Defect (as committed) | Why it is wrong |
| --- | --- | --- |
| **S1** | `StudentOverview` built today with `classSlots.filter((s) => s.day === todayName)`, and `AppContext.todayName = DAYS[Math.min(dayIndex(now), DAYS.length - 1)]`. | The clamp turns a non-working day into the last configured one, so on a **Sunday** every student page read **Saturday**: the `Today` statistic showed `5` with the sub-label `Saturday`, and "Rest of Saturday" listed five periods that were never going to be held. |
| **S2** | `LiveHero` decided whether the school was open with `isSchoolDay(now)`. | That helper tests the **weekday only**. Published holidays were invisible, so on **Friday 25 Dec 2026 (Christmas)** the hero announced a running period, counted down to its bell and printed a homework note for a day the school is shut. The "campus is shut" card could only ever appear on a Sunday. |
| **S3** | `const current = livePeriod >= 0 ? today.find((s) => Number(s.period) === livePeriod) : null`, with `livePeriod = currentPeriodIndex(now, periods)`. | A board **period number** compared with an **index into the bell array**. They coincide only while a class numbers its periods `0…n−1` with no gaps; a class numbered from 1, or a board with a free period, put the live marker on the wrong row — and `periodAt(livePeriod, periods)` then printed that row's bell times beside another subject. |
| **S4** | `const upcoming = today.filter((s) => Number(s.period) > livePeriod)` … `const rest = current ? upcoming : today.slice(1)`. | Outside school hours `currentPeriodIndex` returns **−1**, so every row satisfied `> -1`, `current` was null, and `today.slice(1)` **dropped the day's first period** while listing the four already-held periods as "still to come". After the last bell the dashboard told a student they had four periods left today. |
| **S5** | `const next = current ? upcoming[0] : today[0]`. | With no running period, "Up next" named **Zero period · 08:00** — the day's *first* row — with no date and no indication the day had ended. The same expression happens to be correct before the first bell, which is why it survived. |
| **S6** | `value={Math.round(progress * 100)}` against `sub={… Math.max(1, Math.round((1 - progress) * (toMinutes(pEnd) - toMinutes(pStart)))) + ' minutes left'}`. | Two different expressions for one fact: a period that had just started read **0%** beside **"40 minutes left"**, one about to end read **99%** beside **"1 minutes left"**, and neither number carried its total, so a student could not check either. `Math.max(1, …)` also refused to say "finished". |
| **S7** | `pStart`/`pEnd` came from `periodAt(livePeriod, periods)` — the bell **definition**. | The bar timed the schedule's default window, not the row the student is sitting in. When the office moves a period, the countdown kept running against the old window and disagreed with the board above it. |
| **S8** | `{interlude || 'Between periods'}` + "Nothing is ringing right now." | `currentInterlude` names a gap only on a schedule that has breaks. On the senior bell (no break) **every** gap read identically — before school, between two periods, after school, a weekly off — and the left card gave no next-bell time at all. |
| **S9** | `current.is_substitution`, `s.is_substitution` in "Rest of today", and the board drawer's "A substitute is holding this period" all read flags off the slot row. | No substitution record was ever loaded for a student (**S47**), so those branches were dead: a covered period named the teacher who was out, gave no covering teacher, no reason and no room change, and a period the office **cancelled** was announced as live. |
| **S10** | The clock was printed bare: `{now}` in the header, no timezone, no state label. | Outside configured hours the demo clock runs a **labelled simulated day** (0.5 simulated minutes per second, seeded at the first bell) so the rail is always demoable. `/teacher` and `/admin` said `· simulated`; the student portal did not, so a countdown a student watched after school looked like the real thing. |

### Weekly period statistics (requirement 2)

| # | Defect (as committed) | Why it is wrong |
| --- | --- | --- |
| **S11** | `<Stat label="Periods this week" value={classSlots.length} …>` | The length of the loaded array, not a week. It counted rows published against a weekday the school does not run, changed meaning if the office published a second row for one bell, and had no denominator, no day range and no basis in words. |
| **S12** | `sub={`${Math.round((withHomework / Math.max(1, classSlots.length)) * 100)}% of your week`}` | A percentage whose denominator was the same array length, printed with no basis ("of your week" — which week, of how many periods?). `Math.max(1, …)` turned an **empty board** into `0%` instead of "no periods published". |
| **S13** | `withHomework = classSlots.filter((s) => s.homework_note).length` | One flat count. It did not separate notes on periods **already held** from notes on periods **still to come**, which is the only distinction the records support and the only one a student can act on. |
| **S14** | `<Stat label="Substituted" value={classSlots.filter((s) => s.is_substitution).length} sub="teachers changed">` | Counted **slots** and called them **teachers**; ignored cancellations entirely; and because no cover record was loaded it was permanently `0` — a week with three covers read as a week with none. |
| **S15** | No expected-versus-published figure anywhere. | A published holiday was never subtracted, so a Christmas week claimed the same 30 periods as any other and the student could not see the five they lose. `holidays` were loaded into the app context and no student page read them. |
| **S16** | Nothing reconciled. | `held + running + still to come` was never compared with the day's published rows, so a cancelled period made today's numbers add up to the wrong total with nothing on screen saying so. |
| **S17** | `<Stat label="Today" value={today.length} sub={todayName}>` | The board's row count for a clamped weekday (S1), with no split of what had been held, what was running and what was left, and no date. |
| **S18** | No class-time figure. | Every row's window is on the board, so the minutes a student spends in class each week are derivable — and were not reported anywhere, while the page claimed to summarise the week. |
| **S19** | No `Stat` was actionable, and zero states were numeric. | The `Stat` primitive had no `to`/`onClick`, so a figure could not be opened at the rows behind it; a week with no cover printed `0` and `%`-style blanks rather than words such as "no cover recorded". |

### Today's timetable (requirement 3)

| # | Defect (as committed) | Why it is wrong |
| --- | --- | --- |
| **S20** | `<TimetableBoard liveDay={todayName} livePeriod={currentPeriodIndex(now, periods)} …>` | The clamped weekday (S1) and an index passed where the board wants a period number (S3): the live marker could land on the wrong day *and* the wrong row, or on a day the school does not run. |
| **S21** | Cells carried no window of their own. | Nothing in a cell told the student "P4 · 11:00–11:40 · 40 minutes"; the times existed only in the bell array the board was handed, so a row the office had moved showed the default bell and a student could not see the length of a period at all. |
| **S22** | Drawer sub: `` `${peek.day} · ${start}–${end}` `` | A weekday with **no date**: a Thursday P2 and a Friday P2 were indistinguishable, and nothing said whether the period had already been held — the one thing that decides whether the note is work to do or work already covered in class. |
| **S23** | Drawer title: `periodAt(Number(peek.period), periods).label`. | The same period-number-versus-index confusion, in the heading of the dialog that is supposed to identify the row. |
| **S24** | No summary of the board: no day strip, no per-day counts, no total. | A student could not tell a complete board (30 periods across 6 school days) from a partially published one, and could not see that Saturday runs 5 periods too. |
| **S25** | Empty board: `emptyTitle="No periods on your board yet"` with a hint about the office, and no action. | A student seated in the wrong class — or in a class the office has not published to — had no route from the board or the hero to the class-code sheet, which is the only control that can fix it. |
| **S26** | The legend listed up to ten subject chips with no counts. | "Subjects on your board" gave no way to check the chips against the rows, and silently truncated an eleventh subject with nothing saying so. |

### Homework (requirement 4)

| # | Defect (as committed) | Why it is wrong |
| --- | --- | --- |
| **S27** | Header: `sub="Everything your teachers have published for this week's periods"` beside a chip reading `14 published`. | The school keeps **no homework table** — a note is one column, `timetable_slots.homework_note`, on a timetable row. There is no due date, no submission and no completion to record, so "published" reads as "14 pieces of homework are due" and nothing on the page said what the record actually is. |
| **S28** | Rows were dated with `s.day.slice(0, 3)` only. | No date, no week: a student opening the page on Monday saw "Thu" for a row that had already happened and could not tell which Thursday, or whether the period was still to come. |
| **S29** | `.sort((a, b) => DAYS_INDEX(a) - DAYS_INDEX(b) || …)` with `const DAYS_INDEX` declared **27 lines later**, and `DAY_ORDER.indexOf(s.day)`. | Declaration-after-use in a module-level `const`, and `indexOf` returns **−1** for any weekday outside Monday–Saturday — which sorts those notes **above Monday** instead of last. |
| **S30** | `periodAt(Number(s.period), periods).label` on every row. | The index/number confusion again: the time printed beside a note could belong to a different period. |
| **S31** | No status of any kind. | The page could not say whether the period carrying a note had been **held**, was **running**, or was **still to come** — the only status the records support, and the one a student needs to read a list of fourteen notes. |
| **S32** | `withNotes.length` counted over the whole loaded array, and per-subject cards said `3 notes this week`. | It included rows on weekdays the school does not run, and no per-subject count was ever summed against the board, so a dropped or duplicated row was invisible. |

### Class, enrolment and the academic record (requirement 5)

| # | Defect (as committed) | Why it is wrong |
| --- | --- | --- |
| **S33** | `['Periods / week', classSlots.length]` on the Academic page and `` `${classSlots.length} periods a week` `` on the Profile. | The loaded array length presented as a fact about the student's standing — the same figure as S11, in two more places, with no schedule, no days and no denominator. |
| **S34** | `new Date(e.enrolled_at).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })`. | Formatted in the **browser's** timezone, not the school's, and with the day dropped: an enrolment written late on 31 December IST reads "Dec 2026" to the office and "Jan 2027" to a student travelling west. Every other date in the app goes through `lib/schoolTime.js`. |
| **S35** | `{e.session_name}` read straight off the enrolment row. | In live mode that column is not on the row — it comes from a join — so the record printed **`undefined · Dec 2026`**. Demo mode happened to carry it, which is why nobody saw it. |
| **S36** | `['Session', activeSession?.name]` and `sessions.map(…)` for "Sessions on record". | `useSchool` loads sessions **for admins only**, so for every student `sessions` was `[]` and `activeSession` was `null`: the page printed an empty `Session` row and **"No sessions configured."** — in a school that has three. The session a student belongs to is on their own enrolment record, which was already loaded. |
| **S37** | No class facts anywhere. | Grade, stream, home room, the class teacher and their subject, the bell schedule the class runs, its first and last bell, periods per day and days on the board were all absent from every student page, though each one is on the `class_sections` / `bell_schedules` rows the student is allowed to read. A student could not see what their own school day looks like. |
| **S38** | Enrolment history: `<Chip>{e.enrollment_status}</Chip>` and nothing else. | The raw column value ("active", "superseded") as the whole explanation, with no provenance although the row carries it — who seated the student, when, from which enrolment (`promoted_from_enrollment_id`) — and no date beyond month and year (S34). |
| **S39** | `Change class` opened a sheet titled **"Promote / Change Class"** with the sub *"Enter the code for your new class…"*, submitting **"Update my class"**, toasting *"Timetable unlocked for 11-A Science"*. | The copy read as a self-service setting, while the action writes a real `student_enrollments` row, supersedes the active one, moves the ChronoConnect group membership and files an audit entry under the student's own id. Nothing said the move is recorded and visible to the office; "unlocked" described the class as content behind a paywall. |
| **S40** | Profile "Your week": `acc[s.subject] = (acc[s.subject] || 0) + 1` … `{count} pds`. | Per-subject counts with no denominator and no sum check against the board, so a dropped row was invisible and a student could not tell "3 pds" out of what. |
| **S41** | The gate card ended with *"The verification sheet is open above."* | It described the furniture instead of the situation: nothing told the student that **no timetable, no homework and no class group exist for them yet**, and that only the office's code can change that. (The rate limit the same card promises — five wrong attempts, ten minutes — *is* real: `class_code_attempts` in `0002_security_functions.sql:288`, `verification_attempts` in demo mode.) |

### Notifications (requirement 6)

| # | Defect (as committed) | Why it is wrong |
| --- | --- | --- |
| **S42** | No student page read `notifications` at all. | The school had already sent this student one notice (*Homework updated for 11-A Science*, kind `homework`, link `/student/homework`) and the only place it appeared was the bell in the navbar. The dashboard — the page a student opens first — never mentioned that the office or a teacher had published anything. |
| **S43** | The notice's own destination showed no notices. | Following the bell to `/student/homework` landed on a list of notes with no timestamp and no notice, so a student could not tell **which** update the notice meant, when it was sent, or whether the list they were reading was the state the notice described. |

### Student data privacy (requirement 7)

| # | Defect (as committed) | Why it is wrong |
| --- | --- | --- |
| **S44** | `useSchool`: `isTeacher ? db.mySlots(profile) : db.listSlots()`. | A signed-in student's client was handed **every class's board in the school** — 2,459 rows across 56 sections in the demo seed, 2,429 of them another class's — and the pages then filtered it down to one. Over-fetching is the defect even when nothing is rendered: the rows sit in memory, in the React tree and in any error dump. |
| **S45** | The "scoped" fallback: `db.listSlots(mySection ? { class_section: mySection } : {})`. | An empty filter is **no filter**. A student sitting at the class-code gate — which is exactly where the seeded demo student starts — was shown nothing and handed the whole school's timetable. |
| **S46** | `isAdmin || role === 'student' ? db.teachers() : …`. | The full staff directory: **78 rows, each with an email address and a phone number**. Only the search palette filtered it, at the point of use; the unfiltered list was in the client the whole time. |
| **S47** | `isTeacher ? db.listSubstitutions({ substituteId: profile?.id }) : Promise.resolve([])`. | The one read a student's board genuinely needs — the cover records written against **their own class** — was never made. Hence S9: no covering teacher, no reason, no room change, and cancelled periods announced as live. |
| **S48** | `StudentLayout` ran `useSchool()` **and** `useMyClass()`, a second hook loading the same class's rows on its own subscription. | The same board fetched twice per reload, held in two places that could disagree for the length of a load, and a second source of truth for "today's periods" that the statistics and the board did not share. |
| **S49** | Demo `verifyClassCode` wrote the enrolment and mirrored the profile, but not the ChronoConnect `group_members` move that the office's own promotion path (`enrollInDemo`) performs. | A student who verified a code was seated in the class and still **outside its class group**: two paths writing the same fact, one of them incomplete. (The live RPC has the same gap — see §6.) |

### Navigation, functionality and narrow screens (requirement 8)

| # | Defect (as committed) | Why it is wrong |
| --- | --- | --- |
| **S50** | `Card` headings are `class="display … truncate"` with no `title`. | A long class name, subject or card title is cut at narrow widths and at larger zoom, and the full text was unreachable by mouse, keyboard **and** screen reader — the value simply did not exist in the DOM. |
| **S51** | `Stat` rendered a `<div>`: no `to`, no `onClick`. | Four summary figures with no route to the rows behind them, and nothing focusable — a keyboard user could not get from "With homework set 14" to the fourteen notes. |
| **S52** | The hero's chips and cells — next-up subject, day-strip subject, time, teacher, the "Rest of today" rows — carried no `title`; `ProgressBar` printed a percentage with no basis. | Truncated teacher and subject names were unreachable (S50 in the hero rather than a card), and the progress bar's `25%` had no `title` explaining what was measured against what. |
| **S53** | The board renders twice below `lg` — a desktop grid and a phone agenda — with the same `button.period` markup. | Not a visual defect but a counting one: any consumer (or test) reading `button.period` sees **10 cells for a 5-period day**. Only the distinct `aria-label` set is the day; the audit harness now counts it that way, and the cells had to be given labels that carry the weekday and the bell window to make that possible. |

---

## 2. Issues fixed

### One clock, one board, one week — computed once and shared (S1–S10, S16, S20, S48)

`src/lib/studentStats.js` is new: the student figure layer, pure over the records, in the shape of
`teacherStats.js`. `StudentLayout` now computes **one** `dayPlan()` from `schoolClock.js`, **one**
`studentWeek()`, **one** `studentDay()`, **one** `nextClassPeriod()` and **one** `homeworkList()`, and hands
the same objects to the hero, the four statistics, the board, the homework page, the academic record and the
profile through `StudentCtx`. No page derives its own "now" any more, which is what let four screens hold four
ideas of today.

* `plan.runs` is false on a weekly off, a published holiday and an unpublished schedule alike, so a closed day
  names **no** live period and **no** period "up next" anywhere on the dashboard (S1, S2, S8). Sunday reads
  Sunday, with its own date; Christmas reads *Christmas Day · no periods*.
* Rows are matched by **period number** and timed by `slotWindow(row)` — that row's own class schedule — so a
  senior P4 is 11:00–11:40 and never the school-wide 11:20–12:00 (S3, S7, S20, S23, S30).
* The header chip comes from one function, `clockChip(plan, day, facts)`, which returns exactly one sentence
  for the one state the clock is in — `P3 now · Mathematics` while a period of this class runs;
  `A period was cancelled` when the office cancelled the row the clock is inside; `Before the first bell ·
  08:00`; `Break · next P4 at 11:00` on a schedule that has one, otherwise `Between periods · next P4 at
  11:00`; `P4 is ringing · nothing published for 11-A Science` when a school-wide bell rings for a period this
  class does not have; `Day finished · last bell 11:40`; `Sunday · not a school day`; `Christmas Day · no
  periods`; `No bell schedule`. Four contradiction pairs the old code could print at once — "between periods"
  beside "last period of the day", a running period beside a cancelled one — are asserted impossible (§2).
* The progress bar and its sentence are one arithmetic: `studentDay()` returns `live.elapsedMinutes`,
  `live.remainingMinutes` and `live.durationMinutes` from the same window, the bar is
  `elapsed ÷ duration`, and the bar's `title` prints the equation —
  *"P3 runs 10:20–11:00 — 40 minutes. 10 elapsed + 30 left = 40, and the bar shows 25% of the same window."*
  A finished period says so instead of `1 minutes left`, and the card prints the definition behind it:
  *"Elapsed and remaining are both taken from that one window, so the bar and the minutes cannot disagree."* (S6)
* "Up next" is `nextClassPeriod()`: the next period **of that class**, with its date when it falls on another
  day (`Tuesday Zero period at 08:00 · in 20 h 55 m`), and `null` — never the day's first row — when the class
  has nothing left (S4, S5). "Rest of Thursday" is `day.upcoming`, so it holds the one period still to come and
  never repeats the running one or lists a completed period (S4).
* The clock is printed with its timezone and its nature: `10:30 Asia/Kolkata` when the day is real,
  `· simulated` when the demo clock is running a labelled simulated day (S10).
* `useMyClass()` is gone; `useSchool()` is the only reader, and the same rows feed every page (S48).

### Covers and cancellations reach the student's board (S9, S14, S47)

`useSchool` now loads `db.listSubstitutions({ classSection: mySection })` for a student (S47), and
`studentStats` joins those records to the board rows with `coverRecordFor` / `cancelledRecordFor`:

* a covered period names the substitute **and** the teacher they cover, the reason the office gave, the room
  and the bell, on the live card, in the board cell (`data-sub`) and in the drawer;
* a cancelled period is **not** announced as live — it is listed under the day's cancellations with its window
  and reason, and the day's totals drop by one;
* the weekly figure is `Covered by a substitute` counting **cover records**, sub-labelled
  `1 teacher covering` (never "teachers changed"), with the tooltip naming them —
  *"1 period has a cover record from the office: Thursday P3 (Rajinder Singh Bedi → Vikram Malhotra)."* — and a
  cancellation counted separately (`1 cancelled this week`) rather than folded into the cover count. With no
  record at all it reads *"The office has written no cover record against your class this week, so no period is
  counted as substituted."* / *"Nothing on your board has been cancelled this week."*;
* today's total is **unchanged** by a cover — the period is still held — and the week card marks the day
  (`Thursday 10 Dec: 5 periods published, 1 covered`) while the day row keeps counting the row as published.
  A cover is not a cancellation, and a cancellation is not a cover (S9, S14).

### Weekly statistics, each with its denominator (S11–S19)

| Statistic | Value | Supporting line | Tooltip (printed definition) | Opens |
| --- | --- | --- | --- | --- |
| `Periods this week` | `30` | `6 school days · 5–5 a day` | *"Periods this week = the 30 rows the office published against Monday, Tuesday, … for your class. It is the standing weekly board, not a count of days that have already passed."* + *"Every published row sits on a day this school runs."* + the holiday equation | `/student/timetable` |
| `Today · Thu` | `5` | `P3 now · 1 to come` | the day's own sentence + `3 held + 1 running + 1 to come = 5.` | `/student/timetable` |
| `With homework set` | `14` | `47% of 30 periods` | *"14 of your 30 board periods carry a published note (47%). This school records no due date, no submission and no completion, so 'with homework' means a teacher published a note against that period and nothing more."* + `9 held · 4 still to come` | `/student/homework` |
| `Covered by a substitute` | `0` | `no cover recorded` | *"No period of yours has a cover record this week."* + the cancellation sentence | `/student/timetable` |

* A row published against a weekday the school does not run is reported as **off the board** and excluded from
  every total: *"N published rows sit on Sunday, which this school does not run, so they are excluded from
  every total on this page."* (S11)
* The holiday adjustment is printed as an equation, `Expected to be held 30 = 30 published − 0 on a holiday`;
  in the Christmas week the same card reads `25 = 30 − 5 on 25 Dec (Christmas Day)` (S15).
* Today reconciles on the card and in the data: `held + running + still to come = scheduled`, with
  cancellations named separately (S16, S17).
* Class time is the sum of the bells: `durationLabel(day.minutesHeld)` today and `week.minutesScheduled` for the
  week, recomputed row by row from each row's own window (S18).
* `Stat` now takes `to`/`onClick` and renders a link; every figure opens the page that proves it, and every
  zero is worded (`no cover recorded`, `no periods published`) instead of `0%` (S12, S19).
* No figure renders `NaN` or `undefined`; percentages are `null` when there is no denominator (S12).

### Today's timetable (S20–S26)

* The board is `TimetableBoard mode="class"` fed `plan.dayName` and the **period number** of the running row,
  so exactly one cell carries `data-now`, on the day the school is actually on (S20).
* Every cell carries its own window and duration from `slotWindow(row)`; the harness asserts 30 distinct cells
  for 11-A, each labelled with its weekday, its bell window and its holder (S21, S53).
* `liveDay` is `plan.dayName` **only when `plan.runs`**, and `livePeriod` is the running row's own period
  number (`-1` when nothing runs), so exactly one cell carries `data-now` — and none on a closed day, where an
  `Alert` explains that the board below is the standing week and nothing is held today (S20).
* A day strip runs under the board — six cards, one per school day, each with its date, its period count, its
  holiday and its homework count, and a tooltip `Thursday 10 Dec: 5 published, 0 cancelled, 0 covered, 3 with
  homework` — above the summary line `30 periods published across 6 school days` (S24).
* Each legend chip now carries its count in a `title` — `Chemistry` → *"5 periods a week"*, `Maths` →
  *"6 periods a week"* — and the eight subjects sum to the board's 30 (S26).
* The drawer is titled `Mathematics · P3` and subtitled **`Thursday 10 Dec · 10:20–11:00`** — a date, not a
  bare weekday — with `Period  P3 · 10:20–11:00 (40 minutes)`, `Date this week  Thursday 10 Dec`, a
  **Substituted** / **Cancelled** / **Untimed** chip when the row is one of those, and the **Homework & topic**
  well beneath (S22, S23).
* An empty board and an empty hero both explain themselves and offer a way out: the hero's empty state is
  `No periods published for your class` with the action **Open my timetable**, the day card explains that the
  school is open but nothing was published to this class and how many periods the rest of the week holds, and
  the timetable page's empty board says the office has verified the class but published nothing to it — with
  **Change class** still in the header (S25).

### Homework: only what the records support (S27–S32)

`homeworkList()` returns the notes the board really carries, each with its **date** (`weekIndexOf` against the
school's own week), its window, its status in clock vocabulary — `held`, `running`, `later today`,
`later this week`, `earlier this week` — and nothing else. The page says plainly:

> *"14 periods on your board carry a published note. The school records no due date and no submission, so none
> of them can be overdue or complete — the only status shown is whether that period has happened yet this
> week."*

* Notes stay grouped by subject, and every group now says where its notes sit in the week —
  `Mathematics — 6 notes this week · 4 held, 2 to come` — above a header line that reconciles the whole list
  against the dashboard: *"9 periods already held · 0 later today · 1 running now · 4 later this week. The
  dashboard's 'With homework set' counts the same 14 periods of 30."* The 14 notes sum to the week's 30
  periods and the eight subject groups sum to 14 (S13, S31, S32).
* An `Alert` at the top states what the list can and cannot tell a student: *"A teacher publishes one note
  against one period of your standing weekly board, and that note is the whole record. The school stores no due
  date, no submission and no completion for homework, so nothing here can be overdue, submitted or marked
  done — the only status shown is whether that period has been held yet this week."* (S27)
* Ordering is `sortChronologically` from `schoolClock.js` — no local `DAYS_INDEX`, no `−1` for an unexpected
  weekday (S29).
* Every row is dated with `formatKey`, in the school's timezone (S28).
* The homework page now carries the notices published to the class — **"Published by your teachers"** — with
  their real timestamps, absolute and relative, and the notice's own link lands here (S42, S43).

### Class, enrolment and the academic record (S33–S41)

* `enrolmentFacts()` reads the student's **own** enrolment rows and resolves the session name from the row or,
  in live mode where the column comes from a join, from the sessions list — so `Session` shows `2026–27` in both
  modes and never `undefined` (S35). "Sessions on your record" is now derived from those rows, not from the
  office's session table a student is not sent, so the page no longer claims **"No sessions configured."** (S36).
* Every date goes through `lib/schoolTime.js` in the school's own timezone: the record reads
  `2026–27 · enrolled Dec 2026` with the full `10 Dec 2026, 4:20 pm Asia/Kolkata` in its tooltip (S34).
* `Current standing` now carries the class facts the section and schedule records already hold — `Class`,
  `Grade & stream  11 · Science`, `Home room  Room 1110`, `Class teacher  Dr. Neelam Kaur`,
  `Bell schedule  Classes 11–12 · Regular · 5 periods, 08:00–11:40`, `Session`, `Enrolled`, and
  `Periods / week  30 on 6 school days` — a schedule and a denominator, not an array length (S33, S37).
  `classFacts()` is printed on the hero, the timetable, the academic record and the profile from one call.
* Enrolment history keeps its provenance: `1 record on file · 1 change of class`, a chip that explains itself
  (*"This is the enrolment your timetable, homework and class group are read from"* / *"Kept on file as
  superseded"*), and `· moved up from a previous class` when `promoted_from_enrollment_id` is set. If the
  office's active enrolment and the signed-in session ever disagree, the page says so and tells the student to
  sign out and back in, rather than silently showing one of the two (S38).
* The page is headed **Read only** with the reason in its tooltip, and an `Alert` — *How your class and section
  can change* — states that a student account cannot edit any of it, that the office authorises a move by
  issuing a code, that five wrong attempts lock the form for ten minutes (`class_code_attempts` in live mode,
  `verification_attempts` in demo — the claim is real in both), that the move supersedes the previous
  enrolment, that it is written to the office's audit log, and that the class group membership follows it
  (S39, S41).
* `Change class` in the header opens the same sheet titled **"Change class with a school code"**, whose copy
  now says what verifying the code does — a new enrolment, the previous one superseded and kept, the timetable,
  homework and class group moved, an audit entry written, and nothing else about the record changeable — and
  whose button reads **"Verify code and move class"**, not "Update my class" (S39).
* The Profile's per-subject list carries its denominator: each row is titled `6 periods a week · 4 with a
  published note · Rakesh Singh, Simran Gill`, the eight subjects sum to the board's 30, and the header reads
  `Grade 11 Science · 30 periods a week` (S40).

### Notifications (S42–S43)

* The homework page — the destination of the seeded notice's own `link` — now carries **"Published by your
  teachers"**: the notices addressed to this class, newest first, each with its body, its absolute timestamp in
  the tooltip and its relative one on screen, `Addressed to 11-A Science · Thursday 10 Dec`, and a footer that
  explains what a notice is (*"the announcement that a note was published; the note itself is on the card
  above, against the period it belongs to"*). A class with none reads *"No homework notice has been sent to
  your class yet."* (S42, S43)
* The dashboard names them too. `StudentLayout` reads `useNotifications('student')` **once** — not per page —
  and passes the list into `studentWeek`, so the badge in the bar, the dashboard line and the homework card
  count the same rows from the same read. Under "Homework published this week" the dashboard now says
  `1 unread notice for you · newest 3h ago: Homework updated for 11-A Science` with **Open homework** beside
  it, or `1 notice addressed to you, all read`, or `No notice has been sent to you yet`; the line's tooltip is
  the arithmetic — *"1 notice is addressed to you (1 about homework) and 1 of them is unread. The badge in the
  bar counts the same rows."* §7 asserts the dashboard's count equals the badge's, that a zero is worded, that
  the newest notice is named and that the line links to the page the notices sit on.
* The panel's rows navigate to the page they name and mark themselves read; **Mark all as read** is scoped to
  this student, and the three other notices in the seed — a cover addressed to a teacher, a whole-school cover
  request, an unverified-student alert for the office — are asserted absent from the panel and untouched by
  mark-all-as-read. That is the behaviour the teacher round built, now verified from a student account.

### Student data privacy (S44–S49)

`useSchool` loads, for a student and only for a student:

| Read | Before | Now |
| --- | --- | --- |
| `db.listSlots` | `db.listSlots()` — **2,459 rows**, every class in the school; `{}` (the whole table) when the student has no class | `db.listSlots({ class_section: mySection })` — **30 rows**, one class; **no rows at all** when the student is unverified (S44, S45) |
| `db.teachers` | the full staff directory — **78 rows, each with an email and a phone number** | only the teachers on the student's own board, the substitute covering one of their periods and their class teacher — **22 of 78** — with `email` and `phone` removed from the rows a student receives (S46) |
| `db.listSubstitutions` | `[]` — never fetched | `db.listSubstitutions({ classSection: mySection })` — the cover records written against their class (S47) |
| `db.listEnrollments` | `db.listEnrollments(profile.id)` | unchanged: this student's own records only |
| directory, audit, absence register, class codes, admins, sessions | `[]` | unchanged, and now asserted at the read rather than assumed |

* `useMyClass()` is deleted: one reader, one board, one subscription (S48).
* Demo `verifyClassCode` now delegates to `enrollInDemo()` — the same seating an office promotion performs —
  so a student who verifies a code gets the enrolment, the profile mirror, the **`group_members` move**
  (revoke the old class group, grant the new one) and the `student.verify` audit row, in that order and
  atomically (S49). §1 asserts the enrolment count rises by exactly one, that `grp-11a` gains the student, and
  that the audit row names them.
* Row-level security is the real boundary in live mode, and it is stricter than the demo store: `profiles_read`
  (`0003_row_level_security.sql:37`) lets a student read **only their own profile row**, so `db.teachers()`
  arrives empty there. The loader's filter is what closes the demo path; for the live path the class teacher's
  name and subject are now also resolved from a row the student is allowed to read — their own board — so
  `Class teacher  Dr. Neelam Kaur` survives a closed directory instead of printing `—`. §6 asserts both the
  directory-backed and the board-backed resolution give the same name and subject.
* The harness does not take the pages' word for it: it mounts the data layer on its own (`mountProbe`) and
  reads what the signed-in student's client actually holds — one class in the slots, 22 staff rows with no
  contact details, no directory, no audit, no absence register, no class codes, no admin list, no session
  table, and only this student's enrolments (§12).

### Navigation, functionality and narrow screens (S50–S53)

* `Card` headings now carry `title={title}`, so a truncated class name, subject or card title is recoverable at
  any width and readable by a screen reader (S50). `ProgressBar` takes a `title`, and every bar on the student
  pages prints the equation behind its percentage (S52).
* `Stat` takes `to`/`onClick` and renders a real link: all four statistics are keyboard-reachable and open the
  page that proves them (S51).
* The hero's chips and cells carry their full value: the next-up subject, the day-strip subject, its time, its
  teacher and the "Rest of today" rows (S52).
* Cells are labelled with their weekday and their own window, so the desktop grid and the phone agenda — which
  both render `button.period` — can be told apart and counted as **30 distinct periods**, not 60 elements
  (S53).
* Verified rather than assumed (§8, 25 checks): the sidebar and phone navigations are each labelled and never
  own the same breakpoint; the main content is a landmark; the progress bar exposes its value, its range and a
  name; **every** control on the page has an accessible name; the day list is a real list; decorative icons are
  `aria-hidden`; the live period is announced as a status and not only by colour, and a substitute is named in
  words; all four statistics render, each is a link a keyboard can reach, each keeps its definition in a
  `title`, each shows a number without hovering, a non-zero figure shows its denominator beside it and a zero
  says so in words; truncated data keeps its full value in a `title`; the stylesheet keeps a visible focus ring
  and never removes it wholesale; the app honours a request for less motion; and the palette is reachable from
  the shortcut the bar advertises. `Escape` closing the palette, the notification panel, the period drawer and
  the phone "More" sheet is asserted in §7 and §3, and the mandatory class-code sheet is asserted **not** to be
  dismissible in §0.
* Narrow-screen behaviour is asserted from the markup and the stylesheet — the hero's stack/split classes, the
  statistics' two-up/four-up classes, the scrolling lists, the board's separate phone agenda — because **no
  browser runs in this sandbox**. Nothing in this report is a measurement of a rendered viewport (see §6).

---

## 3. Files changed

| File | Change |
| --- | --- |
| **`src/lib/studentStats.js`** | **New, 516 lines.** The student figure layer, pure over records: `hasHomework`, `slotsForClass`, `coverRecordFor` / `cancelledRecordFor` / `isCovered`, `boardRow`, `studentDay`, `studentWeek`, `nextClassPeriod`, `nextTeachingDay`, `classFacts`, `enrolmentFacts`, `homeworkList`, `weekWindow`, `nextOpenDayKey`. Every returned figure carries its denominator, its reconciliation flag and a sentence explaining itself. |
| **`src/pages/StudentPortal.jsx`** | **Rewritten, 618 → 1,211 lines** (+1,025 / −298 with the shared edits). `StudentLayout` computes one clock, one week, one day, one next period, one homework list, one set of class facts, one enrolment view and one notice list, and shares them through `StudentCtx`. `clockChip` gives the header exactly one sentence per state; `StudentHero` (exported, so the harness can drive it from a forced plan) and `HeroNext` render the live period, its progress, the next period of *this class*, the rest of today and the reconciliation; `StudentOverview` adds the four linked statistics, the week card with a day row per school day, the homework preview with its notice line; `StudentTimetable` adds the closed-day alert, the day strip, the summary line, the legend counts and a dated drawer; `StudentHomework` splits held from still-to-come, dates every row and carries the class's notices; `StudentAcademic` and `StudentProfile` read the class facts and the enrolment records. |
| **`src/hooks/useSchool.jsx`** | The student branch reads one class's board (**none** when unverified), that class's cover records, this student's enrolments and only the staff it may see, with contacts stripped; `useMyClass()` deleted; the comment records why each read is scoped. |
| **`src/lib/supabase.js`** | `verifyClassCode` (demo) delegates to `enrollInDemo`, so a student's own verification performs the same seating as an office promotion — supersede, insert with provenance, mirror the profile, **move the `group_members` rows**, write the audit entry — with `actor_role: 'student'`; `listSubstitutions` accepts `{ classSection }`; `listEnrollments` flattens `session_name` and `class_section` onto the row in both modes. |
| **`src/components/ClassCodeModal.jsx`** | `mode="promote"` copy rewritten for a student: title **Change class with a school code**, an `Alert` listing the four things verifying a code does, "Moving from <class>", button **Verify code and move class**, and a success toast that says an enrolment was recorded rather than that a timetable was "unlocked". |
| **`src/components/ui/primitives.jsx`** | `Stat` takes `to`/`onClick` and renders a link, keeps `sub`/`hint` and gains a `title`; `Card`'s heading carries `title={title}` so a truncated heading is still readable. |
| **`src/components/ui/charts.jsx`** | `ProgressBar` takes a `title`, so a percentage can print the equation behind it. |
| **`scripts/student-render.mjs`** | **New, 1,627 lines.** The verification harness: 515 checks, 15 sections, 11 staged data scenarios, a real class change and a restore. |
| **`README.md`** | "Student arithmetic" added to *The parts worth knowing*; the class-code entry records that a code is the only way a class changes and what demo mode does with it; the harness list gains the student run and its `DUMP=1` / `STUDENT_AT` forms. |

Nothing else moved: no route, no navigation entry, no token, no stylesheet rule and no admin or teacher
behaviour was changed. `src/lib/schoolClock.js`, `src/lib/schoolTime.js`, `src/lib/calendar.js`,
`src/components/timetable/Board.jsx`, the shell, the palette and the notification panel are used as the teacher
round left them.

---

## 4. Calculation logic and definitions

### The clock

One service, `src/lib/schoolClock.js`, drives every student screen — the same one `/teacher` and `/admin` use.

* `nowInTimezone(tz)` reads the wall clock in the school's timezone. In demo (pitch) mode, **inside** the
  configured hours on a working, non-holiday day, that is the real time — so the pinned run at 10:30 IST is a
  real school moment, not a simulation. **Outside** those hours the demo clock runs a labelled simulated day at
  0.5 simulated minutes per second, seeded at the first bell, so the rail is always demoable; every surface
  prints `· simulated` when it is doing that, and §9 asserts the label rather than fighting the drift.
* `dayPlan({ now, rows, holidays, todayKey, timezone })` answers once: `state` ∈ `BEFORE_SCHOOL`,
  `IN_PROGRESS`, `BETWEEN_PERIODS`, `AFTER_SCHOOL`, `WEEKLY_OFF`, `HOLIDAY`, `NO_SCHEDULE`; `runs` (false for
  the last three, so no period is ever named live or next on a closed day); `minutes`; `first`/`last` bell;
  `current` bell; `interlude` (a named break, when the schedule has one); `holiday`.
* `slotWindow(row)` times a row on **its own class's** schedule. 11-A runs `bell-senior`
  (P0 08:00–09:00, P1 09:00–09:40, P2 09:40–10:20, P3 10:20–11:00, P4 11:00–11:40); 8-A runs the junior bell,
  which has a break — so 11:05 is *inside* a senior P4 and *between periods* for a junior class, and §10 asserts
  both from the same clock.
* `slotState(row, plan)` gives each row exactly one of `COMPLETED` / `LIVE` / `UPCOMING`, and a cancelled row is
  neither held nor upcoming.

### The week, the day and the numbers on the cards

| Figure | Definition | Pinned run (11-A Science, Thu 10 Dec 2026, 10:30) |
| --- | --- | --- |
| `week.scheduled` — **Periods this week** | the board rows whose weekday is in the school's configured working days. It is the **standing weekly board**, not a count of days already passed | `30` (`6 school days · 5–5 a day`) |
| `week.offBoard` | rows published against a weekday the school does **not** run — reported and excluded from every total, never silently counted | `0` |
| `week.lostToHoliday` | rows whose weekday falls on a date carrying a published holiday inside the week window | `0` this week; `5` in the Christmas week |
| `week.expected` — **Expected to be held** | `scheduled − lostToHoliday`, printed as the equation `30 = 30 published − 0 on a holiday` | `30` |
| `week.withHomework` — **With homework set** | rows where `hasHomework(row)`: a `homework_note` that is not empty after trimming. Nothing else — there is no homework table | `14`, `homeworkPct = round(14 ÷ 30 × 100) = 47` → `47% of 30 periods` |
| `week.covered` — **Covered by a substitute** | rows with a `timetable_substitutions` record whose `status ≠ 'cancelled'` (`coverRecordFor`) | `0` → `no cover recorded`; `1` when §11 files one → `1 teacher covering` |
| `week.cancelledThisWeek` | rows whose cover record the office took back (`status = 'cancelled'`, `cancelledRecordFor`) | `0`; `1` in §11 after `clearSubstitution` |
| `week.minutesOnBoard` | Σ `slotWindow(row).durationMinutes` over the counted rows — class time is the sum of the bells, not an estimate | `1320 min` → `22 h` across 6 teaching days |
| `day.scheduled` — **Today** | today's **non-cancelled** rows, and `0` when the day does not run | `5`; `4` after a cancellation; `0` on Sunday and on Christmas |
| `day.completed` / `day.liveCount` / `day.upcoming` | rows by `slotState`, only when `plan.runs` | `3 / 1 / 1` |
| `day.minutesHeld` | Σ durations of today's non-cancelled rows — the day's class time, printed beside the count of periods already held | `220 min` → `3 held · 3 h 40 of class` |
| reconciliation | `completed + live + upcoming = scheduled`, and `boardRows = scheduled + cancelled`; both flags are printed, and the card says so in words when either fails | `3 + 1 + 1 = 5 ✓` |
| `next` — **Up next** | `nextClassPeriod()`: the next row **of this class** after `now`; otherwise the first row of `nextSchoolDayKey()` — the next day the school actually runs, skipping weekly offs and holidays — **with its date**; `null` when the board is empty | `Up next — Physical Education · P4 · 11:00–11:40 · Today · starts in 30 min`; at 11:05 → `Tuesday Zero period at 08:00`; Sunday → `Monday 14 Dec · 08:00–09:00`; Christmas → `Saturday 26 Dec` |
| progress | `elapsed ÷ duration` of the live row's own window, with `elapsed = clamp(plan.minutes − start, 0, duration)`; the bar, the minutes and the tooltip are that one arithmetic | P3 at 10:30 → `Period progress 25%`, `30 of 40 minutes left`, tooltip `10 elapsed + 30 left = 40` |

### Homework vocabulary

`homeworkList()` returns one item per published note, each with its date (`weekIndexOf` against the school's own
week), its window, its teacher and one status taken from the clock — the only status the records support:

| `when` | Meaning |
| --- | --- |
| `Period held` | the period carrying the note has already run this week |
| `Period running` | it is on right now |
| `Later today` | it is still to come today |
| `Later this week` | it falls later in the school's week |
| `Day closed` | the row's date carries a published holiday |

Totals at the pinned moment: `total 14 · held 9 · running 1 · laterToday 0 · laterThisWeek 4 · subjects 6 ·
onClosedDays 0`; the week's own label is `07 Dec – 13 Dec 2026`. There is **no**
`assigned`, `due soon`, `overdue` or `completed` anywhere in the student portal, because the schema has no
homework table — only `timetable_slots.homework_note` — and therefore no due date, no submission and no
completion to read. Every screen that shows a note says so in those words.

### Class and enrolment

`classFacts()` reads the section, its bell schedule and the board: `grade 11 · stream Science · Room 1110 ·
bell "Classes 11–12 · Regular" (bell-senior) · 5 periods 08:00–11:40 · class teacher Dr. Neelam Kaur (Physics)
· group grp-11a · 6 days on board · 5–5 a day`. The class teacher's name and subject come from the staff
directory when the student may read it, and from their own board rows when row-level security says they may
not — both paths are asserted to give the same answer.

`enrolmentFacts()` reads this student's `student_enrollments` rows only: `total`, `active` (the row the
timetable, homework and class group are read from), `changes` (rows superseded by a later one), `sessionNames`
(resolved from the row or the sessions list, so live mode is not blank), `matchesProfile` — and when the office's
active enrolment and the signed-in session disagree, the page says so instead of picking one silently.

---

## 5. Tests performed

`scripts/student-render.mjs` — **PASSED · 515 checks** in ~54 s. The real `App`, `AppProvider`, router, demo
store, shell, board and components are bundled with esbuild and mounted in jsdom. The clock is frozen at a real
instant — `Date.parse('2026-12-10T10:30:00+05:30')` — so `nowInTimezone()` reads 10:30 in `Asia/Kolkata` on a
working day and the day is genuinely in session; the harness's own timers keep running on the unfrozen clock.
It signs in as **stu-01**, who has no enrolment, so the run starts at the gate and seats itself with the
school's own code. Every expectation is recomputed from the records in the store (`expected()` re-reads
`timetable_slots`, `timetable_substitutions`, `student_enrollments`, `notifications`, `group_members`,
`audit_logs`, `class_sections`, `bell_schedules`, `holidays` and `school_settings`) and compared with what the
DOM says — the pages are never asked to grade their own arithmetic. `STUDENT_AT=11:50` re-pins the whole run to
another moment of the day; `DUMP=1` prints all nine student surfaces as the signed-in student reads them and
stops.

| § | Scope | Checks |
| --- | --- | --- |
| 0 | **The class gate** — an unverified student is published nothing: no timetable, no statistics, no homework, no group; the mandatory sheet cannot be dismissed by Escape, by its backdrop or by a close control; the gate names what is missing and what the code is for; the header offers no second, dead control | 13 |
| 1 | **A code seats the student, and it is recorded** — the sheet asks for session, section and code; the class list offers 11-A Science; `Verify` enables only when the form is complete; the enrolment row exists with `sess-2627` and `status: active`; the profile mirrors it; the class group membership moves with the enrolment, so `grp-11a` gains the student; a `student.verify` audit row is filed as the student's own action, not the office's; the enrolment count rises by exactly one; the dashboard opens | 14 |
| 2 | **The live period and one clock** — P3 10:20–11:00 named with its own window; subject, teacher and room from that row; the bar reads 25%; `30 of 40 minutes left`; elapsed + remaining = the period length; the percentage and the minutes are the same arithmetic; the equation is printed; a full bar is never padded to "1 minutes left"; the day is named with its date; the timezone is named; the header chip and the hero read one clock; a real clock in hours is not called simulated; "Up next" is P4 Physical Education, not the running period, with the wait stated as the difference of two clocks; "Rest of Thursday" holds exactly the one period to come and none of the three held ones; the day reconciles on the card and in the data; the full timetable is one action away | 35 |
| 3 | **Today's timetable** — 30 distinct cells for a 30-period board; exactly one carries `data-now`; every cell timed on its own class's schedule; the day strip has six days with dates; `30 periods published across 6 school days`; the day counts add back to the week total; no empty cell is dressed as a period; the drawer names subject, period, **date**, window, duration, room, teacher and the note, and says whether the period has been held | 23 |
| 4 | **Weekly statistics** — each of the four figures against the board, each with its denominator in words, each with its printed definition, each opening the page that proves it; rows on a day the school does not run would be reported, not counted; nothing is divided by an invented seven-day week; the week card names its date range; every day row carries its date; today is marked; `30 = 30 published − 0 on a holiday` as an equation; cancellations reported separately; class time summed row by row; both reconciliations stated and true; no `NaN` or `undefined` anywhere | 33 |
| 5 | **Homework** — 14 notes, each dated, each with a status from the clock vocabulary and none from a lifecycle the school does not record; the page states that no due date, submission or completion exists; the split reconciles against the dashboard's figure; the one notice appears with a real timestamp | 21 |
| 6 | **Class and enrolment** — the page says it is read only; **zero** form controls on it; class, grade, stream, home room, class teacher, bell schedule, session, enrolment date, periods per week and the enrolment history all present and equal to the records; the class teacher's name and subject resolve both from the staff directory and from the board alone (live RLS gives a student no directory); per-subject counts sum to 30; `Change class` states what it writes | 42 |
| 7 | **Notifications and every destination** — the bell's badge equals the notices really addressed to this student; the panel lists that one and none of the other three in the seed (a teacher's cover, a whole-school cover request, an office alert); each row carries a timestamp; opening it navigates to `/student/homework`, closes the panel and marks it read; the unread count returns with the notice; **Mark all as read** says it touches only this student's notices, clears them in the store, leaves other people's untouched and is followed by the badge; Escape closes the panel; the dashboard names the notices and links to the page they sit on; all six student routes open their own pages; the class group page is this class's group and the student is a member; the phone bar carries three real destinations plus **More** holding the rest and nothing a student may not open; the palette opens, returns only this student's own periods, refuses another class's board and closes on Escape; the theme toggles; the account menu names the student and offers no admin or teacher control | 60 |
| 8 | **Keyboard, screen reader, narrow screens** — both navigations labelled and never owning the same breakpoint; the main landmark; the progress bar exposes value, range and name; every control has an accessible name; the day list is a list; decorative icons hidden; the live period announced as a status and a substitute named in words; all four statistics render, are keyboard-reachable links, keep their definitions in a `title`, show a number without hovering, show a denominator when non-zero and words when zero; truncated data keeps its full value; the stylesheet keeps a visible focus ring and never removes it wholesale; reduced motion honoured; the palette reachable from the advertised shortcut | 25 |
| 9 | **Another school day** — the same dashboard re-read at five more frozen moments (Monday in period 1, Saturday in the last period, Wednesday between bells, Tuesday before the first bell, Monday after the last bell) and at three moments the demo clock deliberately **simulates**; at each, the state named, the day and date, the printed reconciliation against the store, the length of the "still to come" list, and whether the day really runs | 60 |
| 10 | **Closed days, empty boards, cancelled periods** — `StudentHero` rendered from a forced plan for seven clock states (before the first bell, in a period, between bells with a named break at 11:05 on the junior schedule, after the last bell, evening, Sunday weekly off, Christmas Day, and the day after a holiday); a Saturday with no rows published; a class with an empty board; a live period cancelled through `applySubstitution` + `clearSubstitution` and restored | 62 |
| 11 | **Staged scenarios** — a cover filed against the running Thursday P3 (the dashboard, the live card, the alert, the weekly figure, the week card, the board cell, the drawer and the homework list all read the record; today's total unchanged because the period is still held; a cover never counted as a cancellation); the cover taken back (a cancelled record, today 5 → 4, the reconciliation still true, the alert gone); a week with no homework at all; an empty class board across all five pages; then the school restored and re-verified | 50 |
| 12 | **Privacy** — 2,429 rows of other classes in the store and none rendered on any of the five pages; no other student's record; no staff email; no admin or teacher destination; the palette refuses another class's periods; and, mounting the data layer on its own, one class in the slots, 22 staff rows with no contact details out of a 78-row directory, no directory, no audit, no absence register, no class codes, no admin list, no session table, and only this student's enrolments | 32 |
| 13 | **Pages that agree** — the dashboard, the timetable, the homework page, the academic record and the profile quote the same week, the same day, the same counts, the same next period and the same class facts, read from one shared computation | 18 |
| 14 | **Changing class for real** — `Change class` → 8-A with `JNR8A-2026-N8Z`: the previous enrolment superseded, the new one carrying `promoted_from_enrollment_id`, a `student.promote` audit row, the old group revoked and `grp-8a` granted, a different board and different bells, the record page's counts following, 11:05 read as *between periods* on the junior schedule (it is inside P4 on the senior one), the class group page showing the new group — then the student is seated back in 11-A Science and the school is asserted to be exactly as it was found | 27 |

Also re-run and still green after every batch, because the shared primitives, the loader and the demo data
layer changed: `scripts/teacher-render.mjs` (**243**), `scripts/dashboard-integrity.mjs` (**101**),
`scripts/dashboard-render.mjs` (**95**), and `npx vite build` (clean, 4.4 s). The clock states, the week's
arithmetic and the homework vocabulary were additionally verified directly against `schoolClock.js` and
`studentStats.js` outside the DOM; the figures in §4 are that output.

Every scenario restores what it staged: covers are cleared, notes are put back, enrolments are superseded back
to 11-A Science, group memberships are returned, and §14 ends by asserting the demo school is left as it was
found.

---

## 6. Remaining limitations

1. **Migration `0011_notification_state.sql` is still not applied.** No Supabase project is reachable from this
   sandbox, so per-user read state and deletion exist in demo mode only; in live mode the existing
   `revoke update` on `public.notifications` will refuse a student's mark-as-read. Written and reviewed in the
   teacher round, still unexecuted.
2. **`notices_write` is `with check (true)`.** Any authenticated user can insert a notification row in live
   mode. Tightening it needs a decision about which client paths publish notices.
3. **The live `verify_and_enroll` RPC performs no `group_members` sync.** The demo path now does (S49), so demo
   and live diverge in the other direction: a student who verifies a code against a real Supabase project is
   enrolled and audited (`0002_security_functions.sql:341`) but is **not** moved into the class's ChronoConnect
   group. Fixing it means editing a `security definer` function and re-running the migration — out of reach
   from here, and not something to fake from the client.
4. **`AppContext.todayName` still clamps Sunday → Saturday.** No student page reads it any more (they all read
   `plan.dayName`), but the admin `SubstituteTab` keys "today" off it in about nine places. Left alone
   deliberately: changing it moves the admin desk, which this branch does not touch.
5. **There is no homework table.** `timetable_slots.homework_note` is the whole record, so *assigned*, *due
   soon*, *overdue* and *completed* cannot be derived and are not shown anywhere. If the school wants due
   dates and submissions, that is a schema change — a `homework` table with its own RLS — not a UI change, and
   every screen says so in those words rather than implying a lifecycle.
6. **A student's staff directory is empty in live mode.** `profiles_read` (`0003_row_level_security.sql:37`)
   allows a student their own row only, so `db.teachers()` returns nothing there. `classFacts` now falls back to
   the board rows for the class teacher's name and subject, which covers every class whose class teacher
   teaches it; a class teacher who holds no period in their own class would still print `—` in live mode. The
   durable fix is a `security definer` function or a view exposing staff **names and subjects** to students.
7. **Live class scoping keys off the section's *name*.** `db.listSlots({ class_section })` filters on
   `class_sections.name`, so renaming a class changes what its students can read until the enrolment rows are
   migrated. `class_section_id` would be the sturdier key and needs a schema-side decision.
8. **No browser runs in this sandbox.** Every narrow-screen and visual claim in this report is an inspection of
   the markup and the stylesheet — the hero's stack/split classes, the statistics' two-up/four-up classes, the
   scrolling lists, the board's separate phone agenda, the focus-ring rules in `src/index.css`. Nothing here is
   a measurement of a rendered viewport; `scripts/shot.mjs` (Chrome on :9222) is the way to confirm that, and
   it was not run.
9. **Outside configured hours the demo clock simulates, by design** — 0.5 simulated minutes per second, seeded
   at the first bell, labelled `· simulated` everywhere it appears. §9 asserts that label and reconciles the
   printed counts against the store instead of freezing those moments, and §10 covers the closed-day and
   out-of-hours states by rendering the hero from a forced plan.
10. **The rate limit is keyed differently in the two modes**: `verification_attempts` by email in demo,
    `class_code_attempts` by `user_id` in live. Same rule (five in ten minutes), different ledger.
11. **`MyGroups.jsx` reads its counts from `group_members`, not from the enrolment roll** (`shapeGroup` in
    `src/lib/supabase.js`), so `Students reached` and the group card's `students` chip count *group members*.
    Verified correct in round 2: with the demo student enrolled, `grp-11a` holds `stu-01` and `stu-02`, and the
    card prints `2 students`. The `teachers` chip counted only `role: 'teacher'` members and so silently
    excluded the class teacher, who is the group's `manager` and is named on the same card — round 2 relabelled
    it `subject teachers` with a title stating the definition. The two ledgers can still disagree: a student
    enrolled by the office but never synced into the group is on the roll and not in the count (see §6.3).
12. **`weekCapacity(periods)`** (admin) is still one schedule × configured days, which under-counts a school
    running several bells. Unchanged by this work.
13. **`server.allowedHosts: ['.e2b.app']`** in `vite.config.js` is a sandbox convenience for the live preview
    and can be removed for a real deployment.

---

## 7. Round 2 — accuracy and functionality audit

**Date** 10 Dec 2026 · same branch, same frozen instant (Thursday 10 Dec 2026, 10:30 Asia/Kolkata), same
student. Round 1 built the dashboard against the shared clock and figure layers; round 2 re-read every
figure it prints against the records those layers are built from, and then read the records themselves.

**Verification** `student-render` **546** · `layout-render` **676** · `teacher-render` **243** ·
`dashboard-integrity` **101** · `dashboard-render` **95** — **1,661 checks**, all passing.
`npx vite build` clean in 3.6 s. The three non-student harnesses were re-run because `pitchStore.js` and
`MyGroups.jsx` are shared with the teacher and admin portals.

### 7.1 Issues discovered

Seven defects: five in what the dashboard printed, one in the demo data it printed it from, one in the
harness that was supposed to catch the first four.

| # | Where | What was wrong |
| --- | --- | --- |
| **R2-1** | `StudentPortal.jsx` Today card · `studentStats.js` | The card printed a count of *finished* periods beside a duration covering the *whole day*: **"3 held · 3 h 40 of class"** at 10:30, when 3 of 5 periods had run and 3 h 40 (220 min) is all five. At 11:05 it printed "4 held · 3 h 40". `minutesHeld` sums every non-cancelled row of the day, so it is the length of the board, not the time sat through. |
| **R2-2** | `StudentPortal.jsx` rest-of-today list | With the last period running and nothing after it, the empty list said **"Every period published for Thursday has been held."** — directly contradicting the "1 running" printed four lines below it. |
| **R2-3** | `StudentPortal.jsx` *With homework set* card | The split read **"9 held · 4 still to come"** = 13, against the figure **14** printed above it. The note on the period running now was in neither half. The homework page itself split the same 14 correctly (9 held · 0 later today · 1 running now · 4 later this week). |
| **R2-4** | `studentStats.js` notice note | No pluralisation, on a sentence read aloud on the Overview card: **"1 notice are addressed to you (1 about homework) and 1 of them are unread."** `pl()` existed in the same file and was used everywhere else. |
| **R2-5** | `pitchStore.js` seed `ntf-4` | The one notice every student received promised **"Physics — derive the projectile range formula before the next period."** No slot on any of the 56 sections' boards carries that note: 11-A's only Physics notes are *HC Verma Ch 3 — objective questions 1 to 15*, on Tuesday P2 and Saturday P4. Tapping "Open homework" led to a page that did not contain it — invented homework, which is exactly what the brief forbids. The same row carried no class scoping, so the card beside it read **"Addressed to every student"** while its title named one class. |
| **R2-6** | `MyGroups.jsx` group card (`shapeGroup` in `supabase.js`) | The chips read **"3 teachers · 2 students"** for a group holding four staff: `teacher_count` counts `role: 'teacher'` members only, and the class teacher is the group's `manager`, named separately on the same card. Nothing on the card said which of the two ledgers the numbers came from. |
| **R2-7** | `scripts/student-render.mjs` | *Harness, not product.* `expected()` called `studentWeek()` **without** the `notices` argument the portal passes, so `week.notices` was always `{total: 0, unread: 0}` and the note text of R2-4 was never asserted against anything. Three further places recomputed "notices addressed to this student" with a narrower rule than the product's own `forMe` (they ignored `payload.class_section`, which is where live keeps the scoping). |

**Audited and found correct — deliberately not changed.** The hero's live period (P3 10:20–11:00, 25 %,
"30 of 40 minutes left", 10 elapsed + 30 left = 40); *Up next* (P.E. P4 11:00–11:40, "starts in 30 min"),
including its roll to "Friday 11 Dec · Zero period 08:00–09:00" once nothing is left today; the day
reconciliation "3 held · 1 running · 1 to come = 5 today"; the week strip Mon–Sat with homework counts
3/2/2/3/2/2 = 14; "Expected to be held 30 = 30 published − 0 on a holiday"; "Class time on the board 22 h
across 6 teaching days"; the *47 % of 30 periods* denominator; the notification panel "Inbox 1 · Unread 1 ·
Read 0" against a badge of 1; the read-only Academic Record and its explanation that a class change needs a
school-issued code; **"Students reached 2"**, which is `group_members` and is right once the demo student is
seated (the round-1 limitation blaming it was stale and has been corrected in §6.11); one clock and one
timezone for the whole portal — `dayPlan` is computed once in `StudentLayout` and shared, and the only other
`new Date()` calls format enrolment timestamps.

Also re-confirmed rather than fixed: `STUDENT_AT` outside configured hours renders the **simulated** demo
clock (08:01, labelled "· simulated demo clock"). That is the documented behaviour of `useChronoClock` —
demo mode plays a school day so a live rail is always demonstrable — not a stuck clock. §10 reaches the
before-school, after-school, between-bells, weekly-off, holiday, cancelled and empty-board states by
rendering the hero from a forced plan, which is why they are covered without freezing the wall clock.

### 7.2 Files changed

| File | Change |
| --- | --- |
| **`src/lib/studentStats.js`** | `studentDay` gains `minutesCompleted`, `minutesSoFar` and `minutesLeft`, each documented against `minutesHeld`; the notice note pluralises its subject and its unread clause. |
| **`src/pages/StudentPortal.jsx`** | The Today card's hint prints minutes *so far* and minutes *left*, and its tooltip spells out the addition; the rest-of-today empty state distinguishes "a period is running" from "the day is over"; the homework card's split names the running period. |
| **`src/lib/pitchStore.js`** | `buildDemoRegister(slots, today, enrollments)` derives the student homework notice from the board: one notice per class the seeded cohort actually sits in, quoting a note a teacher really published (today's if there is one, otherwise the earliest this week), scoped in `payload.class_section`, and **not sent at all** when the class has no published note. Both call sites hand over the roll they already have. |
| **`src/pages/Groups/MyGroups.jsx`** | The group card's chips say what they count — `N subject teachers` with a title stating the class teacher is not among them, `N students` with a title naming `group_members` as the source. |
| **`scripts/student-render.mjs`** | +31 checks; one `forStudent()` helper replaces four divergent copies of the scoping rule; `expected()` passes `notices` to `studentWeek` as the portal does. |
| **`STUDENT_DASHBOARD_AUDIT.md`** | This section, plus the correction to §6.11. |

No route, navigation entry, token, stylesheet rule, animation or component API moved. `schoolClock.js`,
`schoolTime.js`, `AppShell.jsx`, `NotificationPanel.jsx` and `primitives.jsx` are untouched this round.

### 7.3 Logic and calculations corrected

**Minutes of class.** Four distinct quantities are now named, because one field was serving two of them:

```
minutesHeld      = Σ durationMinutes over every non-cancelled row of the day   (the board's length)
minutesCompleted = Σ durationMinutes over rows whose window has ended           (what has been sat)
minutesElapsed   = clamp(plan.minutes − live.startMinutes, 0, live.duration)    (part of the live row)
minutesSoFar     = minutesCompleted + minutesElapsed
minutesLeft      = minutesHeld − minutesSoFar
```

The invariant `minutesSoFar + minutesLeft = minutesHeld` is asserted, and `minutesElapsed` is asserted
against the progress bar's own `aria-valuenow`, so the card, the bar and the "N of M minutes left" line
cannot drift apart. At 10:30 that is 140 + 10 = **150 min = "2 h 30 of class so far · 1 h 10 left"**, and
2 h 30 + 1 h 10 = 3 h 40, the day's real length. `minutesLeft` cannot go negative: `completed ⊆ held`, and
`minutesElapsed` is clamped to the live row's own duration.

**Homework split.** `held + running + laterToday + laterThisWeek = total` is now asserted against the figure
printed above the hint, so a status can no longer fall out of the sentence. 9 + 1 + 0 + 4 = 14. No status was
invented: the school still records no due date, no submission and no completion, and the page still says so.

**Notice scoping.** One rule, `forStudent()`, mirrors `forMe` in the data layer: a personal notice is for that
person, a class notice is for that class whether the scoping sits on the row or in its payload, and anything
else reaches the whole role. The harness and the product now agree by construction rather than by luck.

**Seeded notice.** Derived, not written. The classes are the sections the seed enrols its five students into,
plus wherever the demo student has since been verified; the note is the class's own published note for today
or the earliest this week; ids are stable across a day roll so a student's read state follows. If a class has
no published note, it gets no notice — the seed can no longer claim homework that does not exist.

### 7.4 Tests performed and results

`node scripts/student-render.mjs` → **PASSED · 546 checks**. New this round:

- **Today card** — the hint equals the recomputed `held · so far · left`; `minutesSoFar = minutesCompleted +
  minutesElapsed`; `minutesSoFar + minutesLeft = minutesHeld`; `minutesHeld` is the board's own sum; the
  tooltip states the arithmetic; `minutesElapsed` agrees with the bar's `aria-valuenow`.
- **Homework card** — the hint names every status including the running one; the four parts add back to the
  printed total.
- **Notices** — the note's counts equal the store's; its subject and its unread clause both agree in number;
  every homework notice quotes a note really published on this class's board and starts with a subject that
  board carries; no notice is scoped to another class; another class's notice never reaches this student's
  panel (the school does send three, one per walkthrough class).
- **New clock moment** — *the last period running, nothing after it* (11:05) joins §10's matrix: one honest
  state, no `undefined`/`NaN`, the weekday dated, the progress arithmetic holding, **an empty list that says a
  period is running rather than that the day is over**, and `minutesSoFar`/`minutesLeft` counting the elapsed
  part of the running period.
- **Class group card** — the teacher and student chips equal the `group_members` counts; both chips state
  their definition in a title; the class teacher named on the card is the group's manager; this student is one
  of the counted members; every counted subject teacher really has a slot in this class.

Requirement 8's matrix, all passing: live period (10:30 P3) · between periods (junior board with a break) ·
no remaining periods (11:05, 11:50, 19:22) · with homework (14 notes) and without (a class seeded with none) ·
with a substituted period (`sub-1`) · empty timetable · a different school day (Mon 07 Dec, Wed 09 Dec at
09:15, Sat 12 Dec, Sun 13 Dec weekly off, Christmas Day and the day after). §13 still proves the dashboard,
the timetable page and the homework page print the same figures.

Regression gates: `layout-render` **676**, `teacher-render` **243**, `dashboard-integrity` **101**,
`dashboard-render` **95** — all passing, and `npx vite build` clean. The shared `MyGroups.jsx` and
`pitchStore.js` edits are why the teacher and admin runs were re-run rather than assumed.

### 7.5 Remaining issues requiring attention

1. **No browser measurement.** As in round 1 (§6.8), there is no Chrome in this sandbox, so every
   narrow-screen claim is an inspection of markup and stylesheet. The one new risk is the longer Today hint
   ("3 held · 2 h 30 of class so far · 1 h 10 left"): it lives in `Stat`'s `hidden sm:flex` block, is not
   `truncate`d, wraps on `leading-snug`, and carries the full string in a `title`, so it grows the card
   rather than clipping it — but that is a reading of the classes, not a measurement. `scripts/shot.mjs`
   (Chrome on :9222) would confirm it.
2. **Two ledgers still describe a class's students.** `MyGroups.jsx` counts `group_members`; the enrolment
   roll counts `student_enrollments`. `enrollInDemo` syncs them, but the live `verify_and_enroll` does not
   (§6.3), so a student seated against the live database can be on the roll and absent from the group count.
   The chips now say which ledger they read; reconciling the two needs a migration, not a display change.
3. **`notifications` has no `class_section` column.** The scoping rides in `payload`, which `forMe` reads in
   both modes, so this works — but it cannot be indexed or filtered in SQL, and a notice written without the
   payload silently reaches every student in the role.
4. **Migration `0011_notification_state.sql` is still unapplied**, and `notices_write` is still
   `with check (true)` (§6.1, §6.2).
5. **The demo clock still simulates outside configured hours** (§6.9). Correct and clearly labelled, but it
   means an evaluator opening `/student` at 19:00 sees a school day in progress rather than an empty
   building. Turning that off is a product decision, not a bug fix.
6. **Homework statuses beyond "held" remain impossible.** The school stores no due date, no submission and no
   completion, so *assigned / due soon / overdue / completed* cannot be shown without a schema change. The
   dashboard says so in three places rather than guessing; that is the honest state, not a finished one.
7. **`weekCapacity(periods)`** still under-counts a school running several bell schedules (§6.12), and
   **`server.allowedHosts: ['.e2b.app']`** is still a sandbox convenience (§6.13).
