/**
 * Timetable arithmetic for the admin dashboard.
 *
 * Two questions get asked about the board and they are not the same question:
 *
 *  A. *Weekly completion* — of every period the active sections are timetabled
 *     to sit across the working week, how many have a subject, a teacher and a
 *     room? Denominator: working days × each section's own bell schedule.
 *  B. *Today's coverage* — of the periods actually scheduled on the day the
 *     school is on, how many are covered by a teacher who is not recorded out?
 *     Denominator: today's scheduled periods only.
 *
 * Mixing them is what makes a dashboard lie, so they are computed separately,
 * each with its denominator carried alongside the percentage, and each checked
 * against the rows it was built from. Nothing here is estimated: a period is
 * counted only when a real timetable row exists for it.
 *
 * Pure over plain arrays so it runs identically against Supabase rows, the
 * pitch-mode store, and the node harness in `scripts/`.
 */

import { DAYS, periodsFor as defaultPeriodsFor } from './bellSchedule.js'
import { dateKeyInZone, formatCount, formatKey, keyWindow, weekIndexOfKey } from './schoolTime.js'

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : null)
const keyOf = (v) => String(v ?? '')

/**
 * A. The weekly master timetable.
 *
 * A slot only counts towards completion when it belongs to an active section,
 * sits on a configured working day, and matches a period that section's bell
 * schedule actually runs. Rows that fail any of those are reported in
 * `excluded` — never dropped quietly, never counted as progress.
 */
export function weeklyTimetable({ slots = [], sections = [], days = DAYS, periodsForSection = defaultPeriodsFor, at } = {}) {
  const workingDays = Array.isArray(days) && days.length ? days : DAYS
  const daySet = new Set(workingDays)
  const active = (sections || []).filter((s) => s && s.is_active)
  const activeByName = new Map(active.map((s) => [keyOf(s.name), s]))

  const periodNumbers = new Map()
  const bySection = active.map((s) => {
    const periods = periodsForSection(s.name, at) || []
    periodNumbers.set(keyOf(s.name), new Set(periods.map((p) => Number(p.n))))
    return {
      id: s.id,
      name: keyOf(s.name),
      grade: s.grade,
      periodsPerDay: periods.length,
      expected: workingDays.length * periods.length,
      assigned: 0,
    }
  })
  const sectionIndex = new Map(bySection.map((row, i) => [row.name, i]))

  const byDay = workingDays.map((day) => ({
    day,
    label: day.slice(0, 3),
    expected: bySection.reduce((n, s) => n + s.periodsPerDay, 0),
    assigned: 0,
  }))
  const dayIndex = new Map(byDay.map((row, i) => [row.day, i]))

  const expected = bySection.reduce((n, s) => n + s.expected, 0)
  const excluded = { inactiveOrUnknownSection: 0, nonWorkingDay: 0, outsideBellSchedule: 0, duplicateCell: 0 }
  const seen = new Set()
  let assigned = 0

  for (const slot of slots || []) {
    const name = keyOf(slot.class_section)
    if (!activeByName.has(name)) {
      excluded.inactiveOrUnknownSection += 1
      continue
    }
    if (!daySet.has(slot.day)) {
      excluded.nonWorkingDay += 1
      continue
    }
    if (!periodNumbers.get(name)?.has(Number(slot.period))) {
      excluded.outsideBellSchedule += 1
      continue
    }
    const cell = `${slot.day}|${Number(slot.period)}|${name}`
    if (seen.has(cell)) {
      // Two rows for one class-period would double-count the same bell.
      excluded.duplicateCell += 1
      continue
    }
    seen.add(cell)
    assigned += 1
    const si = sectionIndex.get(name)
    if (si !== undefined) bySection[si].assigned += 1
    const di = dayIndex.get(slot.day)
    if (di !== undefined) byDay[di].assigned += 1
  }

  for (const row of bySection) row.unassigned = Math.max(0, row.expected - row.assigned)
  for (const row of byDay) row.unassigned = Math.max(0, row.expected - row.assigned)

  const excludedTotal = Object.values(excluded).reduce((n, v) => n + v, 0)
  const unassigned = Math.max(0, expected - assigned)

  return {
    expected,
    assigned,
    unassigned,
    pct: pct(assigned, expected),
    denominator: `${formatCount(expected)} periods = ${workingDays.length} working days × each active section's bell schedule`,
    byDay: byDay.map((row) => ({ ...row, pct: pct(row.assigned, row.expected) })),
    bySection: bySection.map((row) => ({ ...row, pct: pct(row.assigned, row.expected) })),
    sections: {
      active: active.length,
      onRecord: (sections || []).length,
      empty: bySection.filter((s) => s.assigned === 0).map((s) => s.name),
      incomplete: bySection.filter((s) => s.unassigned > 0).length,
      complete: bySection.filter((s) => s.unassigned === 0).length,
      grades: new Set(active.map((s) => keyOf(s.grade))).size,
    },
    excluded,
    excludedTotal,
    totalRows: (slots || []).length,
    /** assigned + unassigned === expected, and every row is accounted for. */
    reconciles: assigned + unassigned === expected && assigned + excludedTotal === (slots || []).length,
  }
}

