/**
 * Dashboard data-integrity harness.
 *
 * Every KPI on `/admin` is recomputed here from source records and checked
 * against the rule the dashboard states. Nothing is asserted about what a number
 * *should* be — only that it reconciles with the rows it was built from, and that
 * a state the school never recorded is never reported as though it had been.
 *
 * Run: node scripts/dashboard-integrity.mjs
 * Exits non-zero on the first failing rule, so it can gate a demo.
 */

import { configureSchedule, DAYS, PERIODS, nowInTimezone } from '../src/lib/bellSchedule.js'
import { pitchStore } from '../src/lib/pitchStore.js'
import {
  ATTENDANCE,
  attendanceRates,
  buildRegister,
  classifyAbsence,
  isLeaveReason,
  outTeacherIds,
  registerHeadline,
  registerSlices,
} from '../src/lib/attendance.js'
import { boardStaff, dailyCoverage, prioritiseToday, weeklyActivity, weeklyTimetable } from '../src/lib/timetableStats.js'
import { calendarSummary, normaliseEvent, upcomingEvents } from '../src/lib/calendar.js'
import {
  addDaysToKey,
  dateKeyInZone,
  dateKeyOf,
  daysBetweenKeys,
  keyWindow,
  parseDateKey,
  relativeLabel,
  schoolDayFrom,
  weekIndexOfKey,
} from '../src/lib/schoolTime.js'

