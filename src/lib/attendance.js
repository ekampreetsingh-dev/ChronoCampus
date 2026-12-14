/**
 * Teacher attendance, derived only from records the school actually wrote.
 *
 * The data model holds one row per teacher per date in `teacher_absences`
 * (`teacher_id`, `on_date`, `reason`, `marked_by`). There is no present
 * register, no late marker and no leave-type column, so this module is strict
 * about what it is allowed to conclude:
 *
 *  - a recorded absence is `absent`, or `on_leave` when the recorded reason says
 *    the teacher is on approved leave — the reason text is the only leave signal
 *    the model carries, so the classification is reported as derived;
 *  - an explicit attendance row (`status: present | late | absent | on_leave`)
 *    is honoured when one exists, which is where a future `teacher_attendance`
 *    table plugs in without a change to the dashboard;
 *  - a teacher with no record for the day is `not_marked`. Never present.
 *    Absence of an absence record is not evidence of attendance.
 *
 * Every count adds up to the registered teacher count, and the reconciliation is
 * checked rather than assumed, so a KPI can never disagree with its source rows.
 */

import { toDateKey } from './schoolTime.js'

export const ATTENDANCE = {
  PRESENT: 'present',
  LATE: 'late',
  ABSENT: 'absent',
  ON_LEAVE: 'on_leave',
  NOT_MARKED: 'not_marked',
}

/** Labels and tones used by the dashboard, so the wording cannot drift per card. */
export const STATE_META = {
  [ATTENDANCE.PRESENT]: { label: 'Present', tone: 'success', hint: 'An attendance record marks this teacher present.' },
  [ATTENDANCE.LATE]: { label: 'Late', tone: 'warning', hint: 'An attendance record marks this teacher late.' },
  [ATTENDANCE.ABSENT]: { label: 'Absent', tone: 'danger', hint: 'Recorded absent for the day.' },
  [ATTENDANCE.ON_LEAVE]: { label: 'On leave', tone: 'violet', hint: 'Recorded absent, and the recorded reason is leave.' },
  [ATTENDANCE.NOT_MARKED]: { label: 'Not marked', tone: 'neutral', hint: 'No attendance record exists for this teacher today. Not the same as present.' },
}

export const STATE_ORDER = [ATTENDANCE.PRESENT, ATTENDANCE.LATE, ATTENDANCE.ON_LEAVE, ATTENDANCE.ABSENT, ATTENDANCE.NOT_MARKED]

/**
 * Reasons the office writes for approved leave. Deliberately narrow: a reason
 * that does not say leave is reported as a plain absence rather than being
 * upgraded to something the record does not claim.
 */
const LEAVE_REASON =
  /\b(leave|vacation|casual leave|sick leave|medical|maternity|paternity|sabbatical|study leave|compensatory off|comp off|on duty|od)\b/i

export const isLeaveReason = (reason) => LEAVE_REASON.test(String(reason || ''))

/** The state a recorded absence row describes. */
export const classifyAbsence = (row) => (isLeaveReason(row?.reason) ? ATTENDANCE.ON_LEAVE : ATTENDANCE.ABSENT)

const STATES = new Set(Object.values(ATTENDANCE))

const normaliseStatus = (value) => {
  const s = String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_')
  if (s === 'onleave' || s === 'on_leave' || s === 'leave') return ATTENDANCE.ON_LEAVE
  if (s === 'not_marked' || s === 'unmarked') return ATTENDANCE.NOT_MARKED
  return STATES.has(s) ? s : null
}

const keyOf = (id) => String(id ?? '').trim()

/**
 * Build the day's register.
 *
 * @param {object}   input
 * @param {Array}    input.teachers    registered teaching staff (the denominator)
 * @param {Array}    input.absences    `teacher_absences` rows for the day
 * @param {Array}    [input.attendance] explicit attendance rows, if the school records them
 * @param {string|Date} input.dateKey  the school date the register describes
 * @param {string}   [input.dayName]   weekday name, for labels
 * @param {Map|Object} [input.periodsToday] teacher id -> periods scheduled today
 */
