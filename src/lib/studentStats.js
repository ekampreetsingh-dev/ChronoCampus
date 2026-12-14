/**
 * A student's own week, counted from their class board.
 *
 * The overview used to print `classSlots.length` as "Periods this week" — every
 * row the office published, including rows on a weekday the school does not run
 * — then divided the homework count by that same number to announce "47% of your
 * week" without ever saying what the week was. "Substituted" counted board rows
 * and called the result "teachers changed". The hero derived its live period,
 * its break and its "Rest of Monday" list from four unrelated helpers, so the
 * percentage on the progress bar and the minutes beside it could disagree, a
 * period that had already ended stayed on the list of things still to come, and
 * a Sunday read as Saturday because the day name came from a clamped weekday.
 *
 * Everything here is counted from records: the class board (`timetable_slots`),
 * the cover records the office writes (`timetable_substitutions`), the published
 * calendar and the notices addressed to this student. Each figure carries its
 * denominator, and the reconciliations (`board = cancelled + scheduled`,
 * `scheduled = completed + live + upcoming`, `board week = holiday losses +
 * expected`) are computed rather than assumed, so a screen can print the
 * equation it is showing instead of a number nobody can check.
 *
 * This school keeps no homework table. A teacher publishes a note against one
 * period of the standing weekly board (`timetable_slots.homework_note`) and that
 * note is the whole record: there is no due date, no submission and no
 * completion anywhere in the schema, so nothing here invents one.
 * `hasHomework()` means exactly "a note is published against this period", and
 * the screens are required to say so in those words.
 */

import { DAYS, periodsFor } from './bellSchedule.js'
import { addDaysToKey, daysBetweenKeys, formatKey, weekdayNameOfKey, weekIndexOfKey } from './schoolTime.js'
import { holidayOn } from './calendar.js'
import { SLOT_STATE, nextSchoolDayKey, slotState, slotWindow, sortChronologically, weekIndexOf } from './schoolClock.js'

const pl = (n) => (Number(n) === 1 ? '' : 's')
const pct = (part, whole) => (Number(whole) > 0 ? Math.round((Number(part) / Number(whole)) * 100) : null)

/** The only homework record this school keeps: a note published against a period. */
export const hasHomework = (slot) => String(slot?.homework_note ?? '').trim().length > 0

/** Board rows belonging to the student's verified class — nothing else is theirs. */
export const slotsForClass = (slots = [], section) =>
  (slots || []).filter((s) => !section || String(s.class_section || '') === String(section))

/**
 * The cover record the office wrote against one period, or null. A cancelled
 * record is not a cover: the period goes back to the teacher named on the board.
 * When no records were loaded the board's own denormalised flag is all there is,
 * and both modes keep it in step, so it is the fallback rather than a guess.
 */
export function coverRecordFor(records = [], slot) {
  if (!slot) return null
  const record = (records || []).find((r) => String(r.slot_id) === String(slot.id)) || null
  if (!record) return null
  return String(record.status || '').toLowerCase() === 'cancelled' ? null : record
}

export function cancelledRecordFor(records = [], slot) {
  if (!slot) return null
  const record = (records || []).find((r) => String(r.slot_id) === String(slot.id)) || null
  return record && String(record.status || '').toLowerCase() === 'cancelled' ? record : null
}

/** True when a different teacher is holding this period, per the office record. */
export function isCovered(records, slot) {
  const record = (records || []).find((r) => String(r.slot_id) === String(slot?.id))
  if (record) return String(record.status || '').toLowerCase() !== 'cancelled'
  return Boolean(slot?.is_substitution)
}

const distinct = (values) => [...new Set(values.filter(Boolean))]

/**
 * One row of the board, resolved against the class's own bell schedule and the
 * school clock. Every time on a student screen comes from here, so the hero, the
 * board and the homework list cannot disagree about when a period runs.
 */