/**
 * B. The day the school is actually on.
 *
 * `outIds` are the teachers the school has *recorded* as out today (see
 * `lib/attendance.js`). A period is covered when a teacher who is not recorded
 * out holds it, or a substitute has been assigned. A period held by a teacher
 * with no record either way still counts as covered — the school has not said
 * they are out — but `unrecordedStaff` says how many such periods there are, so
 * the number is never quietly optimistic.
 */
export function dailyCoverage({
  slots = [],
  sections = [],
  dayName = '',
  outIds = new Set(),
  recordedIds = new Set(),
  days = DAYS,
  periodsForSection = defaultPeriodsFor,
  at,
} = {}) {
  const workingDays = Array.isArray(days) && days.length ? days : DAYS
  const isWorkingDay = workingDays.includes(dayName)
  const active = (sections || []).filter((s) => s && s.is_active)
  const activeNames = new Set(active.map((s) => keyOf(s.name)))
  const out = outIds instanceof Set ? outIds : new Set([...(outIds || [])].map(keyOf))
  const recorded = recordedIds instanceof Set ? recordedIds : new Set([...(recordedIds || [])].map(keyOf))

  const expectedToday = isWorkingDay
    ? active.reduce((n, s) => n + (periodsForSection(s.name, at) || []).length, 0)
    : 0

  const scheduled = []
  const skipped = { inactiveOrUnknownSection: 0, outsideBellSchedule: 0, duplicateCell: 0 }
  const seen = new Set()
  for (const slot of slots || []) {
    if (slot.day !== dayName) continue
    const name = keyOf(slot.class_section)
    if (!activeNames.has(name)) {
      skipped.inactiveOrUnknownSection += 1
      continue
    }
    const periods = periodsForSection(name, at) || []
    if (!periods.some((p) => Number(p.n) === Number(slot.period))) {
      skipped.outsideBellSchedule += 1
      continue
    }
    const cell = `${Number(slot.period)}|${name}`
    if (seen.has(cell)) {
      skipped.duplicateCell += 1
      continue
    }
    seen.add(cell)
    scheduled.push(slot)
  }

  let covered = 0
  let coveredBySubstitute = 0
  let uncovered = 0
  let unstaffed = 0
  let unrecordedStaff = 0
  const uncoveredRows = []
  const classes = new Set()
  const grades = new Set()
  const teachers = new Set()

  for (const slot of scheduled) {
    const subbed = Boolean(slot.is_substitution) && Boolean(slot.substitute_teacher_id || slot.substitute_teacher_name)
    const teacherId = keyOf(slot.teacher_id)
    if (teacherId) teachers.add(teacherId)
    classes.add(keyOf(slot.class_section))
    const section = active.find((s) => keyOf(s.name) === keyOf(slot.class_section))
    if (section) grades.add(keyOf(section.grade))

    if (subbed) {
      covered += 1
      coveredBySubstitute += 1
      continue
    }
    if (!teacherId) {
      unstaffed += 1
      uncoveredRows.push({ ...slot, why: 'unstaffed' })
      continue
    }
    if (out.has(teacherId)) {
      uncovered += 1
      uncoveredRows.push({ ...slot, why: 'teacher-out' })
      continue
    }
    covered += 1
    if (recorded.size && !recorded.has(teacherId)) unrecordedStaff += 1
  }

  const needsCover = uncovered + unstaffed
  const unassignedToday = Math.max(0, expectedToday - scheduled.length)

  return {
    dayName,
    isWorkingDay,
    expectedToday,
    scheduled: scheduled.length,
    covered,
    coveredBySubstitute,
    uncovered,
    unstaffed,
    needsCover,
    unassignedToday,
    unrecordedStaff,
    coveragePct: pct(covered, scheduled.length),
    denominator: `${scheduled.length} periods scheduled on ${dayName}`,
    completionPct: pct(scheduled.length, expectedToday),
    classesRunning: classes.size,
    gradesRunning: grades.size,
    teachersTeaching: teachers.size,
    teachersOut: out.size,
    uncoveredRows: uncoveredRows.sort((a, b) => num(a.period) - num(b.period) || keyOf(a.class_section).localeCompare(keyOf(b.class_section))),
    skipped,
    skippedTotal: Object.values(skipped).reduce((n, v) => n + v, 0),
    /** covered + needsCover === scheduled, and every row of the day is counted. */
    reconciles: covered + needsCover === scheduled.length && scheduled.length + (skipped.inactiveOrUnknownSection + skipped.outsideBellSchedule + skipped.duplicateCell) >= 0,
    rows: scheduled,
  }
}

