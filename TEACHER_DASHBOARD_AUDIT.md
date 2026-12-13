# Teacher dashboard audit — `/teacher`

**Branch** `arena/58e02afc-chronocampus` · **Base** `cfd9f6d` · **Date** 10 Dec 2026
**Scope** accuracy of the clock, the weekly figures, today's timetable, substitutions, notifications and
teacher-only data; plus navigation and narrow-screen behaviour. Not a rebuild: the Liquid Glass surfaces,
navigation, typography, layout, board component and every existing feature were kept.

**Verification**
`node scripts/teacher-render.mjs` → **PASSED · 243 checks** (the real React portal mounted in a DOM, signed in
as one teacher, 15 sections including 6 data scenarios).
`node scripts/dashboard-integrity.mjs` → **PASSED · 101 checks** and
`node scripts/dashboard-render.mjs` → **PASSED · 95 checks** (re-run: the admin dashboard is unchanged in
behaviour by this work).
`npx vite build` → clean.

Every figure below is read from the seeded demo school with the clock pinned to **Thursday 10 Dec 2026,
10:30 Asia/Kolkata**, signed in as **tch-01 Dr. Neelam Kaur (Physics)**: 15 board rows = 14 of her own +
1 cover, 4 classes of her own + 1 covered (8-A), 1 subject of her own + 1 while covering, 3 periods on
Thursday, 1 cover record, 4 seeded notifications (1 addressed to a teacher).

The figures quoted in the brief — **15 periods this week / 2.5 per day / 2 periods today / 5 classes
taught / 2 subjects** — are exactly what the old code produced for this teacher on a demo day of
**Monday** (2 rows of her own that day, 5 distinct class-sections and 2 distinct subjects across the
week). Each one is traced to its line in §1.

---

## 1. Issues identified

### The clock (requirement 1)

| # | Defect (as committed) | Why it is wrong |
| --- | --- | --- |
| **T1** | `LiveRail` computed its own day: `const dayName = DAYS[(now.getDay() + 6) % 7]`. | On a Sunday the index is 6 of a 6-element list, so `dayName` is `undefined` and the rail rendered **"No periods scheduled undefined."** A weekly off was indistinguishable from an empty board. |
| **T2** | `railNow = (rows, minutes) => (rows.find(...)?.start \|\| rows[0].start)` and `railNext = (rows, minutes) => (rows.find(...)?.start \|\| '23:59')`. | Outside school hours "now" fell back to the day's *first* bell and "next" to a literal **`23:59`**, so a finished day printed **"10:20 am — the next bell is at 11:20 am"** (the line reported as *"10:20 am — the next period is at 11:20 am"*). |
| **T3** | The same rail printed **"Between periods"** in the left card and **"Last period of the day."** in the right card at the same moment. | Two mutually exclusive states on one screen; the second really meant "no *further* period of yours", not "the day's last bell". |
| **T4** | Header chip: `{livePeriod >= 0 ? periodAt(livePeriod).label + ' in progress' : 'Between bells'}` plus `simulating ? ' · simulated' : ''` → **"P3 in progress · simulated."** | The period came from `periodAt(livePeriod)` — a *period index* passed where a *period number* is expected — against the school-wide fallback schedule, not from this teacher's rows. "Simulated" was appended to a status that was itself wrong, and "Between bells" covered every out-of-hours moment: before school, after school, Sundays and holidays. |
| **T5** | `const livePeriod = currentPeriodIndex(now)` with no periods argument, and `const next = today.find((s) => Number(s.period) > livePeriod)`. | `currentPeriodIndex` returns **−1** outside school hours, so before the first bell *every* period satisfied `> -1` and the first element of an unsorted array was announced as "next". Period **numbers** were compared against a period **index**, and the day's breaks were ignored. |
| **T6** | `const periods = periodsFor(profile?.subject ? null : null)`. | A dead expression that always evaluates to `periodsFor(null)` — the school-wide fallback schedule — handed to `LiveRail` as "this teacher's bells". |
| **T7** | `AppContext.todayName = DAYS[Math.min(dayIndex(now), DAYS.length - 1)]`. | Clamps a non-working day onto the last configured one: on a **Sunday** every teacher page read **Saturday**. `dayName`, `isWorkingDay` and `todayKey` existed in the same context but no teacher page used them. |
| **T8** | `useChronoClock`: `insideSchool = isSchoolDay(real) && mins >= ... && mins < ...`. | `isSchoolDay` only checks the weekday, so a **published holiday** falling inside bell hours was treated as a teaching day and the clock reported a live period on a day the school is closed. |
| **T9** | `useChronoClock`: when the simulated day passed the last bell it set `sim.current.offsetMinutes = 0`. | The clock rewound to 08:00 **on the same date**, replaying a day it had already finished — while the rail announced "the next school day is …". |
| **T10** | `jumpTo` set `sim.current = { date: target, offsetMinutes: 0 }` and nothing else. | The visible clock did not move until the next tick, and when the real time was inside school hours that tick overwrote the jump entirely, so the control silently did nothing. |
| **T11** | Four modules each derived time independently: `bellSchedule.js`, `AppContext.jsx`, `Board.jsx`, `TeacherPortal.jsx`. | There was no single time service, so the chip, the rail, the day card and the board could each hold a different idea of "now" — and did. |
| **T12** | `PeriodCard` printed `{p.start}–{p.end}` from the grid's row, and `TeacherTimetable` built that grid from `periodsFor(mine[0]?.class_section)`. | One arbitrarily-chosen class decided every bell on the board. The seeded **11-D Science** row for **P4** printed **11:20–12:00** (the school-wide fallback) instead of **11:00–11:40** from 11-D's own senior schedule — the cells reported as *"08:00 Physics 11-D Science"* and *"09:40 Physics 11-D Science"* are the same defect on the zero and second periods. |