export function boardRow(slot, plan, ctx = {}) {
  const window = slotWindow(slot, ctx)
  const cover = coverRecordFor(ctx.records, slot)
  const cancelled = cancelledRecordFor(ctx.records, slot)
  return {
    slot,
    id: slot.id,
    day: slot.day,
    period: Number(slot.period),
    periodLabel: window.label,
    start: window.start,
    end: window.end,
    time: window.time,
    startMinutes: window.startMinutes,
    endMinutes: window.endMinutes,
    durationMinutes: window.durationMinutes,
    onSchedule: window.onSchedule,
    subject: slot.subject || '',
    teacher: cover ? cover.substitute_teacher_name || slot.substitute_teacher_name || '' : slot.teacher_name || '',
    boardTeacher: slot.teacher_name || '',
    room: slot.room || '',
    classSection: slot.class_section || '',
    note: String(slot.homework_note ?? '').trim(),
    hasHomework: hasHomework(slot),
    covered: Boolean(cover) || (!ctx.records?.length && Boolean(slot.is_substitution)),
    coverReason: cover?.reason || slot.sub_notes || '',
    coverFor: cover ? cover.absent_teacher_name || slot.teacher_name || '' : '',
    cancelled: Boolean(cancelled) || (!ctx.records?.length && Boolean(slot.is_cancelled)),
    cancelReason: cancelled?.reason || '',
    state: plan ? slotState(slot, plan, ctx) : SLOT_STATE.NOT_TODAY,
    dateKey: plan ? occurrenceDateKey(slot.day, plan.dateKey) : '',
  }
}

const occurrenceDateKey = (dayName, todayKey) => (dayName && todayKey ? addDaysToKey(todayKey, weekIndexOf(dayName) - weekIndexOf(todayKey)) || '' : '')

/**
 * Today's board for this class: what has ended, what is running, what is still to
 * come, and what the office cancelled. On a weekly off, a holiday or a day the
 * class has no rows, `runs` is false and every list is empty — a closed day has
 * no live period, no "up next" and nothing left to come.
 *
 * @param {object} o
 * @param {Array}  o.slots  the class's board rows (already scoped to the class)
 * @param {object} o.plan   `dayPlan()` for the day the school clock is on
 * @param {Array}  o.records cover records for this class
 */
export function studentDay({ slots = [], plan = null, records = [], periodsForSection = periodsFor, at } = {}) {
  const ctx = { periodsForSection, at, records }
  const onBoard = plan ? (slots || []).filter((s) => s.day === plan.dayName) : []
  const rows = sortChronologically(onBoard, ctx).map((s) => boardRow(s, plan, ctx))

  const cancelled = rows.filter((r) => r.cancelled)
  const held = rows.filter((r) => !r.cancelled)
  const completed = plan?.runs ? held.filter((r) => r.state === SLOT_STATE.COMPLETED) : []
  const live = plan?.runs ? held.filter((r) => r.state === SLOT_STATE.LIVE) : []
  const upcoming = plan?.runs ? held.filter((r) => r.state === SLOT_STATE.UPCOMING) : []
  const scheduled = plan?.runs ? held.length : 0

  /* Four different minutes, because one field was serving two of them.
     `minutesHeld` is the length of the whole published day and is a property of
     the board; `minutesCompleted` is what has already ended; `minutesElapsed` is
     the part of the running period the hero's bar has filled — the same clamp the
     bar uses, so the two cannot disagree. Printing `minutesHeld` beside a count
     of finished periods claimed three periods had run for the whole day. */
  const sum = (list) => list.reduce((n, r) => n + (r.durationMinutes || 0), 0)
  const minutesHeld = sum(held)
  const minutesCompleted = sum(completed)
  const minutesElapsed = live[0] && plan ? Math.max(0, Math.min(plan.minutes - live[0].startMinutes, live[0].durationMinutes || 0)) : 0
  /** Minutes the student has really sat through at this instant. */
  const minutesSoFar = minutesCompleted + minutesElapsed

  return {
    dayName: plan?.dayName || '',
    dateKey: plan?.dateKey || '',
    runs: Boolean(plan?.runs),
    state: plan?.state || 'no-schedule',
    holiday: plan?.holiday || null,
    interlude: plan?.interlude || null,
    rows,
    held,
    cancelled,
    completed,
    live: live[0] || null,
    liveCount: live.length,
    upcoming,
    next: upcoming[0] || null,
    scheduled,
    boardRows: rows.length,
    offSchedule: held.filter((r) => !r.onSchedule),
    withHomework: held.filter((r) => r.hasHomework).length,
    covered: held.filter((r) => r.covered).length,
    /** The length of the whole published day, held *and* still to come. */
    minutesHeld,
    /** Minutes of the windows that have already ended. */
    minutesCompleted,
    minutesElapsed,
    minutesSoFar,
    /** Minutes still ahead on today's board, including the tail of the live period. */
    minutesLeft: minutesHeld - minutesSoFar,
    /** `completed + live + upcoming = scheduled`, computed so a screen can print it. */
    reconciles: completed.length + live.length + upcoming.length === scheduled,
    notes: {
      scheduled: plan?.runs
        ? `The office published ${rows.length} period${pl(rows.length)} for ${plan.dayName} ${formatKey(plan.dateKey)}${cancelled.length ? ` and cancelled ${cancelled.length}` : ''}, so ${scheduled} ${scheduled === 1 ? 'period is' : 'periods are'} held.`
        : `${plan?.dayName || 'This day'} is not a teaching day for this class: ${rows.length} period${pl(rows.length)} on the board, none held.`,
      progress: live[0]
        ? `${live[0].periodLabel} runs ${live[0].time} (${live[0].durationMinutes} minutes). Elapsed and remaining are both taken from that one window, so the bar and the minutes cannot disagree.`
        : 'No period of yours is running, so there is no progress to show.',
    },
  }
}