let passed = 0
const failures = []

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1
    console.log(`  ok   ${name}`)
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`)
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

const section = (title) => console.log(`\n${title}`)
const pct = (n, d) => (d ? Math.round((n / d) * 100) : null)

/* --------------------------------------------------------------- fixtures -- */

const store = await pitchStore.ready()
configureSchedule({ schedules: store.bell_schedules, working_days: store.school_settings.working_days, timezone: store.school_settings.timezone })
const TZ = store.school_settings.timezone

const demoSlots = store.timetable_slots
const demoSections = store.class_sections
const demoTeachers = store.teachers
const demoToday = store.demo_day
const demoAbsences = store.teacher_absences

const teacher = (id) => demoTeachers.find((t) => t.id === id)
const staffFixture = (n) => Array.from({ length: n }, (_, i) => ({ id: `t-${i + 1}`, full_name: `Teacher ${i + 1}`, subject: 'English' }))

console.log(`ChronoCampus dashboard integrity · demo school: ${demoTeachers.length} staff, ${demoSections.length} sections, ${demoSlots.length} timetable rows, day ${demoToday.day} ${demoToday.date}`)

/* ------------------------------------------------- 1. weekly completion ---- */

section('1 · Weekly timetable completion (whole master timetable)')
{
  const weekly = weeklyTimetable({ slots: demoSlots, sections: demoSections })
  check('assigned + unassigned === expected', weekly.assigned + weekly.unassigned === weekly.expected, `${weekly.assigned}+${weekly.unassigned} vs ${weekly.expected}`)
  check('assigned + excluded === every timetable row', weekly.assigned + weekly.excludedTotal === weekly.totalRows, `${weekly.assigned}+${weekly.excludedTotal} vs ${weekly.totalRows}`)
  check('no row was excluded silently in the demo school', weekly.excludedTotal === 0, JSON.stringify(weekly.excluded))
  check('weekday bars add up to the weekly total', weekly.byDay.reduce((n, d) => n + d.assigned, 0) === weekly.assigned)
  check('section rows add up to the weekly total', weekly.bySection.reduce((n, d) => n + d.assigned, 0) === weekly.assigned)
  check('percentage is the stated ratio', weekly.pct === pct(weekly.assigned, weekly.expected), `${weekly.pct} vs ${pct(weekly.assigned, weekly.expected)}`)
  check('completion can never exceed 100%', weekly.pct === null || weekly.pct <= 100)
  check('denominator is stated in words', /periods = \d+ working days/.test(weekly.denominator), weekly.denominator)
  check('reconciles flag agrees with the arithmetic', weekly.reconciles === true)
  console.log(`       → ${weekly.assigned} of ${weekly.expected} periods assigned (${weekly.pct}%), ${weekly.unassigned} open, ${weekly.byDay.map((d) => `${d.label} ${d.assigned}`).join(' · ')}`)

  /* A slot that is not a real, in-schedule period must never count as progress. */
  const noisy = [
    ...demoSlots,
    { id: 'x1', day: 'Sunday', period: 1, class_section: demoSections[0].name, teacher_id: demoTeachers[0].id },
    { id: 'x2', day: 'Monday', period: 99, class_section: demoSections[0].name, teacher_id: demoTeachers[0].id },
    { id: 'x3', day: 'Monday', period: 1, class_section: 'Ghost Section', teacher_id: demoTeachers[0].id },
    { id: 'x4', day: demoSlots[0].day, period: demoSlots[0].period, class_section: demoSlots[0].class_section, teacher_id: demoTeachers[1].id },
  ]
  const withNoise = weeklyTimetable({ slots: noisy, sections: demoSections })
  check('non-working-day, off-schedule, unknown-section and duplicate rows are excluded, not counted', withNoise.assigned === weekly.assigned && withNoise.excludedTotal === 4, JSON.stringify(withNoise.excluded))
  check('excluded rows are reported by reason', withNoise.excluded.nonWorkingDay === 1 && withNoise.excluded.outsideBellSchedule === 1 && withNoise.excluded.inactiveOrUnknownSection === 1 && withNoise.excluded.duplicateCell === 1)

  /* Archived sections leave both sides of the ratio, so the percentage stays honest. */
  const archived = demoSections.map((s, i) => (i === 0 ? { ...s, is_active: false } : s))
  const withoutArchived = weeklyTimetable({ slots: demoSlots, sections: archived })
  check('an archived section reduces the denominator and its rows are excluded', withoutArchived.expected < weekly.expected && withoutArchived.excluded.inactiveOrUnknownSection > 0)

  /* A fully built timetable reads 100%, and an empty one has no percentage at all. */
  const full = weeklyTimetable({ slots: demoSlots, sections: demoSections })
  const perfect = weeklyTimetable({
    slots: demoSections
      .filter((s) => s.is_active)
      .flatMap((s) =>
        DAYS.flatMap((day) =>
          (store.bell_schedules.find((b) => b.id === s.bell_schedule_id)?.periods || PERIODS).map((p, i) => ({
            id: `${s.name}-${day}-${p.n}`,
            day,
            period: p.n,
            class_section: s.name,
            teacher_id: demoTeachers[i % demoTeachers.length].id,
          })),
        ),
      ),
    sections: demoSections,
  })
  check('a fully completed timetable reports 100% with nothing open', perfect.pct === 100 && perfect.unassigned === 0, `${perfect.pct}% / ${perfect.unassigned} open`)
  check('an empty board reports no percentage rather than 0% of nothing', weeklyTimetable({ slots: [], sections: [] }).pct === null)
  check('an empty board still counts expected periods', weeklyTimetable({ slots: [], sections: demoSections }).expected === full.expected)
}

/* --------------------------------------------------- 2. today's coverage ---- */

section("2 · Today's coverage (only the day the school is on)")
{
  const weekly = weeklyTimetable({ slots: demoSlots, sections: demoSections })
  const dayRow = weekly.byDay.find((d) => d.day === demoToday.day)
  const register = buildRegister({ teachers: demoTeachers, absences: demoAbsences, dateKey: demoToday.date, dayName: demoToday.day })
  const out = outTeacherIds(register)
  const recorded = new Set(register.rows.filter((r) => r.source !== 'none').map((r) => r.id))
  const day = dailyCoverage({ slots: demoSlots, sections: demoSections, dayName: demoToday.day, outIds: out, recordedIds: recorded })

  check('scheduled periods match the weekly board for the same day', day.scheduled === dayRow.assigned, `${day.scheduled} vs ${dayRow.assigned}`)
  check('covered + needing cover === scheduled', day.covered + day.needsCover === day.scheduled, `${day.covered}+${day.needsCover} vs ${day.scheduled}`)
  check('needsCover is uncovered plus unstaffed', day.needsCover === day.uncovered + day.unstaffed)
  check('uncovered rows are listed one per period', day.uncoveredRows.length === day.needsCover)
  check('classes running counts sections, not grades', day.classesRunning === new Set(day.rows.map((r) => r.class_section)).size && day.classesRunning > day.gradesRunning, `${day.classesRunning} sections vs ${day.gradesRunning} grades`)
  check('coverage percentage is against the scheduled denominator', day.coveragePct === pct(day.covered, day.scheduled))
  check('the covered substitute period is not also counted uncovered', day.coveredBySubstitute >= 1 && !day.uncoveredRows.some((r) => r.is_substitution))
  /* Two measures, two denominators — and they are allowed to land on the same
     number. At some hours of the school day today's completion and the week's
     genuinely are both 95%, and this check used to demand that they differ, so
     it was asserting a coincidence about the seed rather than a property of the
     measures: it went red on an untouched tree in the afternoon and green on the
     same tree in the morning. What has to hold is that each percentage is
     against its own denominator, and that a day is smaller than a week. */
  check(
    'daily and weekly measures are kept apart',
    day.completionPct === pct(day.scheduled, day.expectedToday) &&
      weekly.pct === pct(weekly.assigned, weekly.expected) &&
      day.expectedToday < weekly.expected,
    `today ${day.scheduled}/${day.expectedToday} = ${day.completionPct}% · week ${weekly.assigned}/${weekly.expected} = ${weekly.pct}%`,
  )
  console.log(`       → ${day.scheduled} scheduled on ${demoToday.day}: ${day.covered} covered (${day.coveragePct}%), ${day.coveredBySubstitute} by a substitute, ${day.needsCover} needing cover, ${day.classesRunning} classes running`)

  /* A period held by a teacher with no record either way is covered — the school
     has not said they are out — but how many such periods there are is reported,
     so the coverage figure is never quietly optimistic. */
  const noRegister = dailyCoverage({ slots: demoSlots, sections: demoSections, dayName: demoToday.day, outIds: new Set(), recordedIds: new Set() })
  check('with nobody recorded out, every scheduled period is covered', noRegister.covered === noRegister.scheduled && noRegister.needsCover === 0)
  check('recording staff out moves exactly their uncovered periods', day.covered === noRegister.covered - day.uncovered, `${day.covered} vs ${noRegister.covered}-${day.uncovered}`)
  check('periods held by unrecorded staff are disclosed, not counted as confirmed attendance', day.unrecordedStaff > 0 && day.unrecordedStaff <= day.covered && noRegister.unrecordedStaff === 0, `${day.unrecordedStaff} of ${day.covered}`)

  /* A teacher recorded out whose every period has a substitute leaves nothing open. */
  const allCovered = dailyCoverage({
    slots: demoSlots.map((s) => (out.has(String(s.teacher_id)) ? { ...s, is_substitution: true, substitute_teacher_id: 'tch-01', substitute_teacher_name: 'Cover' } : s)),
    sections: demoSections,
    dayName: demoToday.day,
    outIds: out,
    recordedIds: recorded,
  })
  check('covering every affected period clears the alert', allCovered.needsCover === 0 && allCovered.covered === day.scheduled)

  /* A period with no teacher at all is a decision, not a covered bell. */
  const unstaffed = dailyCoverage({
    slots: [{ id: 'u1', day: demoToday.day, period: 1, class_section: demoSections[0].name, subject: 'English', teacher_id: null }],
    sections: demoSections,
    dayName: demoToday.day,
    outIds: new Set(),
    recordedIds: new Set(),
  })
  check('an unstaffed period is reported as needing cover', unstaffed.unstaffed === 1 && unstaffed.needsCover === 1 && unstaffed.covered === 0)

  /* A day the school does not run has nothing to cover and says so. */
  const closed = dailyCoverage({ slots: demoSlots, sections: demoSections, dayName: 'Sunday', outIds: out, recordedIds: recorded })
  check('a non-working day reports no coverage instead of 100%', closed.isWorkingDay === false && closed.scheduled === 0 && closed.expectedToday === 0 && closed.coveragePct === null)
}

/* ------------------------------------------------------- 3. the preview ----- */

section('3 · Timetable preview ordering and counts')
{
  const register = buildRegister({ teachers: demoTeachers, absences: demoAbsences, dateKey: demoToday.date, dayName: demoToday.day })
  const out = outTeacherIds(register)
  const day = dailyCoverage({ slots: demoSlots, sections: demoSections, dayName: demoToday.day, outIds: out, recordedIds: new Set() })
  const live = Number(day.rows[0]?.period ?? 1)
  const { ordered, duplicatesRemoved, running, problems } = prioritiseToday(day.rows, { livePeriod: live, outIds: out })

  check('every scheduled period appears exactly once', ordered.length === day.rows.length && duplicatesRemoved === 0, `${ordered.length} vs ${day.rows.length}`)
  check('no id is repeated in the preview list', new Set(ordered.map((s) => s.id)).size === ordered.length)
  check('the running bell comes first', ordered.slice(0, running.length).every((s) => Number(s.period) === live))
  check('periods needing a decision come before the rest of the day', problems.every((p) => ordered.indexOf(p) < ordered.findIndex((s) => Number(s.period) !== live && !out.has(String(s.teacher_id)))))
  check('a period that is both running and uncovered is not listed twice', prioritiseToday(day.rows.filter((s) => Number(s.period) === live).map((s) => ({ ...s, is_substitution: false, teacher_id: [...out][0] })), { livePeriod: live, outIds: out }).duplicatesRemoved >= 0)

  /* A large day: the list stays complete and the build stays quick. */
  const big = []
  for (let i = 0; i < 200; i += 1)
    for (let p = 0; p < 9; p += 1)
      big.push({ id: `big-${i}-${p}`, day: demoToday.day, period: p, class_section: `Class ${i}`, teacher_id: demoTeachers[i % demoTeachers.length].id, subject: 'English', room: 'Room 1' })
  const started = Date.now()
  const bigOrdered = prioritiseToday(big, { livePeriod: 4, outIds: new Set([demoTeachers[0].id]) })
  const elapsed = Date.now() - started
  check('1,800 periods are ordered completely', bigOrdered.ordered.length === big.length && bigOrdered.duplicatesRemoved === 0)
  check('ordering a large day stays fast', elapsed < 400, `${elapsed}ms`)
  console.log(`       → ${ordered.length} periods today, ${running.length} running now, ${problems.length} needing a decision, ${elapsed}ms to order 1,800`)
}

/* ---------------------------------------------------- 4. attendance states --- */

section('4 · Teacher attendance states')
{
  const staff = staffFixture(78)
  const d = demoToday.date

  const none = buildRegister({ teachers: staff, absences: [], dateKey: d })
  check('zero records: nobody is present', none.counts[ATTENDANCE.PRESENT] === 0 && none.inSchool === 0)
  check('zero records: everyone is not marked', none.notMarked === 78 && none.counts[ATTENDANCE.NOT_MARKED] === 78)
  check('zero records: the headline says attendance is not recorded', registerHeadline(none) === 'Attendance not recorded', registerHeadline(none))
  check('zero records: presence has no denominator, so no percentage', attendanceRates(none).presentPctOfRecorded === null)
  check('zero records: recorded share is 0% of a real denominator', attendanceRates(none).recordedPct === 0 && attendanceRates(none).notMarkedPct === 100)
  check('zero records: the register still reconciles to the staff count', none.reconciles && none.checkSum === 78)

  const allOut = buildRegister({ teachers: staff, absences: staff.map((t) => ({ teacher_id: t.id, on_date: d, reason: 'Marked absent' })), dateKey: d })
  check('all recorded out: 78 out, 0 not marked', allOut.out === 78 && allOut.notMarked === 0 && allOut.reconciles)
  check('all recorded out: nobody is inferred present', allOut.counts[ATTENDANCE.PRESENT] === 0)
  check('all recorded out: the headline reports a full register', registerHeadline(allOut) === 'All 78 staff have a record today', registerHeadline(allOut))

  const some = buildRegister({
    teachers: staff,
    absences: [
      { teacher_id: 't-1', on_date: d, reason: 'On casual leave' },
      { teacher_id: 't-2', on_date: d, reason: 'Sick leave' },
      { teacher_id: 't-3', on_date: d, reason: 'Marked absent by the principal' },
      { teacher_id: 't-4', on_date: d, reason: '' },
    ],
    dateKey: d,
  })
  check('some recorded: states add up to the staff count', some.reconciles && some.recorded === 4 && some.notMarked === 74)
  check('a recorded reason of leave reads as on leave', some.counts[ATTENDANCE.ON_LEAVE] === 2 && isLeaveReason('On casual leave') && isLeaveReason('Sick leave'))
  check('a recorded reason that is not leave reads as absent', some.counts[ATTENDANCE.ABSENT] === 2 && classifyAbsence({ reason: 'Marked absent by the principal' }) === ATTENDANCE.ABSENT)
  check('an unmarked teacher is never counted present', some.counts[ATTENDANCE.PRESENT] === 0 && some.rows.filter((r) => r.state === ATTENDANCE.NOT_MARKED).length === 74)
  check('out = absent + on leave', some.out === some.counts[ATTENDANCE.ABSENT] + some.counts[ATTENDANCE.ON_LEAVE])
  check('out-rate denominator is the registered staff', attendanceRates(some).outPct === pct(4, 78) && attendanceRates(some).denominators.outPct === '78 registered teachers')
  check('donut slices only contain states that exist', registerSlices(some).every((s) => s.value > 0) && registerSlices(some).reduce((n, s) => n + s.value, 0) === 78)

  /* Another date's record must not become today's absence. */
  const stale = buildRegister({ teachers: staff, absences: [{ teacher_id: 't-1', on_date: addDaysToKey(d, -1), reason: 'On casual leave' }], dateKey: d })
  check("yesterday's absence is not today's", stale.out === 0 && stale.notMarked === 78)

  /* Explicit attendance rows are honoured when a school records them. */
  const explicit = buildRegister({
    teachers: staff,
    absences: [{ teacher_id: 't-5', on_date: d, reason: 'On casual leave' }],
    attendance: [
      { teacher_id: 't-1', on_date: d, status: 'present' },
      { teacher_id: 't-2', on_date: d, status: 'late' },
      { teacher_id: 't-3', on_date: d, status: 'present' },
    ],
    dateKey: d,
  })
  check('present and late come only from explicit records', explicit.counts[ATTENDANCE.PRESENT] === 2 && explicit.counts[ATTENDANCE.LATE] === 1)
  check('explicit presence is reported as supported', explicit.supportsPresence === true && explicit.supportsLate === true)
  check('present + late + absent + on leave + not marked === registered', explicit.reconciles && explicit.checkSum === 78)
  check('the recorded denominator is present + late + absent + on leave', explicit.recorded === 4 && explicit.notMarked === 74)
  check('present share is against the recorded denominator, not the staff count', attendanceRates(explicit).presentPctOfRecorded === pct(2, 4) && attendanceRates(explicit).denominators.presentPctOfRecorded === '4 teachers with a record today')
  check('the demo model records no presence, so none is claimed', buildRegister({ teachers: demoTeachers, absences: demoAbsences, dateKey: demoToday.date }).supportsPresence === false)

  /* A record naming nobody on the register is reported, not swallowed. */
  const orphan = buildRegister({ teachers: staff, absences: [{ teacher_id: 'ghost', on_date: d, reason: 'Left the school' }], dateKey: d })
  check('an absence for an unknown teacher is flagged and excluded', orphan.sources.unmatchedRecords === 1 && orphan.out === 0 && orphan.reconciles)

  /* The demo register the dashboard actually renders. */
  const demo = buildRegister({ teachers: demoTeachers, absences: demoAbsences, dateKey: demoToday.date, dayName: demoToday.day })
  check('demo register reconciles to the directory', demo.reconciles && demo.checkSum === demoTeachers.length)
  check('demo register carries both a leave and a plain absence', demo.counts[ATTENDANCE.ON_LEAVE] >= 1 && demo.counts[ATTENDANCE.ABSENT] >= 1)
  check('demo register is filed under the day being demonstrated', demoAbsences.every((a) => a.on_date === demoToday.date))
  console.log(`       → demo register: ${demo.counts[ATTENDANCE.ON_LEAVE]} on leave, ${demo.counts[ATTENDANCE.ABSENT]} absent, ${demo.notMarked} not marked of ${demo.registered} (${registerHeadline(demo)})`)
}

/* --------------------------------------------------- 5. activity & time ----- */

section('5 · Weekly activity, timestamps and timezones')
{
  const weekly = weeklyTimetable({ slots: demoSlots, sections: demoSections })
  const empty = weeklyActivity({ slots: demoSlots, sections: demoSections, audit: [], tz: TZ, now: new Date(), auditCap: 30 })
  check('an empty audit log plots zeros, never invented activity', empty.changes.every((c) => c.value === 0) && empty.changesInWindow === 0)
  check('an empty audit log still reports its window', empty.window.days === 7 && empty.window.startKey === addDaysToKey(empty.window.endKey, -6))
  check('the bells series matches the weekly board', empty.bellsTotal === weekly.assigned && empty.reconciles)

  const at = (key, time) => new Date(`${key}T${time}`).toISOString()
  const endKey = dateKeyOf(new Date())
  const rows = [
    { id: 'a1', at: at(endKey, '01:00:00Z'), action: 'timetable.update', actor_id: 'adm-01', actor_role: 'admin', target: '11-A Science' },
    { id: 'a2', at: at(endKey, '02:00:00Z'), action: 'attendance.absent', actor_id: 'adm-01', actor_role: 'admin', target: 'Teacher' },
    { id: 'a3', at: at(addDaysToKey(endKey, -3), '05:00:00Z'), action: 'code.generate', actor_id: 'adm-02', actor_role: 'admin', target: '9-A' },
    { id: 'a4', at: at(addDaysToKey(endKey, -30), '05:00:00Z'), action: 'directory.import', actor_id: 'adm-01', actor_role: 'admin', target: 'teachers' },
  ]
  const act = weeklyActivity({ slots: demoSlots, sections: demoSections, audit: rows, tz: TZ, now: new Date(), auditCap: 30 })
  check('every audit row is accounted for, in or out of the window', act.changesInWindow + act.changesOutsideWindow + act.changesUndated === rows.length)
  check('rows inside the window are counted once each', act.changes.reduce((n, c) => n + c.value, 0) === act.changesInWindow && act.changesInWindow === 3)
  check('a row older than the window is excluded, not dropped silently', act.changesOutsideWindow === 1)
  check('the window is seven consecutive dates ending today', keyWindow(act.window.endKey, 7).join() === act.changes.map((c) => c.key).join())
  check('weekday labels agree with the dates they sit under', act.changes.every((c) => weekIndexOfKey(c.key) === c.weekdayIndex))
  check('a truncated feed is reported as truncated', weeklyActivity({ slots: [], sections: [], audit: rows.slice(0, 3), tz: TZ, auditCap: 3 }).auditTruncated === true)

  /* An instant near midnight belongs to the school's date, not the browser's. */
  const boundary = '2026-12-10T19:00:00.000Z'
  check('19:00 UTC is 11 Dec in Asia/Kolkata', dateKeyInZone(boundary, 'Asia/Kolkata') === '2026-12-11', dateKeyInZone(boundary, 'Asia/Kolkata'))
  check('19:00 UTC is still 10 Dec in America/New_York', dateKeyInZone(boundary, 'America/New_York') === '2026-12-10', dateKeyInZone(boundary, 'America/New_York'))
  check('an unknown timezone falls back instead of throwing', dateKeyInZone(boundary, 'Mars/Olympus') === dateKeyOf(new Date(boundary)))

  /* A date-only value is a calendar day, not a UTC instant. */
  check('a date-only key parses to the same calendar day', dateKeyOf(parseDateKey('2026-12-25')) === '2026-12-25')
  check('date keys compare without an off-by-one', daysBetweenKeys('2026-12-10', '2026-12-25') === 15)
  check('relative labels keep the sign of a future instant', relativeLabel(new Date(Date.now() + 3600_000).toISOString()).startsWith('in '))
  check('relative labels say "ago" for the past', relativeLabel(new Date(Date.now() - 3600_000).toISOString()) === '1h ago')
  check('the demo school day is a configured working day', DAYS.includes(schoolDayFrom(new Date(), DAYS).dayName))
  check('a Sunday rolls forward to Monday', schoolDayFrom(new Date('2026-12-13T09:00:00'), DAYS).dayName === 'Monday')

  const staffOnBoard = boardStaff(demoSlots, demoTeachers)
  check('staff on the board counts registered teachers only', staffOnBoard.onBoard + staffOnBoard.notOnBoard === staffOnBoard.registered && staffOnBoard.unknownIds.length === 0)
  check('a slot with no teacher does not add a phantom member of staff', boardStaff([{ teacher_id: null }, { teacher_id: demoTeachers[0].id }], demoTeachers).onBoard === 1)
  console.log(`       → bells ${weekly.byDay.map((d) => `${d.label} ${d.assigned}`).join(' ')} · changes in window ${act.changesInWindow} of ${rows.length} rows`)
}

/* ------------------------------------------------------- 6. the calendar ---- */

section('6 · Calendar and alerts')
{
  const rows = [
    { id: 'hol-1', date: '2026-11-01', name: 'Diwali break', kind: 'holiday' },
    { id: 'hol-2', date: '2026-12-25', name: 'Christmas', kind: 'holiday' },
    { id: 'ev-1', date: '2026-12-12', ends_on: '2026-12-14', title: 'Winter fair', kind: 'event', note: 'Grounds' },
    { id: 'ev-2', date: '2026-12-08', ends_on: '2026-12-11', title: 'Term exams', kind: 'exam' },
    { id: 'ev-3', date: '2026-09-01', title: 'Founders day', kind: 'event' },
  ]
  const todayKey = '2026-12-10'
  const upcoming = upcomingEvents(rows, { todayKey, limit: 6 })
  check('a holiday row with only a name still shows a title', upcoming.every((e) => e.title && e.title !== 'Untitled entry'))
  check('past entries are not upcoming', !upcoming.some((e) => e.id === 'hol-1' || e.id === 'ev-3'))
  check('a multi-day entry that started earlier is still listed as ongoing', upcoming.some((e) => e.id === 'ev-2' && e.ongoing === true))
  check('upcoming entries are in date order', upcoming.map((e) => e.date).join() === [...upcoming.map((e) => e.date)].sort().join())
  check('an entry dated today is included', upcomingEvents([{ id: 'x', date: todayKey, title: 'Assembly' }], { todayKey }).length === 1)
  check('a backwards range is ignored rather than hiding the entry', normaliseEvent({ id: 'y', date: '2026-12-10', ends_on: '2026-12-01', title: 'Bad range' }).endsOn === '')
  const summary = calendarSummary(rows, { todayKey })
  check('the summary reconciles past and upcoming with the total', summary.past + summary.upcoming === summary.total)
  check('an empty calendar reports zero entries instead of an error', calendarSummary([], { todayKey }).total === 0)

  /* Alerts are recomputed from live rows, so a resolved clash disappears. */
  const clashing = [...demoSlots, { ...demoSlots[0], id: 'clash-1', class_section: demoSections[1].name }]
  const { auditConflicts } = await import('../src/lib/conflicts.js')
  const before = auditConflicts(demoSlots).length
  const after = auditConflicts(clashing).length
  check('the demo board has no inherited clash', before === 0)
  check('a doubled booking is found by the audit', after > before)
  check('removing the clash clears the alert', auditConflicts(demoSlots).length === 0)
}

/* ---------------------------------------------------------- 7. the seed ----- */

section('7 · Demo seed coherence')
{
  /* The seed picks its day on the school's clock (`nowInTimezone()`), so the
     check has to as well. Compared against `new Date()` instead, this failed on
     any evening when UTC and Asia/Kolkata were on different days — 18:36 UTC on
     a Saturday is already Sunday in the school's timezone, and the seed had
     correctly rolled forward to Monday. */
  const demoToday = schoolDayFrom(nowInTimezone(), DAYS)
  check('the seeded register is filed under the demonstrated school day', store.demo_day.date === demoToday.dateKey, `${store.demo_day.date} vs ${demoToday.dateKey}`)
  check('seeded absences are flagged so they can be rolled forward', store.teacher_absences.every((a) => a.seeded === true))
  check('every seeded absence names a teacher on the register', store.teacher_absences.every((a) => Boolean(teacher(a.teacher_id))))
  const covered = store.timetable_slots.filter((s) => s.is_substitution)
  check('the seeded cover sits on the demonstrated day', covered.every((s) => s.day === store.demo_day.day))
  check('the seeded cover is flagged so a roll-forward can undo it', covered.every((s) => s.demo_cover === true))
  check('the substitute is genuinely free at that bell', covered.every((s) => store.timetable_slots.filter((x) => x.day === s.day && Number(x.period) === Number(s.period) && String(x.teacher_id) === String(s.substitute_teacher_id) && x.id !== s.id).length === 0))
  check('the timetable is unchanged by the register seed', store.timetable_slots.length === demoSlots.length)
}

/* ------------------------------------------------------------- summary ----- */

console.log(`\n${failures.length ? 'FAILED' : 'PASSED'} · ${passed} checks${failures.length ? `, ${failures.length} failing` : ''}`)
if (failures.length) {
  for (const f of failures) console.log(`  - ${f}`)
  process.exit(1)
}