### Weekly period statistics (requirement 2)

| # | Defect | Why it is wrong |
| --- | --- | --- |
| **T13** | `<Stat label="Periods this week" value={mine.length} …>` → **15**. | `mine` is own periods **and** covers in one number, and the label did not say which. No split, no reconciliation. |
| **T14** | `sub={(mine.length / DAYS.length).toFixed(1) + ' per day'}` → **"2.5 per day"**. | The denominator was the count of *configured school days* but the word "day" was undefined: for a teacher timetabled on three days it is neither "per school day" nor "per teaching day", and nothing on screen said what it divided by. |
| **T15** | `<Stat label="Classes taught" value={new Set(mine.map(s => s.class_section)).size} sub={new Set(mine.map(s => s.subject)).size + ' subjects'} />` → **5 classes taught / 2 subjects**. | A class this teacher only *covers* (8-A) was reported as one they teach, and a subject they hold only while standing in (Computer Science) as their own subject. |
| **T16** | No completed / remaining split, no teaching time, no per-day breakdown, no statement of what "completed" would mean. | The school records no per-period register for staff, so any "completed" figure has to be defined as *bells that have rung* — and labelled as such. |
| **T17** | `{mine.length} of {weekCapacity(periods)} slots filled` with `periods = periodsFor(mine[0]?.class_section)`. | Capacity was one class's bell schedule × 6 days, compared against five classes' worth of periods — a ratio that could exceed 100% or read as half-empty on a full week. |

### Today's timetable (requirement 3)

| # | Defect | Why it is wrong |
| --- | --- | --- |
| **T18** | `<Stat label="Today" value={today.length} sub={next ? 'next ' + periodAt(Number(next.period)).label + ' at ' + … : 'nothing left today'} />` → **"2 periods today"**. | The count mixed own periods with cover, `next` came from the index comparison in **T5**, and its times came from `periodAt` on the school-wide fallback rather than the class's own bell (**T12**). |
| **T19** | The day card sorted by `Number(a.period) - Number(b.period)` and printed only subject, class and room. | Sorting by period *number* is not chronological when two schedules share a number at different times (a senior P4 at 11:00, a junior P4 at 11:20). No start/end time, no duration, no completed / current / upcoming marking. |
| **T20** | The card's subtitle was `today.length + ' period(s) on the schedule'` whatever the day. | On a Sunday, a holiday, or a day with no rows it still read as a schedule; there was no "not a school day" or "school holiday" state. |

### Substitutions (requirement 4)

| # | Defect | Why it is wrong |
| --- | --- | --- |
| **T21** | `const upcoming = subs.filter((s) => DAYS.indexOf(s.day) >= DAYS.indexOf(todayName))`. | A weekday comparison with no date and no time: a cover whose bell had already rung — or one that ran *earlier this week* — was still counted as **"N substitutions fall in the rest of this week."** With **T7**'s clamp, on a Sunday it compared against Saturday. |
| **T22** | Cards showed `{s.day} · {periodAt(Number(s.period)).start}`, the class, the raw `s.room`, and `Standing in for {s.teacher_name}. {s.sub_notes}`. | No date, no period label, no end time, no duration, **no status**, no distinction between upcoming / active / completed / cancelled, and the room printed as the stored code rather than the short form used everywhere else. |
| **T23** | The list rendered `subs` (all covers) while the count below rendered `upcoming`. | The page could show four cards and say "1 substitution falls in the rest of this week", and the overview banner used a third definition again (`s.day === todayName`). |
| **T24** | `db.applySubstitution(slot, substitute)` in demo mode set `is_substitution` / `substitute_teacher_*` on the slot only; no `timetable_substitutions` row was written. `clearSubstitution` deleted the row. | The teacher's card and the office's record had **different sources**, so a cover could exist on one screen and not the other; cancelling destroyed history instead of recording it, and the reason the office gave for the absence never travelled with the assignment. |

### Notifications (requirement 5)

| # | Defect | Why it is wrong |
| --- | --- | --- |
| **T25** | The seeded notice carried `title: 'Cover ' + first.class_section + ' · ' + first.day + ' P' + first.period` (e.g. **"Cover 9-A · Saturday P2"**) with no `link`, no `payload` and no date. | A weekday and a period number, with no way to tell whether that Saturday had already passed, and nothing to open. Clicking the notice did nothing at all. |
| **T26** | `pushNotification` inserted `link` and `class_section` as columns of `public.notifications`. | Neither column exists in the schema (`supabase/migrations/0001…0010`), so **every notification write failed in live mode**; only the demo store, which keeps free-form objects, accepted them. |
| **T27** | `markAllNotifications(role)` filtered candidates by `audience` only. | One teacher pressing "Mark all as read" cleared **every other teacher's** personal notices. |
| **T28** | `listNotifications(role, …)` matched `audience = role` and `user_id is null or = uid`, but a notice addressed to a *class* (`class_section`) was dropped for teachers. | A homework or cover notice published to a class never reached that class's teachers in live mode. |
| **T29** | No `UPDATE` or `DELETE` policy existed on `public.notifications`, and `revoke update` was in force. | "Mark as read" and "delete" could not work against the real database at all — only against the demo store. |
| **T30** | `const when = relativeLabel(n.at)` printed alone; `<Avatar name={n.kind} …>`. | A relative label with no absolute time and **no timezone** ("2h ago" against whose clock?), and an avatar whose initials and tooltip read the raw record key — **"s"** / `title="substitution"`. |
| **T31** | `useNotifications(role)` was instantiated separately in `Topbar` and in `NotificationPanel` with no callback between them, and `AppShell` passed `{ enabled: demoOn || true }`. | The badge kept the count from before the panel marked notices read (a stale "1 unread" beside an empty inbox), and the `enabled` flag was a dead expression that could never be false. |