/**
 * The week the board describes, with every denominator named.
 *
 * `scheduled` counts the standing weekly board on the school's configured
 * working days. A row published against a weekday the school does not run can
 * never be held, so it is reported separately (`offBoard`) and never folded into
 * a total. A holiday inside this week removes that day's periods from what the
 * class actually holds (`expected`), which is why the two are both published.
 */
export function studentWeek({
  slots = [],
  plan = null,
  days = DAYS,
  holidays = [],
  records = [],
  notices = [],
  day = null,
  periodsForSection = periodsFor,
  at,
} = {}) {
  const ctx = { periodsForSection, at, records }
  const workingDays = Array.isArray(days) && days.length ? days : DAYS
  const board = sortChronologically(slots || [], ctx).map((s) => boardRow(s, plan, ctx))
  const counted = board.filter((r) => workingDays.includes(r.day))
  const offBoard = board.filter((r) => !workingDays.includes(r.day))
  const offSchedule = counted.filter((r) => !r.onSchedule)

  const todayKey = plan?.dateKey || ''
  const weekStart = todayKey ? addDaysToKey(todayKey, -Math.max(0, weekIndexOfKey(todayKey))) : ''
  const weekDates = weekStart ? Array.from({ length: 7 }, (_, i) => addDaysToKey(weekStart, i)) : []
  const weekEnd = weekDates.length ? weekDates[6] : ''
  const weekLabel = weekStart && weekEnd ? `${formatKey(weekStart)} – ${formatKey(weekEnd, { day: '2-digit', month: 'short', year: 'numeric' })}` : ''
  const holidayDates = weekDates.map((key) => ({ dateKey: key, dayName: weekdayNameOfKey(key), holiday: holidayOn(holidays, key) })).filter((d) => d.holiday)

  const byDay = workingDays.map((name) => {
    const rows = counted.filter((r) => r.day === name)
    const dateKey = rows.length ? rows[0].dateKey : occurrenceDateKey(name, todayKey)
    const holiday = dateKey ? holidayOn(holidays, dateKey) : null
    return {
      day: name,
      dateKey,
      total: rows.length,
      cancelled: rows.filter((r) => r.cancelled).length,
      covered: rows.filter((r) => r.covered).length,
      withHomework: rows.filter((r) => r.hasHomework).length,
      holiday,
      closed: Boolean(holiday),
      teaches: rows.length > 0 && !holiday,
    }
  })

  const scheduled = counted.length
  const lostToHoliday = counted.filter((r) => r.dateKey && holidayOn(holidays, r.dateKey)).length
  const cancelledThisWeek = counted.filter((r) => r.cancelled).length
  const expected = scheduled - lostToHoliday
  const coveredRows = counted.filter((r) => r.covered)
  const withHomework = counted.filter((r) => r.hasHomework)
  const homeworkPct = pct(withHomework.length, scheduled)

  const today = day || studentDay({ slots, plan, records, periodsForSection, at })
  const homeworkNotices = (notices || []).filter((n) => String(n.kind || '').toLowerCase() === 'homework')

  const bySubject = distinct(counted.map((r) => r.subject))
    .map((subject) => {
      const rows = counted.filter((r) => r.subject === subject)
      return {
        subject,
        total: rows.length,
        withHomework: rows.filter((r) => r.hasHomework).length,
        covered: rows.filter((r) => r.covered).length,
        teachers: distinct(rows.map((r) => (r.covered ? r.teacher : r.boardTeacher))),
      }
    })
    .sort((a, b) => b.total - a.total || a.subject.localeCompare(b.subject))

  return {
    dateKey: todayKey,
    dayName: plan?.dayName || '',
    weekStart,
    weekEnd,
    weekLabel,
    schoolDays: workingDays.length,
    teachingDays: byDay.filter((d) => d.teaches).length,
    holidayDates,
    byDay,
    bySubject,
    board,
    rows: counted,
    scheduled,
    offBoard,
    offSchedule,
    lostToHoliday,
    cancelledThisWeek,
    expected,
    withHomework: withHomework.length,
    homeworkRows: withHomework,
    homeworkPct,
    covered: coveredRows.length,
    coveredToday: today.covered,
    cancelledToday: today.cancelled.length,
    substituteTeachers: distinct(coveredRows.map((r) => r.teacher)),
    teachersAbsent: distinct(coveredRows.map((r) => r.coverFor || r.boardTeacher)),
    subjects: distinct(counted.map((r) => r.subject)).sort(),
    teachers: distinct(counted.map((r) => r.boardTeacher)).sort(),
    rooms: distinct(counted.map((r) => r.room)).sort(),
    minutesOnBoard: counted.reduce((n, r) => n + (r.durationMinutes || 0), 0),
    notices: {
      total: (notices || []).length,
      unread: (notices || []).filter((n) => !n.read).length,
      homework: homeworkNotices.length,
    },
    homeworkNotices,
    today,
    reconciles: {
      week: scheduled === expected + lostToHoliday,
      board: scheduled === counted.filter((r) => !r.cancelled).length + cancelledThisWeek,
      today: today.reconciles,
      homework: homeworkPct === null || withHomework.length <= scheduled,
    },
    /** The definition of every figure on the page, in the words the page uses. */
    notes: {
      scheduled: `Periods this week = the ${scheduled} row${pl(scheduled)} the office published against ${workingDays.join(', ')} for your class. It is the standing weekly board, not a count of days that have already passed.`,
      offBoard: offBoard.length
        ? `${offBoard.length} published row${pl(offBoard.length)} sit on ${distinct(offBoard.map((r) => r.day)).join(', ')}, which this school does not run, so they are excluded from every total on this page.`
        : 'Every published row sits on a day this school runs.',
      expected: lostToHoliday
        ? `${scheduled} on the board − ${lostToHoliday} on ${distinct(holidayDates.map((h) => formatKey(h.dateKey))).join(', ')} (${holidayDates.map((h) => h.holiday.title).join(', ')}) = ${expected} your class should actually hold this week.`
        : `No holiday falls in ${weekLabel || 'this week'}, so all ${scheduled} published period${pl(scheduled)} should be held.`,
      today: today.notes.scheduled,
      homework: `${withHomework.length} of your ${scheduled} board period${pl(scheduled)} carry a published note (${homeworkPct === null ? 'no denominator — the board is empty' : `${homeworkPct}%`}). This school records no due date, no submission and no completion, so "with homework" means a teacher published a note against that period and nothing more.`,
      homeworkToday: `${today.withHomework} of the ${today.scheduled} period${pl(today.scheduled)} held today carry a published note.`,
      covered: coveredRows.length
        ? `${coveredRows.length} period${pl(coveredRows.length)} have a cover record from the office: ${coveredRows.map((r) => `${r.day} ${r.periodLabel} (${r.boardTeacher || 'the board teacher'} → ${r.teacher})`).join('; ')}.`
        : 'The office has written no cover record against your class this week, so no period is counted as substituted.',
      cancelled: cancelledThisWeek
        ? `${cancelledThisWeek} period${pl(cancelledThisWeek)} your class will not hold because the office cancelled the cover: ${counted.filter((r) => r.cancelled).map((r) => `${r.day} ${r.periodLabel}`).join('; ')}.`
        : 'Nothing on your board has been cancelled this week.',
      progress: today.notes.progress,
      notices: (() => {
        const all = (notices || []).length
        const unread = (notices || []).filter((n) => !n.read).length
        return `${all} notice${pl(all)} ${all === 1 ? 'is' : 'are'} addressed to you (${homeworkNotices.length} about homework) and ${unread} of ${all === 1 ? 'it' : 'them'} ${unread === 1 ? 'is' : 'are'} unread. The badge in the rail counts the same rows.`
      })(),
    },
  }
}