export function buildRegister({ teachers = [], absences = [], attendance = [], dateKey = '', dayName = '', periodsToday = null } = {}) {
  const date = toDateKey(dateKey)
  const staff = (teachers || []).filter((t) => t && keyOf(t.id))
  const registered = staff.length

  const loadToday = (id) => {
    if (!periodsToday) return null
    const v = periodsToday instanceof Map ? periodsToday.get(keyOf(id)) : periodsToday[keyOf(id)]
    return Number.isFinite(Number(v)) ? Number(v) : null
  }

  /* Explicit attendance rows win over absence rows: they are the stronger
     statement, and a school that records presence has already said so. */
  const explicit = new Map()
  for (const row of attendance || []) {
    const state = normaliseStatus(row?.status ?? row?.state)
    if (!state || state === ATTENDANCE.NOT_MARKED) continue
    const id = keyOf(row?.teacher_id ?? row?.id)
    if (!id) continue
    if (date && toDateKey(row?.on_date ?? row?.date) !== date) continue
    explicit.set(id, { state, reason: row?.reason || '', markedBy: row?.marked_by || null, source: 'attendance' })
  }

  const recordedAbsence = new Map()
  for (const row of absences || []) {
    const id = keyOf(row?.teacher_id)
    if (!id) continue
    if (date && row?.on_date && toDateKey(row.on_date) !== date) continue
    recordedAbsence.set(id, {
      state: classifyAbsence(row),
      reason: row?.reason || '',
      markedBy: row?.marked_by || null,
      source: 'absence',
    })
  }

  const counts = {
    [ATTENDANCE.PRESENT]: 0,
    [ATTENDANCE.LATE]: 0,
    [ATTENDANCE.ABSENT]: 0,
    [ATTENDANCE.ON_LEAVE]: 0,
    [ATTENDANCE.NOT_MARKED]: 0,
  }
  const rows = []
  const seen = new Set()

  for (const teacher of staff) {
    const id = keyOf(teacher.id)
    seen.add(id)
    const record = explicit.get(id) || recordedAbsence.get(id) || null
    const state = record ? record.state : ATTENDANCE.NOT_MARKED
    counts[state] += 1
    rows.push({
      id,
      name: teacher.full_name || teacher.name || 'Unknown teacher',
      subject: teacher.subject || '',
      state,
      reason: record?.reason || '',
      markedBy: record?.markedBy || null,
      source: record?.source || 'none',
      periodsToday: loadToday(id),
    })
  }

  /* Records that name nobody on the register are reported, not swallowed: a
     stale or orphaned row must not silently change a percentage. */
  const unmatched = []
  for (const [id, record] of [...explicit, ...recordedAbsence]) {
    if (!seen.has(id)) unmatched.push({ id, ...record })
  }

  const recorded = counts[ATTENDANCE.PRESENT] + counts[ATTENDANCE.LATE] + counts[ATTENDANCE.ABSENT] + counts[ATTENDANCE.ON_LEAVE]
  const out = counts[ATTENDANCE.ABSENT] + counts[ATTENDANCE.ON_LEAVE]
  const inSchool = counts[ATTENDANCE.PRESENT] + counts[ATTENDANCE.LATE]
  const sum = Object.values(counts).reduce((n, v) => n + v, 0)

  return {
    dateKey: date,
    dayName,
    registered,
    counts,
    recorded,
    notMarked: counts[ATTENDANCE.NOT_MARKED],
    out,
    inSchool,
    rows,
    /** Teachers the school has recorded as out, name-ordered for the card list. */
    outRows: rows
      .filter((r) => r.state === ATTENDANCE.ABSENT || r.state === ATTENDANCE.ON_LEAVE)
      .sort((a, b) => a.name.localeCompare(b.name)),
    notMarkedRows: rows.filter((r) => r.state === ATTENDANCE.NOT_MARKED),
    sources: {
      absenceRecords: recordedAbsence.size,
      attendanceRecords: explicit.size,
      unmatchedRecords: unmatched.length,
    },
    unmatched,
    /** Does anything in the payload record presence explicitly? */
    supportsPresence: explicit.size > 0,
    supportsLate: [...explicit.values()].some((r) => r.state === ATTENDANCE.LATE),
    hasAnyRecord: recorded > 0,
    reconciles: sum === registered,
    checkSum: sum,
  }
}

/** Teacher ids recorded as out today — the set the coverage maths uses. */
export const outTeacherIds = (register) =>
  new Set((register?.outRows || []).map((r) => String(r.id)))

/**
 * Percentages, each with the denominator it was actually divided by. A rate with
 * no denominator is `null`, never 0 — "0% present" and "presence not recorded"
 * are different statements and the dashboard must not confuse them.
 */
export function attendanceRates(register) {
  const registered = register?.registered || 0
  const recorded = register?.recorded || 0
  const pct = (n, d) => (d > 0 ? Math.round((n / d) * 100) : null)
  return {
    registered,
    recorded,
    notMarked: register?.notMarked || 0,
    out: register?.out || 0,
    inSchool: register?.inSchool || 0,
    recordedPct: pct(recorded, registered),
    outPct: pct(register?.out || 0, registered),
    notMarkedPct: pct(register?.notMarked || 0, registered),
    presentPctOfRecorded: pct(register?.counts?.[ATTENDANCE.PRESENT] || 0, recorded),
    denominators: {
      recordedPct: `${registered} registered teachers`,
      outPct: `${registered} registered teachers`,
      notMarkedPct: `${registered} registered teachers`,
      presentPctOfRecorded: recorded ? `${recorded} teachers with a record today` : 'no attendance records today',
    },
  }
}

/** One honest sentence for the card header, whatever the register holds. */
export function registerHeadline(register) {
  if (!register?.registered) return 'No teaching staff on record'
  if (!register.recorded) return 'Attendance not recorded'
  if (register.notMarked === 0) return `All ${register.registered} staff have a record today`
  return `${register.recorded} of ${register.registered} staff have a record today`
}

/** Donut slices, in a fixed order, with zero-count states left out. */
export function registerSlices(register) {
  return STATE_ORDER.map((state) => ({
    state,
    label: STATE_META[state].label,
    tone: STATE_META[state].tone,
    value: register?.counts?.[state] || 0,
  })).filter((s) => s.value > 0)
}