### Teacher data privacy (requirement 6)

| # | Defect | Why it is wrong |
| --- | --- | --- |
| **T32** | `useSchoolData` loaded the same payload for every role: students, the whole teacher directory, class access codes, the absence register, the audit log, administrators and sessions. | A signed-in teacher held the entire school in memory — including other teachers' records and admin-only data — even though the UI showed none of it. |
| **T33** | Three copies of the "is this mine?" rule: `isMine` (id **or** `teacher_name === profile.full_name`) and `isMySub` (name only) in `TeacherPortal.jsx`, and both again inside `CommandPalette.ownSlots`. | Name-only matching means two staff with the same name see each other's periods, and the copies could drift — search already had its own idea of ownership. |
| **T34** | Demo `setHomework` wrote a note on any slot, including one the teacher only covers. | Live Postgres refuses it (`slots_teacher_note` plus the `guard_slot_note()` trigger raise `42501`), so the demo promised a write the school's own database rejects — and the UI let the teacher type a note that would be thrown away. |

### Navigation, functionality and narrow screens (requirements 7–8)

| # | Defect | Why it is wrong |
| --- | --- | --- |
| **T35** | `TeacherHomework.save` awaited `db.setHomework` with no `try`/`catch` (the timetable page had one). | A refused write surfaced as an unhandled rejection: the drawer closed, no toast appeared, and nothing was saved. |
| **T36** | The note drawer opened on a covered period with an editable field and an enabled **Save note**. | The write is refused by the school's permissions (**T34**), so the teacher discovered it only by losing their text. |
| **T37** | `Topbar` signed out with `await db.signOut(); navigate('/login')` while `Sidebar` used the context's `signOut()`. | The account-menu path left the session object in context, so the portal was still mounted behind the login route. |
| **T38** | `Stat` had no room for a definition: `label`, `value`, `sub` only. | A figure such as "2.5 per day" could not carry its denominator on screen at any viewport. |
| **T39** | The rail's up-next row printed `roomShort(s.room) \|\| s.class_section`. | Whenever a room existed the **class was dropped**, so the one thing the teacher walks to was the thing missing. |
| **T40** | Today's rows were `flex items-center` with several `shrink-0` chips and no wrap. | At phone width a long status ("Now · 30 min left") pushed the row past the card edge instead of wrapping. |

---

## 2. Issues fixed

### One clock service (T1–T12)

* **`src/lib/schoolClock.js` (new)** is the single time source. `dayPlan({ now, rows, days, holidays, todayKey, timezone })`
  returns one **mutually exclusive** `state` — `before-school`, `in-progress`, `between-periods`, `after-school`,
  `weekly-off`, `holiday`, `no-schedule` — with `first`, `last`, `current`, `nextToday`, `previousToday`,
  `interlude`, `minutesLeft`, `nextOccurrence`, `holiday`, `runs` and the day's ordered `rows`.
* `slotWindow(slot)` times a row on **its own class's** bell schedule and reports `onSchedule: false` when that
  class has no such bell, instead of borrowing another class's times. `PeriodCard` now uses it for every filled
  cell (**T12**): 11-D P4 reads **11:00–11:40** on the board, in the day card, in the drawer and on the cover card.
* `LiveRail` was rewritten onto `dayPlan` + a per-state summary; `railNow`, `railNext`, `to12h` and
  `currentPeriodIndex` are gone from it (**T1–T3**). On a closed day it lists nothing and says why.
* `TeacherOverview` no longer derives any time. One helper, `clockChip(plan, week)`, returns exactly one label
  per state and names a running period **only when it is one of this teacher's rows**; otherwise it reads
  `Free period · P3 is running`. Rendered now: **"P3 · 11-D Science in progress"**, tooltip
  *"Thursday 10 Dec · 10:30 Kolkata. 30 min left of 10:20–11:00."* (**T4–T6**).
* `AppContext` gained a holiday-aware clock (**T8**): `insideSchool` also requires
  `!holidayOn(holidays, dateKeyOf(real))`, `isWorkingDay` is `DAYS.includes(weekday) && !holidayOn(...)`, and the
  provider loads `db.listHolidays()` and exposes it. After the last bell the simulated day **rolls forward to the
  next day the school runs** instead of replaying (**T9**), and `jumpTo` pins the clock, calls `setNow` and shows
  the simulated label (**T10**).
* `todayName`'s Sunday clamp is left in place for the admin and student screens that still filter the board by it,
  and is documented as such; **every teacher page reads `plan.dayName` / `plan.dateKey` instead** (**T7**).
* Simulated time is labelled wherever it appears: the eyebrow reads **"Simulated clock · 10:30 Kolkata"** and the
  paragraph under it states *"Demo mode is playing a school day: Thursday 10:30 in Kolkata, while the real time is
  19:22. Every status on this page follows the simulated clock, never the browser's."* With a real clock it reads
  **"Live clock · 10:30 Kolkata"**.

The states now render as follows (each one rendered in a real DOM by §3b of the harness):