/**
 * The next period *of this class* — not the next bell. A bell can ring for a
 * period the board does not give this class, and naming that bell as "up next"
 * is what sent a student to a room where nothing was happening. Later today when
 * there is one, otherwise the first row of the next day the school actually
 * runs, with its date, because "next at 08:00" on a Saturday means Monday.
 */
export function nextClassPeriod({ slots = [], plan = null, days = DAYS, holidays = [], records = [], periodsForSection = periodsFor, at, until = 14 } = {}) {
  if (!plan) return null
  const ctx = { periodsForSection, at, records }
  const today = plan.runs ? sortChronologically((slots || []).filter((s) => s.day === plan.dayName), ctx).map((s) => boardRow(s, plan, ctx)) : []
  const later = today.filter((r) => !r.cancelled && r.state === SLOT_STATE.UPCOMING)
  if (later.length) {
    const row = later[0]
    return {
      today: true,
      row,
      dateKey: plan.dateKey,
      dayName: plan.dayName,
      dateLabel: formatKey(plan.dateKey),
      startsIn: row.startMinutes === null ? null : Math.max(0, row.startMinutes - plan.minutes),
      label: `${row.periodLabel} at ${row.start}`,
      detail: `Today · ${row.time}`,
    }
  }
  const workingDays = Array.isArray(days) && days.length ? days : DAYS
  for (let step = 1; step <= until; step += 1) {
    const key = addDaysToKey(plan.dateKey, step)
    if (!key) break
    const name = weekdayNameOfKey(key)
    if (!workingDays.includes(name)) continue
    if (holidayOn(holidays, key)) continue
    const rows = sortChronologically((slots || []).filter((s) => s.day === name), ctx).map((s) => boardRow(s, { ...plan, dateKey: key, dayName: name, minutes: -1, runs: true }, ctx))
    const held = rows.filter((r) => !r.cancelled)
    if (!held.length) continue
    const row = held[0]
    return {
      today: false,
      row,
      dateKey: key,
      dayName: name,
      dateLabel: formatKey(key),
      startsIn: row.startMinutes === null ? null : daysBetweenKeys(plan.dateKey, key) * 1440 - plan.minutes + row.startMinutes,
      label: `${name} ${row.periodLabel} at ${row.start}`,
      detail: `${name} ${formatKey(key)} · ${row.time}`,
    }
  }
  return null
}