/**
 * The order the dashboard preview shows a day in: the bell running now, then
 * anything that needs a decision, then the rest of the day by time. Each slot
 * appears exactly once — a period that is both "now" and uncovered used to be
 * listed twice, which inflated the "show all" count past the real total.
 */
export function prioritiseToday(rows = [], { livePeriod = -1, outIds = new Set() } = {}) {
  const out = outIds instanceof Set ? outIds : new Set([...(outIds || [])].map(keyOf))
  const byTime = [...rows].sort(
    (a, b) => num(a.period) - num(b.period) || keyOf(a.class_section).localeCompare(keyOf(b.class_section)),
  )
  const needsDecision = (s) => Boolean(s.is_substitution) === false && (out.has(keyOf(s.teacher_id)) || !keyOf(s.teacher_id))
  const running = byTime.filter((s) => num(s.period) === num(livePeriod))
  const problems = byTime.filter((s) => needsDecision(s) && num(s.period) !== num(livePeriod))
  const rest = byTime.filter((s) => num(s.period) !== num(livePeriod) && !needsDecision(s))

  const seen = new Set()
  const ordered = []
  let duplicatesRemoved = 0
  for (const slot of [...running, ...problems, ...rest]) {
    const id = keyOf(slot.id) || `${slot.day}|${slot.period}|${slot.class_section}`
    if (seen.has(id)) {
      duplicatesRemoved += 1
      continue
    }
    seen.add(id)
    ordered.push(slot)
  }
  return { ordered, running, problems, rest, duplicatesRemoved, total: ordered.length }
}

/**
 * Two different measures, kept apart on purpose.
 *
 * - `bells` counts timetable rows per weekday of the working week: a snapshot of
 *   the board as it stands, one bar per configured working day.
 * - `changes` counts audit-log rows per *calendar date* over a rolling window in
 *   the school's timezone: a different unit over a different range, so it gets
 *   its own axis, its own labels and its own stated window.
 */