| Moment | State | What the rail says |
| --- | --- | --- |
| Thu 07:30 | `before-school` | **Before the first bell · 07:30** — "Thursday starts at 08:00 (Zero period) — in 30 min." |
| Thu 08:20 | `in-progress` | **Zero period in progress · ends at 09:00** — "40 min left of 08:00–09:00." |
| Thu 09:15 | `in-progress` | **P1 in progress · ends at 09:40** — "25 min left of 09:00–09:40." · cover chip **Running now** |
| Thu 10:30 | `in-progress` | **P3 in progress · ends at 11:00** — "30 min left of 10:20–11:00." · live card *Physics · 11-D Science* |
| Thu 11:50 | `between-periods` | **Break · 11:50** — "P4 ended at 11:40 · P5 starts at 12:00 (in 10 min)." |
| Thu 19:22 | `after-school` | **After the last bell · 19:22** — "Thursday finished at 14:20 · the next school day is Friday 11 Dec." |
| Sun 13 Dec | `weekly-off` | **Sunday is not a school day** — "The next school day is Monday 14 Dec, starting at 08:00." |
| Fri 25 Dec | `holiday` | **Christmas · Friday** — "25 Dec is a school holiday, so no period runs. The next school day is Saturday 26 Dec." |
| Fri 11 Dec 10:30 | `in-progress`, teacher free | **Live now · free period** — the school is in P3; this teacher's one Friday period ended at 09:00 |

### Weekly statistics (T13–T17)

* **`src/lib/teacherStats.js` (new)** computes the week once, in `TeacherLayout`, and shares it between the
  overview, the timetable, the homework list, the substitutions page and the profile. Every figure carries its
  denominator in a `title`, and the equations are printed on screen (§4).
* The four KPIs now read: **"Periods this week 15 · 14 yours · 1 cover · 2.5 per school day"**;
  **"Today · Thu 3 · P3 now · 1 to come · 1 taught · 2 h of teaching"**;
  **"Covering for others 1 · 1 covered · 1 of your 15 periods"**;
  **"Classes taught 4 · 1 subject · 1 covered · 11-A Science, 11-D Science, 12-A Science, 12-D Science"**.
* A new card, **"Your week in numbers"**, prints `Periods on the board 15 = 14 yours + 1 cover`,
  `Days you teach 6 of 6`, `Average per school day 2.5 = 15 ÷ 6`, `Average per teaching day 2.5 = 15 ÷ 6`,
  `Ended this week 11 of 15 (73%)`, `Still to come 4 periods`, `Classes of your own …`, `Classes you cover 8-A`,
  `Subjects of your own Physics`, `Subjects while covering Computer Science`,
  `Teaching time 11 h 20 across the week`, `Reconciliation own + cover = total ✓`, followed by the two denominator
  sentences in words. Rows that could not run (a non-working weekday, or a period that class has no bell for) are
  counted **out** and reported in a warning alert rather than folded into the totals.
* The capacity line is gone; the timetable header states what it actually knows — **"15 periods · 6 of 6 days ·
  9 bell rows"** — with a tooltip explaining that the grid runs on the *union* of the teacher's five class
  schedules and that every filled cell is timed on its own class's schedule.

### Today's timetable (T18–T20)

* The day card is titled **"Today · Thursday 10 Dec"**, subtitled **"3 periods · 2 yours · 1 cover ·
  09:00–11:40"** and chipped **"1 taught · 1 now · 1 to come"**.
* Rows are sorted by **start time** (`sortChronologically`), each showing `09:00–09:40`, `40 min`, the subject
  chip, the class-section, the room (from `sm` up), a cover arrow when the period is one they are covering, and a
  state chip: **Taught**, **Now · 30 min left**, **Up next**. Every row's `title` carries
  `P1 · 09:00–09:40 · 40 min · Taught · you are covering this period · no note yet`.
* A closed day renders its own state instead of a schedule: **"Sunday is not a school day"**, **"Christmas ·
  school holiday"**, or **"No periods today"** with *"Your next class is on Friday — 1 period."* and an
  **Open my week** action. A cancelled *slot* is not a state this data model has; a withdrawn cover is a
  substitution status and is shown as such (§4).

### Substitutions (T21–T24)

* `db.applySubstitution(slot, substitute, { reason })` now writes a real `timetable_substitutions` row in **both**
  modes (`status: 'assigned'`, `reason` from the argument or from the absence record via `absenceReasonFor`,
  `assigned_by` from the live session or `demoActor()`); `clearSubstitution` sets `status: 'cancelled'` and never
  deletes history. The substitute desk passes the recorded absence reason through, so it reaches the teacher's card.
* `db.listSubstitutions({ substituteId, absentId, slotId, includeCancelled })` and `db.mySlots(profile)` give the
  portal one source; `teacherCovers()` joins those records to the same board rows the timetable uses, so the card
  and the board cannot disagree. A record whose slot has been moved or deleted is reported as **off the board** —
  *"No longer on the board — the office assigned this cover, but the period it pointed at has since been moved or
  removed. Ask the office to confirm it — nothing here was invented to fill the gap."* — rather than dropped.
* Each card now shows, verified on the seeded cover: status chip **Covered**, `09:00–09:40`, **8-A**,
  `Computer Science · P1`, **"Thursday 10 Dec · ended 1 h 30 ago"**, **CS Lab**,
  **"Standing in for Vikram Malhotra — Casual leave"**, and *"Assigned just now · assigned"* with the tooltip
  `Assigned 10 Dec 2026 · 10:30 Kolkata`.