/** The next day this class has periods at all — used when today is closed. */
export function nextTeachingDay({ slots = [], plan = null, days = DAYS, holidays = [], until = 14 } = {}) {
  if (!plan) return null
  const workingDays = Array.isArray(days) && days.length ? days : DAYS
  for (let step = plan.runs ? 1 : 0; step <= until; step += 1) {
    const key = addDaysToKey(plan.dateKey, step)
    if (!key) break
    const name = weekdayNameOfKey(key)
    if (!workingDays.includes(name) || holidayOn(holidays, key)) continue
    if (!(slots || []).some((s) => s.day === name)) continue
    return { dateKey: key, dayName: name, dateLabel: formatKey(key), daysAway: step }
  }
  return null
}

/**
 * What the office records about the class itself: grade, stream, home room, the
 * bell schedule that times its periods, its class teacher and its group. Read
 * from the section row — a student never edits any of it.
 */
export function classFacts({ section = '', sections = [], schedules = [], teachers = [], groups = [], slots = [], days = DAYS, periodsForSection = periodsFor, at } = {}) {
  const sec = (sections || []).find((s) => String(s.name) === String(section)) || null
  const rows = section ? periodsForSection(section, at) : []
  const schedule = (schedules || []).find((s) => String(s.id) === String(sec?.bell_schedule_id)) || null
  const teacherId = sec?.class_teacher_id || sec?.mentor_teacher_id || null
  const classTeacher = (teachers || []).find((t) => String(t.id) === String(teacherId)) || null
  const group = (groups || []).find((g) => String(g.class_section) === String(section) || String(g.class_section_id) === String(sec?.id)) || null
  const board = slotsForClass(slots, section)
  /* Row-level security lets a student read only their own profile row, so in live
     mode the staff directory arrives empty and the class teacher's name and
     subject have to come from a row the student is allowed to read: their own
     board. The directory stays the preferred source — it is the office's record —
     and this is the fallback that keeps the fact on screen in both modes. */
  const boardTeacher = teacherId ? board.find((s) => String(s.teacher_id) === String(teacherId)) || null : null
  const workingDays = Array.isArray(days) && days.length ? days : DAYS
  const perDay = workingDays.map((d) => board.filter((s) => s.day === d).length)
  const taught = perDay.filter((n) => n > 0)

  return {
    name: section || '',
    exists: Boolean(sec),
    grade: sec?.grade ?? null,
    stream: sec?.stream || '',
    room: sec?.default_room || '',
    active: sec?.is_active !== false,
    bellName: schedule?.name || '',
    bellId: sec?.bell_schedule_id || null,
    periods: rows.length,
    firstBell: rows[0]?.start || '',
    lastBell: rows.length ? rows[rows.length - 1].end : '',
    classTeacher: classTeacher?.full_name || sec?.mentor_teacher_name || boardTeacher?.teacher_name || '',
    classTeacherSubject: classTeacher?.subject || boardTeacher?.subject || '',
    groupId: group?.id || null,
    groupName: group?.name || '',
    daysOnBoard: taught.length,
    periodsPerDay: taught.length ? `${Math.min(...taught)}–${Math.max(...taught)}` : '0',
  }
}