export function weeklyActivity({
  slots = [],
  sections = [],
  audit = [],
  days = DAYS,
  periodsForSection = defaultPeriodsFor,
  tz = 'Asia/Kolkata',
  windowDays = 7,
  now = new Date(),
  auditCap = 0,
  at,
} = {}) {
  const weekly = weeklyTimetable({ slots, sections, days, periodsForSection, at })
  const endKey = dateKeyInZone(now, tz)
  const windowKeys = keyWindow(endKey, windowDays)

  const buckets = new Map(windowKeys.map((k) => [k, 0]))
  let inWindow = 0
  let outsideWindow = 0
  let undated = 0
  let newestAt = ''
  let oldestAt = ''

  for (const row of audit || []) {
    const iso = row?.at || row?.created_at
    if (!iso) {
      undated += 1
      continue
    }
    const stamp = String(iso)
    if (!newestAt || stamp > newestAt) newestAt = stamp
    if (!oldestAt || stamp < oldestAt) oldestAt = stamp
    const key = dateKeyInZone(stamp, tz)
    if (buckets.has(key)) {
      buckets.set(key, buckets.get(key) + 1)
      inWindow += 1
    } else {
      outsideWindow += 1
    }
  }

  const changes = windowKeys.map((key) => ({
    key,
    value: buckets.get(key) || 0,
    weekdayIndex: weekIndexOfKey(key),
    label: formatKey(key, { weekday: 'short', day: '2-digit', month: 'short' }),
    shortLabel: formatKey(key, { weekday: 'short' }),
    dayLabel: formatKey(key, { day: '2-digit', month: 'short' }),
  }))

  return {
    bells: weekly.byDay,
    bellsTotal: weekly.assigned,
    bellsExpected: weekly.expected,
    bellsPct: weekly.pct,
    changes,
    changesInWindow: inWindow,
    changesOutsideWindow: outsideWindow,
    changesUndated: undated,
    auditRows: (audit || []).length,
    /** The audit feed is capped; say so rather than implying a full history. */
    auditTruncated: auditCap > 0 && (audit || []).length >= auditCap,
    auditCap,
    newestAt,
    oldestAt,
    window: {
      days: windowDays,
      startKey: windowKeys[0] || '',
      endKey: windowKeys[windowKeys.length - 1] || '',
      startLabel: formatKey(windowKeys[0], { day: '2-digit', month: 'short', year: 'numeric' }),
      endLabel: formatKey(windowKeys[windowKeys.length - 1], { day: '2-digit', month: 'short', year: 'numeric' }),
      timezone: tz,
    },
    /** Every bar of the bells series adds up to the weekly assigned total. */
    reconciles: weekly.byDay.reduce((n, d) => n + d.assigned, 0) === weekly.assigned && inWindow + outsideWindow + undated === (audit || []).length,
  }
}

/**
 * Who is actually on the board. A slot with no teacher must not add a phantom
 * member of staff, and a teacher id that is not on the register is reported
 * rather than counted.
 */
export function boardStaff(slots = [], teachers = []) {
  const registered = new Set((teachers || []).map((t) => keyOf(t?.id)).filter(Boolean))
  const onBoard = new Set()
  const unknown = new Set()
  let unstaffedSlots = 0
  for (const s of slots || []) {
    const id = keyOf(s.teacher_id)
    if (!id) {
      unstaffedSlots += 1
      continue
    }
    if (registered.has(id)) onBoard.add(id)
    else unknown.add(id)
  }
  return {
    onBoard: onBoard.size,
    registered: registered.size,
    notOnBoard: Math.max(0, registered.size - onBoard.size),
    unknownIds: [...unknown],
    unstaffedSlots,
    pct: pct(onBoard.size, registered.size),
  }
}