* Status is derived, never asserted: `cancelled` from the record; otherwise `completed` for an occurrence earlier
  this week or a bell that has rung; `active` while the bell runs; `upcoming` otherwise. Cards are grouped under
  **Still to come**, **Already covered** and **Released by the office**, sorted by date and bell; the header chip
  reads **"0 to come · 1 covered"** with the full breakdown in its tooltip. The page states its own derivation:
  *"Read from the same 15 board rows as your timetable, joined to the office's cover records. The board repeats
  weekly and stores a weekday rather than a date, so each cover is shown against this week's occurrence of that
  weekday — today is Thursday 10 Dec."*
* The overview banner and the page read the same list: **"Covering 1 period today"** with the row
  `Covered · 09:00–09:40 · Comp. Sci. · 8-A · CS Lab · for Vikram Malhotra` and the line *"Today's cover is
  already taught."* — a cover that has run is never presented as still to come.

### Notifications (T25–T31)

* `pushNotification` puts `link`, `class_section` and any structured detail inside **`payload`** (the columns do
  not exist) and returns `shapeNotification(row)`, which reads them back — so live writes succeed and demo rows
  carry the same shape. `supabase/migrations/0011_notification_state.sql` (new) adds `notices_own_update` and
  `notices_own_delete` RLS policies plus a column-level `grant update (read_at)`, so mark-as-read and delete work
  against the real database and only on one's own rows.
* `listNotifications` and `markAllNotifications` share one `forMe(row, role, profile)` predicate — audience,
  `user_id`, **or** a class the caller holds — and "Mark all as read" selects candidates then updates only the rows
  that pass it, so **other people's notices are untouched** (asserted in §7 of the harness). Its tooltip says so:
  *"Mark your 1 unread notice as read — notices addressed to other people are left alone."*
* Clicking a notice marks it read and **navigates to the record** (`ntf-1` → `/teacher/substitutions`); a notice
  with no target says **"No record to open"** rather than doing nothing silently.
* Every timestamp is read in the school timezone: `Cover · 1h ago · 10 Dec 09:30` with
  `title="10 Dec 2026 · 09:30 Kolkata"`, a header line **"Notification · Kolkata"**, and a footer
  **"1 addressed to you · 1 unread · Times in Kolkata"**.
* A substitution notice carries a derived state chip — **Upcoming today · P1 at 09:00**, **Running now · P1**,
  **Covered today · P1** (*"The bell ended at 09:40."*), **Covered · Thu P1** for an occurrence earlier this week,
  or **Cover released** — computed from the notice's `payload` against the school clock, never from the wording of
  the title. The seeded **"Cover 8-A · Thursday P1"** therefore reads **Covered today · P1** at 10:30.
* One feed for the badge and the panel: `useNotifications` returns `reload`, `AppShell` passes it as
  `onCountChange`, and the dead `{ enabled: demoOn || true }` is gone. The avatar reads `KIND_LABEL[n.kind]` —
  initials **"C"**, tooltip **"Cover"** — instead of the raw record key.

### Privacy (T32–T34)

* `useSchoolData` is role-scoped: a teacher loads **their own slots** (`db.mySlots`), **their own cover records**
  (`db.listSubstitutions({ substituteId })`), sections, settings, bell schedules and holidays — and no longer the
  student directory, the teacher directory, class access codes, the absence register, the audit log,
  administrators or sessions. The admin and student branches load what their screens use.
* `slotsForTeacher` / `isOwnSlot` / `isCoverSlot` in `teacherStats.js` are the single ownership rule;
  `TeacherPortal` and `CommandPalette` both use it, and the palette's duplicate matcher was deleted. Search can no
  longer widen what a teacher sees.
* `setHomework` resolves the caller (`caller(null)`) and the demo store refuses a note on a slot that is not the
  caller's (unless they are an admin), matching `slots_teacher_note` + `guard_slot_note()`. The drawer states it:
  *"You are standing in for this period — Vikram Malhotra is off — Casual leave. The class teacher or the office
  publishes notes for 8-A; yours would be refused by the school's own permissions, so the field is read-only here
  rather than failing when you save."* — with **Save note** disabled and the textarea `readOnly`.
* Asserted in §14 of the harness: the store holds 2,400+ rows belonging to other teachers and none is rendered; no
  staff directory, class code or register reaches the page; only the three groups this teacher belongs to are
  listed; the profile shows their own name, email and staff id, and nobody else's workload.

### Navigation, functionality and narrow screens (T35–T40)

* `TeacherHomework.save` has the same `try`/`catch` as the timetable page and reports
  `Could not save — <the school's reason>`.
* `Topbar` signs out through the context's `signOut()`, the same path the sidebar uses, then navigates.
* `Stat` gained `hint` (printed from `sm` up, and in `title` at every width) and `title`, so a figure can carry its
  definition without crowding a phone grid.
* The rail's up-next row names the **class** always and the room from `sm` up, with the bell and duration in its
  tooltip; its eyebrow reads **"Up next · 1 still to come of 3 today"** and, on a closed day,
  **"Up next · nothing runs on Sunday"**.
* Today's rows wrap (`flex-wrap gap-x-2.5 gap-y-1.5`) instead of overflowing a 320 px card; the notification panel
  is `w-[min(420px,calc(100vw-24px))]`; cover cards, the day list and the week card all carry `min-w-0` with
  `truncate` on every free-text span. Nothing was restyled: the same tokens, chips, cards and board are used.
* Verified working in a DOM (§8 of the harness): Overview, My Timetable, Homework & Notes, Substitutions,
  My Class Groups, Profile, the command palette (open, search, Escape), theme switching and back, the account
  menu, sign out, the notification bell, its three filters, mark-as-read, mark-all-as-read, delete, and
  click-through to the record.