/**
 * The student's enrolment history as the office filed it. Read-only everywhere:
 * the rows are the record, and only a school-issued class code — verified by the
 * server — may add to it.
 */
export function enrolmentFacts({ enrollments = [], section = '', sessions = [] } = {}) {
  /* The demo flattens the session name onto the row and a live join does not, so
     it is resolved here once: a screen must not show a blank session because of
     the mode the school is running in. */
  const rows = (enrollments || [])
    .map((e) => ({ ...e, session_name: e.session_name || (sessions || []).find((s) => String(s.id) === String(e.academic_session_id))?.name || null }))
    .sort((a, b) => String(b.enrolled_at || '').localeCompare(String(a.enrolled_at || '')))
  const active = rows.find((e) => e.enrollment_status === 'active' && (!section || String(e.class_section) === String(section))) || rows.find((e) => e.enrollment_status === 'active') || null
  const sessionNames = distinct(rows.map((e) => e.session_name || (sessions || []).find((s) => String(s.id) === String(e.academic_session_id))?.name))
  return {
    rows,
    active,
    total: rows.length,
    changes: rows.length > 1 ? rows.length - 1 : 0,
    sessionNames,
    matchesProfile: active ? String(active.class_section) === String(section) : !section,
  }
}

/**
 * Homework exactly as the school records it: one published note per period of
 * the standing board, placed on the date that period falls in this week. Sorted
 * by when the period happens, so "already held" and "still to come" are facts
 * about the clock rather than invented statuses. Nothing here is overdue and
 * nothing here is complete, because no record says so.
 */