---

## 3. Files changed

| File | Change |
| --- | --- |
| `src/lib/schoolClock.js` | **New.** The shared clock: `DAY_STATE`, `SLOT_STATE`, `SUB_STATUS` (+ metadata), `weekIndexOf`, `periodName`, `minutesOfDay`, `fmtHHMM`, `durationLabel`, `rowsForSections`, `orderRows`, `runningBell`, `nextSchoolDayKey`, `dayPlan`, `planSummary`, `slotWindow`, `sortChronologically`, `slotState`, `occurrenceOf`, `substitutionView`, `sortSubstitutions`. |
| `src/lib/teacherStats.js` | **New.** `isOwnSlot`, `isCoverSlot`, `slotsForTeacher`, `teacherWeek`, `teacherCovers`, `coverDate` — the week and the cover list, each with its denominator and its prose. |
| `src/lib/calendar.js` | Added `holidayOn(rows, dateKey)` (honours `ends_on` and `CLOSING_KINDS`) so the clock can see a published closure. |
| `src/lib/supabase.js` | `decorateLiveSlots` + `absenceReasonFor`; `mySlots(profile)`; `listSubstitutions({...})`; `applySubstitution(slot, substitute, { reason })` and `clearSubstitution` write real `timetable_substitutions` rows in demo *and* live mode; `shapeNotification` / `caller` / `forMe` / `canDeleteNotice`; `pushNotification` carries `link` in `payload`; `listNotifications`, `markAllNotifications`, `deleteNotification` scoped per person; `setHomework` refuses a note on a slot the caller does not hold. |
| `supabase/migrations/0011_notification_state.sql` | **New.** `notices_own_update`, `notices_own_delete`, `revoke update` + `grant update (read_at)` on `public.notifications` for `authenticated`. |
| `src/lib/pitchStore.js` | Seeded cover and notices carry `link`, `payload`, `room`, `absent_teacher_name`, `assigned_by`; `SEED_VERSION` 8 → 9 so an existing `localStorage` demo reseeds. |
| `src/hooks/useSchool.jsx` | Role-scoped loading; `data` gained `substitutions` and `holidays`; a teacher no longer receives the student directory, codes, register, audit log, admins or sessions. |
| `src/context/AppContext.jsx` | Holiday-aware `useChronoClock` (`firstSchoolDay`, roll-forward to the next school day, `jumpTo` pins and shows the clock); the provider loads and exposes `holidays`; `isWorkingDay` accounts for closures. |
| `src/pages/TeacherPortal.jsx` | `TeacherLayout` computes one `plan`, one `week` and one `covers` list and shares them; overview, timetable, homework, substitutions and profile rewritten onto them; `clockChip`; `CoverCard`; note-drawer permissions; `pl()` plurals. |
| `src/components/timetable/Board.jsx` | `DayRows` — the reference's row-per-period day list, driven by `dayPlan` and the shared `SLOT_STATE_META` words; `PeriodCard` times a filled cell on its own class's schedule; a closed day lists nothing. |
| `src/components/shell/NotificationPanel.jsx` | Timezone-stamped timestamps, `coverTag`, click-through navigation, per-item and bulk read with error reporting, delete, one shared feed (`onCountChange`), readable avatar labels. |
| `src/components/shell/AppShell.jsx` | One notification feed for badge and panel; dead `enabled` expression removed; account-menu sign-out uses the context. |
| `src/components/shell/CommandPalette.jsx` | Uses the shared `slotsForTeacher`; the duplicated matcher is gone. |
| `src/components/ui/primitives.jsx` | `Stat` gained `hint` and `title`. |
| `src/pages/Admin/AdminSection.jsx` | The master-timetable `DayRows` is handed a real `dayPlan`, so holidays and weekly offs are honoured there too — no other admin behaviour changed. |
| `src/pages/Admin/SubstituteTab.jsx` | Passes the recorded absence `reason` to `applySubstitution` so it reaches the teacher's cover card. |
| `scripts/teacher-render.mjs` | **New.** 243-check render harness for the teacher portal (`DUMP=1` prints every page as the signed-in teacher reads it). |
| `README.md` | Documents the clock service, the teacher arithmetic and the new harness. |
| `TEACHER_DASHBOARD_AUDIT.md` | **New.** This report. |

---

## 4. Calculation logic and definitions

**Day state** — `dayPlan` is the only place a state is decided, and the states are mutually exclusive:
`holiday` (a published closure covers today) → `weekly-off` (the weekday is not in `working_days`) →
`no-schedule` (no bell rows) → `before-school` (minutes < the first bell's start) → `in-progress` (a bell is
running) → `between-periods` (inside the day, in a gap, with a later bell) → `after-school` (minutes ≥ the last
bell's end). `runs` is true only for the in-day states, and `current`, `nextToday` and `previousToday` are `null`
when `runs` is false, so a closed day can never print a next bell.

**A period's times** — `slotWindow(slot)` looks the bell up in `periodsFor(slot.class_section)`: that section's own
active schedule, else the school-wide fallback. It returns `label` (through `periodName`, so period `0` reads
**"Zero period"**), `start`, `end`, `time` (`"11:00–11:40"`), `durationMinutes`, and `onSchedule: false` when the
class has no such bell — in which case no time is invented and the row is reported instead.

**Slot state** — `completed` when the day's minutes ≥ the bell's end, `live` when inside the bell, `upcoming` when
before it, `not-today` for any other weekday. "Taught" therefore means *this week's occurrence of that bell has
ended*; the school records no per-period attendance for staff, and every card that uses the word says so.

**The week** (`teacherWeek`):

| Figure | Definition |
| --- | --- |
| `total` | board rows matching `isOwnSlot \|\| isCoverSlot`, on a configured working day |
| `own` / `cover` | `teacher_id === profile.id` (or `teacher_name === profile.full_name`) / `is_substitution && substitute_teacher_name === profile.full_name` |
| `schoolDays` | `working_days.length` — **6** here (Monday…Saturday) |
| `teachingDays` | distinct weekdays on which they hold ≥ 1 row — **6** |
| `freeDays` | `schoolDays − teachingDays` |
| `perSchoolDay` | `total ÷ schoolDays` → **2.5 = 15 ÷ 6** |
| `perTeachingDay` | `total ÷ teachingDays` → **2.5 = 15 ÷ 6** (differs as soon as a teacher has a free day) |
| `completedThisWeek` | rows whose bell has rung **today or on an earlier working day** of this week → 11 at 10:30, 13 at 19:22 |
| `remainingThisWeek` | `total − completedThisWeek` |
| `minutesTeaching` | Σ `durationMinutes` of the counted rows → **680 = 11 h 20** |
| `classesTaught` / `classesCovered` | distinct sections on own rows / on cover rows → 4 and 1 (8-A) |
| `subjectsTaught` / `subjectsCovered` | distinct subjects on own rows / on cover rows → Physics, and Computer Science while covering |
| `byDay` | per configured weekday: `total`, `own`, `cover`, `teaches` |
| `bySubject` | per subject: `total`, `own`, `cover` — the profile's workload list |
| `offBoard` / `offSchedule` | rows on a weekday the school does not run / rows whose class has no such bell — **excluded** from every figure and reported separately |
| `reconciles` | `own + cover === total` — printed on screen as `own + cover = total ✓` |

**Covers** (`teacherCovers`) — the board rows flagged `is_substitution` for this teacher, each joined to its
`timetable_substitutions` record by `slot_id`, plus any record naming them whose slot is no longer on the board
(`offBoard: true`). Status: `cancelled` if the record says so; else `completed` if this week's occurrence of that
weekday is earlier or the bell has ended; `active` while the bell runs; `upcoming` otherwise.
`occurrenceOf(day, todayKey)` converts the board's weekday into **this week's date**
(`Thursday → 2026-12-10 → "10 Dec"`), which is why a date can be shown at all — and why the page states that it is
derived.

**Notifications** — `forMe(row, role, profile)` holds when the row's audience is the caller's role **and**
(`user_id` is null or the caller's, **or** `class_section` / `payload.class_section` is a class the caller holds).
`canDeleteNotice` allows the addressee, or an admin. `coverTag(notice, { now, todayKey })` derives
upcoming / running / covered / released from `payload.day`, `payload.period`, `payload.class_section` and
`payload.status` against the same clock — never from the wording of the title.

**Timezone** — `nowInTimezone()` returns a Date whose local fields read the school's wall clock; every key, label
and relative time is produced from it (`dateKeyOf`, `formatKey`, `formatTimeInZone`, `formatDateTimeInZone`,
`relativeLabel`, `zoneLabel`). Nothing reads `new Date().toISOString().slice(0, 10)`.

---

## 5. Tests performed

`scripts/teacher-render.mjs` — **PASSED · 243 checks**. The real `App`, `AppProvider`, router, demo store and
components are mounted in jsdom, signed in as `neelam.kaur@chronocampus.edu.in`, with the clock pinned to
Thursday 10 Dec 2026 10:30 IST so every assertion is deterministic. Each expectation is recomputed from the
records in the store and compared with what the DOM says. The per-section counts are for that pinned run: a few
checks are conditional on the data (a covered period, a notice with a link, a subject taught only while covering)
and are skipped when the school has none.

| § | Scope | Checks |
| --- | --- | --- |
| 0 | Portal renders for the signed-in teacher; the day named with its date; navigation intact; no admin control offered | 6 |
| 1 | Weekly statistics — every KPI and every key/value row against `teacherWeek`, both denominators in words, reconciliation, day-by-day split, no dropped rows, no `NaN` | 20 |
| 2 | Today — count, day window as times, own/cover split, taught+now+upcoming = scheduled, chronological order, per-row duration/class/subject/room, state chips, cover arrow, each row timed on its own class's schedule, 11-D P4 = 11:00–11:40 | 17 |
| 3 | Chip vs rail vs plan — date and timezone in the tooltip, one state named, a running bell named only when it is theirs, four contradiction pairs asserted impossible, no `23:59`/`undefined`/`NaN` | 14 |
| 3b | Nine moments rendered from a forced plan (before school, during, between bells, after school, Sunday, Christmas, a free Friday, an empty timetable) — state, next school day, nothing announced on a closed day, a school-wide bell with none of theirs called a free period | 23 |
| 4 | My Timetable — period/day/bell-row counts, one titled cell per period timed on its own schedule, zero period named, live day marked, no colleague's cell; the note drawer opens, names class/day/bell/duration/room/holder, saves to the **record** and toasts; on a covered period it explains, disables **Save note** and makes the field read-only | 25 |
| 5 | Homework & Notes — blank count over own periods only, covered periods counted apart, per-group published counts, a subject taught only while covering labelled, all 15 rows listed, ordering by day then bell inside each group | 9 |
| 6 | Substitutions — provenance sentence, weekday→date derivation stated, chip counts and breakdown, and 13 assertions on the seeded cover card (class, subject, bell, day+date, times+duration, original teacher, reason, room, status, "ended 1 h 30 ago", never upcoming once run, assignment timestamp in IST); board and page hold the same rows | 18 |
| 6b | Assigning a second cover (writes a `timetable_substitutions` row, appears on the page, grouped as still to come, carries the reason, notifies the teacher, counted on top of their own periods) and taking it back (`status: 'cancelled'`, moved to **Released by the office**, no longer upcoming, board agrees) | 12 |
| 7 | Notifications — badge equals their unread count, panel lists only theirs, other audiences' notices absent, filters, absolute + relative timestamps in IST, readable avatar, a cover notice labelled and never upcoming once run, mark-as-read, mark-all-as-read (theirs cleared, **other people's untouched**), badge follows the panel, unread filter empties, click-through navigates and marks read, delete removes exactly one record, Escape closes | 27 |
| 8 | Navigation — six routes open their own pages; the palette opens, searches, respects ownership and closes on Escape; the theme toggles both ways; the account menu names the teacher and signs out to the login screen, and signing back in restores the same portal | 25 |
| 9 | **No periods today** — KPI 0, empty state with a way to the week, the rest of the week intact, no banner or cover invented, no `NaN` | 8 |
| 9b | **A cover whose slot was deleted** — still shown, marked *No longer on the board*, asks the office to confirm, no period invented | 3 |
| 10 | **No periods this week** — week 0, averages unavailable (`—`, never `0` or `NaN`), classes 0, cover 0, reconciliation holds, and honest empty states on the timetable, homework and substitutions pages | 9 |
| 11 | **Several covers at once** (one each on Monday, Wednesday and Friday plus the seeded Thursday) — all listed, grouped behind and ahead of the clock, none duplicated, each with its own day and date, counted on top of their own periods, banner and page agree | 7 |
| 12 | **No notifications** — no badge, honest empty state, mark-all disabled, footer `0 addressed to you · 0 unread` | 5 |
| 13 | **Restored demo school** — cover record, notices and badge return; KPIs reconcile; the colleague's name is back on the card | 6 |
| 14 | **Privacy** — 2,400+ foreign rows in the store and none rendered; no directory, codes or register; only their three groups; their own profile and workload; the school day from the same clock | 9 |

Also re-run and still green: `scripts/dashboard-integrity.mjs` (**101**) and `scripts/dashboard-render.mjs`
(**95**) — the admin dashboard's behaviour is unchanged; `npx vite build` clean after every batch. The nine clock
states and the week's arithmetic were additionally verified directly against `schoolClock.js` / `teacherStats.js`
outside the DOM: the table in §2 and the figures in §4 are that output.

---

## 6. Remaining limitations

1. **Migration `0011` is not applied.** No Supabase project is reachable from this sandbox, so
   `supabase/migrations/0011_notification_state.sql` is written and reviewed but unexecuted. Until it runs in the
   school's project, mark-as-read and delete work in demo mode only; live writes will be refused by the existing
   `revoke update` on `public.notifications`.
2. **`notices_write` is still `with check (true)`.** Any authenticated user can insert a notification row in live
   mode. Tightening it needs a decision about which client paths publish notices (the `notify_substitution()`
   trigger runs as definer and is unaffected), so it is reported rather than guessed at.
3. **The demo clock never plays a closed day.** Outside school hours it simulates, and it now deliberately skips
   weekly offs and published holidays, so in demo mode a teacher cannot see the holiday, Sunday, before-school or
   after-school states on their own screen. They are covered by rendering `LiveRail` from a forced plan (§3b) and
   appear naturally in live mode.
4. **"Completed" is derived, not recorded.** The schema has no per-period register for staff, so a period is
   "taught" when its bell has rung. A teacher who was off and not covered still shows as taught; every screen that
   uses the word says so in its own copy.
5. **Covers resolve to a weekday, not a date.** `timetable_slots` repeats weekly and stores `day`, so a cover's
   date is *this week's* occurrence of that weekday. A record kept from an earlier week would be read as this
   week's; the substitutions page states the derivation in its intro line. Dating substitution records properly is
   a schema change beyond this brief.
6. **`todayName`'s Sunday clamp remains** in `AppContext` because `AdminSection` and `StudentPortal` still filter
   the board with it; changing it would alter two portals outside this brief. No teacher page reads it — they all
   use `plan.dayName` / `plan.dateKey`.
7. **`weekCapacity(periods)`** is still one schedule × the configured days. It is no longer shown to a teacher (the
   capacity line was replaced by the bell-row count), but the admin master timetable still uses it, and a true
   capacity needs the union of every section's own schedule.
8. **No browser in this sandbox**, so requirement 8 was verified by inspection and DOM structure rather than by
   measuring pixels: breakpoints, `min-w-0` / `truncate` / `shrink-0` pairs, wrap behaviour, portal positioning and
   the panel's `min(420px, 100vw − 24px)` were reviewed, and the two overflow risks found were fixed (**T39**,
   **T40**). `scripts/shot.mjs` (a Chrome on `:9222`) remains the way to confirm visually.
9. **`vite.config.js` keeps `server.allowedHosts: ['.e2b.app']`** from the earlier task so the sandbox preview
   works. It is a dev-server setting only and can be removed for production hosting.
10. **Name-based matching still exists as a fallback.** `isOwnSlot` accepts `teacher_name === profile.full_name`
    because imported boards can lack a `teacher_id`; two staff sharing a name would see each other's rows. The rule
    now lives in one place (`teacherStats.js`) so it can be tightened to ids alone once every row carries one.