export function homeworkList({ slots = [], plan = null, days = DAYS, holidays = [], records = [], periodsForSection = periodsFor, at } = {}) {
  const ctx = { periodsForSection, at, records }
  const workingDays = Array.isArray(days) && days.length ? days : DAYS
  const todayKey = plan?.dateKey || ''
  const items = slotsForClass(slots)
    .filter(hasHomework)
    .filter((s) => workingDays.includes(s.day))
    .map((s) => {
      const row = boardRow(s, plan, ctx)
      const occ = occurrenceOfRow(row, todayKey)
      const holiday = occ.dateKey ? holidayOn(holidays, occ.dateKey) : null
      const held = occ.when === 'earlier' || (occ.when === 'today' && plan?.runs && row.state === SLOT_STATE.COMPLETED)
      return {
        ...row,
        dateKey: occ.dateKey,
        dateLabel: occ.dateKey ? formatKey(occ.dateKey) : '',
        occurrence: occ.when,
        holiday,
        /** "Held" / "Today" / "Later this week" — derived from the clock only. */
        when: holiday ? 'Day closed' : occ.when === 'earlier' ? 'Period held' : occ.when === 'today' ? (plan?.runs && row.state === SLOT_STATE.COMPLETED ? 'Period held' : row.state === SLOT_STATE.LIVE ? 'Period running' : 'Later today') : 'Later this week',
        held: Boolean(held) && !holiday,
        tone: holiday ? 'neutral' : held ? 'neutral' : row.state === SLOT_STATE.LIVE ? 'success' : 'brand',
      }
    })
    .sort((a, b) => weekIndexOf(a.day) - weekIndexOf(b.day) || (a.startMinutes ?? 1440) - (b.startMinutes ?? 1440) || a.period - b.period)

  const bySubject = distinct(items.map((i) => i.subject))
    .map((subject) => ({ subject, items: items.filter((i) => i.subject === subject) }))
    .sort((a, b) => a.subject.localeCompare(b.subject))

  return {
    items,
    bySubject,
    total: items.length,
    held: items.filter((i) => i.held).length,
    laterToday: items.filter((i) => i.when === 'Later today').length,
    running: items.filter((i) => i.when === 'Period running').length,
    laterThisWeek: items.filter((i) => i.when === 'Later this week').length,
    onClosedDays: items.filter((i) => i.holiday).length,
    subjects: bySubject.length,
    notes: {
      total: `${items.length} period${pl(items.length)} on your board carry a published note. The school records no due date and no submission, so none of them can be overdue or complete — the only status shown is whether that period has happened yet this week.`,
    },
  }
}

const occurrenceOfRow = (row, todayKey) => {
  if (!row?.day || !todayKey) return { dateKey: '', when: 'unknown', daysAway: null }
  const daysAway = weekIndexOf(row.day) - weekIndexOf(todayKey)
  return { dateKey: addDaysToKey(todayKey, daysAway) || '', when: daysAway < 0 ? 'earlier' : daysAway === 0 ? 'today' : 'later', daysAway }
}

/** The one date-key the school clock is on, so no screen derives its own. */
export function weekWindow(todayKey) {
  if (!todayKey) return { start: '', end: '', dates: [] }
  const start = addDaysToKey(todayKey, -Math.max(0, weekIndexOfKey(todayKey)))
  const dates = Array.from({ length: 7 }, (_, i) => addDaysToKey(start, i))
  return { start, end: dates[6], dates }
}

/** The next school day key, exposed so a screen never re-implements the skip. */
export const nextOpenDayKey = (todayKey, { days = DAYS, holidays = [] } = {}) => nextSchoolDayKey(todayKey, { days, holidays })
