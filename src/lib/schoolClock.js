/**
 * The school clock: one service that answers "what is happening now?".
 *
 * Before this, three screens each answered it themselves — the teacher's header
 * chip used the school-wide fallback bell list, the live rail used whichever
 * schedule it was handed, and the student hero used the section's own — so the
 * same minute could be "P3 in progress" in one place and "Between periods" in
 * the next. Everything here reads the same hydrated configuration
 * (`DAYS`, the bell schedules) and the school clock from `useApp().now`, whose
 * local fields are already the school's wall time (real or simulated).
 *
 * The states are exhaustive and mutually exclusive. A day is exactly one of:
 * a holiday, a weekly off, before the first bell, in a period, between two
 * periods, after the last bell, or without a schedule — so the UI can never
 * print "Between periods" and "Last period of the day" at the same time.
 *
 * Pure and side-effect free, so the same rules can be asserted in node.
 */

import { BREAK_GAP_MIN, DAYS, PERIODS, periodRows, periodsFor, to12h, toMinutes } from './bellSchedule.js'
import { ISO_DATE, WEEK_ORDER, addDaysToKey, dateKeyOf, daysBetweenKeys, formatKey, weekdayNameOfKey } from './schoolTime.js'
import { holidayOn } from './calendar.js'

/** The seven mutually exclusive states of a school day. */
export const DAY_STATE = {
  HOLIDAY: 'holiday',
  WEEKLY_OFF: 'weekly-off',
  BEFORE_SCHOOL: 'before-school',
  IN_PROGRESS: 'in-progress',
  BETWEEN_PERIODS: 'between-periods',
  AFTER_SCHOOL: 'after-school',
  NO_SCHEDULE: 'no-schedule',
}

/** Where a period sits relative to the clock. */
export const SLOT_STATE = {
  COMPLETED: 'completed',
  LIVE: 'live',
  UPCOMING: 'upcoming',
  NOT_TODAY: 'not-today',
}

/** What the office has done with a cover assignment, and what the clock says. */
export const SUB_STATUS = {
  UPCOMING: 'upcoming',
  ACTIVE: 'active',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
}

export const SUB_STATUS_META = {
  [SUB_STATUS.UPCOMING]: { label: 'Upcoming', tone: 'warning', blurb: 'Still to come — report to the room at the bell.' },
  [SUB_STATUS.ACTIVE]: { label: 'Running now', tone: 'accent', blurb: 'This period is on right now.' },
  [SUB_STATUS.COMPLETED]: { label: 'Covered', tone: 'success', blurb: 'This cover has already been taught.' },
  [SUB_STATUS.CANCELLED]: { label: 'Cancelled', tone: 'neutral', blurb: 'The office released this cover.' },
}

/** A short, non-contradictory phrase for each state. */
export const STATE_LABEL = {
  [DAY_STATE.HOLIDAY]: 'School holiday',
  [DAY_STATE.WEEKLY_OFF]: 'Not a school day',
  [DAY_STATE.BEFORE_SCHOOL]: 'Before the first bell',
  [DAY_STATE.IN_PROGRESS]: 'Period in progress',
  [DAY_STATE.BETWEEN_PERIODS]: 'Between periods',
  [DAY_STATE.AFTER_SCHOOL]: 'After the last bell',
  [DAY_STATE.NO_SCHEDULE]: 'No bell schedule',
}

/** Monday-first index of a weekday name *or* a date key. */
export const weekIndexOf = (value) => {
  const s = String(value || '')
  return WEEK_ORDER.indexOf(ISO_DATE.test(s.slice(0, 10)) ? weekdayNameOfKey(s) : s)
}

/**
 * A period's name in prose. The zero period's own label is "0", which reads as a
 * count — "0 in progress" — so it is written out wherever a sentence needs it.
 */
export const periodName = (row) => {
  if (!row) return ''
  const label = String(row.label ?? `P${row.n}`)
  return Number(row.n) === 0 || label === '0' ? 'Zero period' : label
}

export const minutesOfDay = (date) => {
  const d = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(d.getTime())) return 0
  return d.getHours() * 60 + d.getMinutes()
}

export const fmtHHMM = (mins) => {
  const m = ((Math.round(mins) % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** "12 min", "1 h 05" — a duration, never a clock time. */
export function durationLabel(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0))
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const rest = m % 60
  return rest ? `${h} h ${String(rest).padStart(2, '0')}` : `${h} h`
}

/**
 * The bell rows a set of sections actually sits, in the order the day runs.
 * A teacher with a senior class and a junior class runs on the union of the two
 * schedules — taking the first slot's section (what the timetable page did)
 * silently hides every period that only exists in the other schedule.
 */
export function rowsForSections(sections = [], at) {
  const rows = periodRows((sections || []).filter(Boolean), at)
  return orderRows(rows)
}

/** Period definitions ordered by the time they start, then by number. */
export function orderRows(rows = []) {
  return [...(rows || [])].sort((a, b) => toMinutes(a.start) - toMinutes(b.start) || Number(a.n) - Number(b.n))
}

/** The period running across the school right now, or null. Used to say
 *  "P3 is running, you are free" instead of implying the teacher is in class. */
export function runningBell(rows, minutes) {
  const list = rows?.length ? rows : PERIODS
  const m = Number(minutes)
  if (!Number.isFinite(m)) return null
  return list.find((p) => m >= toMinutes(p.start) && m < toMinutes(p.end)) || null
}

/** The next configured school day after `dateKey` — skipping weekly offs and
 *  holidays — as a date key, or null if none exists in the next fortnight. */
export function nextSchoolDayKey(dateKey, { days = DAYS, holidays = [], from = 1, until = 14 } = {}) {
  if (!dateKey) return null
  for (let step = from; step <= until; step += 1) {
    const key = addDaysToKey(dateKey, step)
    if (!key) continue
    if (!days.includes(weekdayNameOfKey(key))) continue
    if (holidayOn(holidays, key)) continue
    return key
  }
  return null
}

/**
 * The plan for one day. `rows` are the bells that matter to the reader — a
 * teacher's own sections, a student's class — so "after the last bell" means
 * *their* day has finished, not necessarily the whole school's.
 */
export function dayPlan({ now = new Date(), rows = [], days = DAYS, holidays = [], todayKey = '', timezone = '' } = {}) {
  const ordered = orderRows(rows)
  const dateKey = todayKey || dateKeyOf(now)
  const dayName = weekdayNameOfKey(dateKey)
  const minutes = minutesOfDay(now)
  const isWorkingDay = days.includes(dayName)
  const holiday = holidayOn(holidays, dateKey)

  const first = ordered[0] || null
  const last = ordered[ordered.length - 1] || null
  const firstStart = first ? toMinutes(first.start) : null
  const lastEnd = last ? toMinutes(last.end) : null

  /* Nothing runs on a holiday or a weekly off, so there is no current bell, no
     next bell today and no bell that "just ended" — claiming one is what made a
     Sunday read as "between periods, next at 11:20". */
  const runs = isWorkingDay && !holiday && ordered.length > 0
  const current = runs ? ordered.find((p) => minutes >= toMinutes(p.start) && minutes < toMinutes(p.end)) || null : null
  const nextToday = runs ? ordered.find((p) => toMinutes(p.start) > minutes) || null : null
  const previousToday = runs ? [...ordered].reverse().find((p) => toMinutes(p.end) <= minutes) || null : null

  let state
  if (holiday) state = DAY_STATE.HOLIDAY
  else if (!isWorkingDay) state = DAY_STATE.WEEKLY_OFF
  else if (!ordered.length) state = DAY_STATE.NO_SCHEDULE
  else if (current) state = DAY_STATE.IN_PROGRESS
  else if (minutes < firstStart) state = DAY_STATE.BEFORE_SCHOOL
  else if (minutes >= lastEnd) state = DAY_STATE.AFTER_SCHOOL
  else state = DAY_STATE.BETWEEN_PERIODS

  /* A break is a gap in the bell list, not a period: derived from the same
     rows, so an admin who lengthens the winter break needs no code change. */
  let interlude = null
  if (state === DAY_STATE.BETWEEN_PERIODS && previousToday && nextToday) {
    const gap = toMinutes(nextToday.start) - toMinutes(previousToday.end)
    if (gap >= BREAK_GAP_MIN) interlude = { label: gap >= 40 ? 'Lunch' : 'Break', minutes: gap, until: toMinutes(nextToday.start) - minutes }
  }

  /* The next bell for these sections: later today, or the first bell of the
     next day the school actually runs. Never "23:59", never a weekly off. */
  let nextOccurrence = null
  if (nextToday) {
    nextOccurrence = {
      today: true,
      dateKey,
      dayName,
      row: nextToday,
      startsIn: toMinutes(nextToday.start) - minutes,
      startsAt: nextToday.start,
    }
  } else if (ordered.length) {
    /* Nothing left today (or nothing runs today at all): the next bell is the
       first period of the next day the school is actually open. */
    const nextKey = nextSchoolDayKey(dateKey, { days, holidays })
    if (nextKey) {
      nextOccurrence = {
        today: false,
        dateKey: nextKey,
        dayName: weekdayNameOfKey(nextKey),
        row: ordered[0],
        startsIn: daysBetweenKeys(dateKey, nextKey) * 1440 - minutes + toMinutes(ordered[0].start),
        startsAt: ordered[0].start,
      }
    }
  }

  return {
    dateKey,
    dayName,
    dayLabel: formatKey(dateKey),
    timezone,
    isWorkingDay,
    holiday,
    days,
    rows: ordered,
    first,
    last,
    firstStart,
    lastEnd,
    minutes,
    clock: fmtHHMM(minutes),
    clock12: to12h(fmtHHMM(minutes)),
    state,
    stateLabel: STATE_LABEL[state],
    current,
    /** True when the running period is the day's last — the only condition under
     *  which "last period of the day" may be said. */
    isLastBell: Boolean(current && last && current.n === last.n),
    minutesLeft: current ? Math.max(0, toMinutes(current.end) - minutes) : 0,
    progress: current ? Math.min(1, Math.max(0, (minutes - toMinutes(current.start)) / Math.max(1, toMinutes(current.end) - toMinutes(current.start)))) : 0,
    previousToday,
    nextToday,
    nextOccurrence,
    interlude,
    /** Does anything run at all on this date? Holidays and weekly offs do not. */
    runs,
  }
}

/**
 * One sentence pair for a plan, safe to print anywhere. It never names a next
 * bell that does not exist, and never calls a finished day "between periods".
 */
export function planSummary(plan) {
  if (!plan) return { headline: 'No schedule loaded', detail: '' }
  switch (plan.state) {
    case DAY_STATE.HOLIDAY:
      return {
        headline: `${plan.holiday?.title || plan.holiday?.name || 'School holiday'} · ${plan.dayName}`,
        detail: `${plan.dayLabel} is a school holiday, so no period runs. The next school day is ${
          plan.nextOccurrence ? `${plan.nextOccurrence.dayName} ${formatKey(plan.nextOccurrence.dateKey)}` : 'not published yet'
        }.`,
      }
    case DAY_STATE.WEEKLY_OFF:
      return {
        headline: `${plan.dayName} is not a school day`,
        detail: plan.nextOccurrence
          ? `The next school day is ${plan.nextOccurrence.dayName} ${formatKey(plan.nextOccurrence.dateKey)}, starting at ${plan.nextOccurrence.startsAt}.`
          : 'No further school day is configured.',
      }
    case DAY_STATE.NO_SCHEDULE:
      return { headline: 'No bell schedule', detail: `${plan.dayName} has no periods configured for this selection.` }
    case DAY_STATE.BEFORE_SCHOOL:
      return {
        headline: `Before the first bell · ${plan.clock}`,
        detail: plan.nextOccurrence
          ? `${plan.dayName} starts at ${plan.first.start} (${periodName(plan.first)}) — in ${durationLabel(plan.nextOccurrence.startsIn)}.`
          : `${plan.dayName} starts at ${plan.first.start}.`,
      }
    case DAY_STATE.IN_PROGRESS:
      return {
        headline: `${periodName(plan.current)} in progress · ends at ${plan.current.end}`,
        detail: `${durationLabel(plan.minutesLeft)} left of ${plan.current.start}–${plan.current.end}${
          plan.isLastBell ? ' — this is the last period of the day.' : '.'
        }`,
      }
    case DAY_STATE.BETWEEN_PERIODS:
      return {
        headline: plan.interlude ? `${plan.interlude.label} · ${plan.clock}` : `Between periods · ${plan.clock}`,
        detail: `${plan.previousToday ? `${periodName(plan.previousToday)} ended at ${plan.previousToday.end}` : 'No period has run yet'}${
          plan.nextToday ? ` · ${periodName(plan.nextToday)} starts at ${plan.nextToday.start} (in ${durationLabel(toMinutes(plan.nextToday.start) - plan.minutes)})` : ''
        }.`,
      }
    case DAY_STATE.AFTER_SCHOOL:
    default:
      return {
        headline: `After the last bell · ${plan.clock}`,
        detail: `${plan.dayName} finished at ${plan.last ? plan.last.end : '—'}${
          plan.nextOccurrence ? ` · the next school day is ${plan.nextOccurrence.dayName} ${formatKey(plan.nextOccurrence.dateKey)}` : ''
        }.`,
      }
  }
}

/* ------------------------------------------------------------------ slots -- */

/**
 * A slot's own bell: the period definition from *its section's* schedule, plus
 * the derived clock times and duration. Reading the school-wide fallback
 * instead is what made a senior P4 print as 11:20–12:00 when the class actually
 * sits 11:00–11:40.
 */
export function slotWindow(slot, { periodsForSection = periodsFor, at } = {}) {
  const rows = periodsForSection ? periodsForSection(slot?.class_section, at) : PERIODS
  const list = rows?.length ? rows : PERIODS
  const row = list.find((p) => Number(p.n) === Number(slot?.period)) || list.find((p) => String(p.label) === String(slot?.period)) || null
  const start = row?.start || ''
  const end = row?.end || ''
  const startMinutes = row ? toMinutes(start) : null
  const endMinutes = row ? toMinutes(end) : null
  return {
    row,
    /** False when the section's schedule has no such period — the row is off the
     *  board and must be reported, never silently timed against another bell. */
    onSchedule: Boolean(row),
    /* `row.label` is the schedule's own text, which is "0" for a zero period;
       `periodName` turns that into something a person reads. */
    label: row ? periodName(row) : `P${slot?.period}`,
    start,
    end,
    startMinutes,
    endMinutes,
    durationMinutes: startMinutes === null || endMinutes === null ? null : Math.max(0, endMinutes - startMinutes),
    time: start && end ? `${start}–${end}` : '—',
  }
}

/** Chronological order by the bell each row actually sits at, not by its number. */
export function sortChronologically(slots = [], ctx = {}) {
  return [...(slots || [])].sort((a, b) => {
    const wa = slotWindow(a, ctx)
    const wb = slotWindow(b, ctx)
    const byStart = (wa.startMinutes ?? 1440) - (wb.startMinutes ?? 1440)
    if (byStart) return byStart
    const byDay = weekIndexOf(a.day) - weekIndexOf(b.day)
    return byDay || Number(a.period) - Number(b.period)
  })
}

/** Completed / live / upcoming for one of the reader's own rows. */
export function slotState(slot, plan, ctx = {}) {
  if (!plan || slot?.day !== plan.dayName) return SLOT_STATE.NOT_TODAY
  if (!plan.runs) return SLOT_STATE.NOT_TODAY
  const w = slotWindow(slot, ctx)
  if (w.startMinutes === null) return SLOT_STATE.UPCOMING
  if (plan.minutes >= w.endMinutes) return SLOT_STATE.COMPLETED
  if (plan.minutes >= w.startMinutes) return SLOT_STATE.LIVE
  return SLOT_STATE.UPCOMING
}

/**
 * What a period of today is called once the clock has judged it — and how that
 * judgement is drawn. One vocabulary for the whole app: the day list, the
 * timetable rail and every row pill read their label, tint and edge from here,
 * so a state can never be named one way on one page and another way elsewhere.
 */
export const SLOT_STATE_META = {
  [SLOT_STATE.COMPLETED]: { label: 'Completed', tone: 'success', pill: 'pill-success', mod: 'is-done' },
  [SLOT_STATE.LIVE]: { label: 'Live Now', tone: 'brand', pill: 'pill-brand', mod: 'is-live' },
  [SLOT_STATE.UPCOMING]: { label: 'Upcoming', tone: 'neutral', pill: 'pill-neutral', mod: '' },
  [SLOT_STATE.NOT_TODAY]: { label: 'Another day', tone: 'neutral', pill: 'pill-neutral', mod: '' },
}

/* ---------------------------------------------------------- occurrences -- */

/**
 * The date a weekday-named board row falls on *this week*. The board repeats
 * weekly and stores no date, so this is a derived occurrence and every screen
 * says so: "Thursday 10 Dec" is this week's Thursday, not a stored appointment.
 */
export function occurrenceOf(dayName, todayKey) {
  if (!dayName || !todayKey) return { dateKey: '', dayName: dayName || '', when: 'unknown', daysAway: null }
  const daysAway = weekIndexOf(dayName) - weekIndexOf(todayKey)
  const dateKey = addDaysToKey(todayKey, daysAway) || ''
  return { dateKey, dayName, daysAway, when: daysAway < 0 ? 'earlier' : daysAway === 0 ? 'today' : 'later' }
}

/**
 * One cover assignment, read from the same slot record the timetable uses and
 * enriched with the substitution row when the office wrote one. Status comes
 * from the record (`cancelled`) or from the clock (`upcoming` / `active` /
 * `completed`) — a cover that has already been taught is never listed as
 * something still to come.
 */
export function substitutionView({ slot, record = null, plan, holidays = [], periodsForSection = periodsFor, at } = {}) {
  if (!slot || !plan) return null
  const w = slotWindow(slot, { periodsForSection, at })
  const occ = occurrenceOf(slot.day, plan.dateKey)
  const holiday = occ.dateKey ? holidayOn(holidays, occ.dateKey) : null
  const days = Array.isArray(plan.days) && plan.days.length ? plan.days : DAYS
  const onWorkingDay = days.includes(slot.day)
  const cancelled = String(record?.status || '').toLowerCase() === 'cancelled'

  let status
  if (cancelled) status = SUB_STATUS.CANCELLED
  else if (occ.when === 'earlier') status = SUB_STATUS.COMPLETED
  else if (occ.when === 'later') status = SUB_STATUS.UPCOMING
  else if (w.startMinutes === null) status = SUB_STATUS.UPCOMING
  else if (plan.minutes >= w.endMinutes) status = SUB_STATUS.COMPLETED
  else if (plan.minutes >= w.startMinutes) status = SUB_STATUS.ACTIVE
  else status = SUB_STATUS.UPCOMING

  const runs = !cancelled && !holiday && onWorkingDay !== false
  const meta = SUB_STATUS_META[status]

  return {
    id: record?.id || slot.id,
    slotId: slot.id,
    status,
    statusLabel: meta.label,
    tone: meta.tone,
    blurb: meta.blurb,
    /** This week's occurrence of the board's weekday — derived, and labelled so. */
    dateKey: occ.dateKey,
    dateLabel: occ.dateKey ? formatKey(occ.dateKey) : '',
    dayName: slot.day,
    occurrence: occ.when,
    runs,
    holiday,
    period: slot.period,
    periodLabel: w.label,
    start: w.start,
    end: w.end,
    time: w.time,
    durationMinutes: w.durationMinutes,
    onSchedule: w.onSchedule,
    classSection: slot.class_section,
    subject: slot.subject,
    room: slot.room || '',
    originalTeacher: record?.absent_teacher_name || slot.teacher_name || '',
    substituteTeacher: record?.substitute_teacher_name || slot.substitute_teacher_name || '',
    reason: record?.reason || slot.sub_notes || '',
    assignedAt: record?.assigned_at || null,
    recordStatus: record?.status || null,
    /** Minutes until it starts; negative once it has. */
    startsIn: w.startMinutes === null || occ.when !== 'today' ? null : w.startMinutes - plan.minutes,
  }
}

/** Upcoming-first ordering for a list of cover assignments. */
export function sortSubstitutions(list = []) {
  const rank = { [SUB_STATUS.ACTIVE]: 0, [SUB_STATUS.UPCOMING]: 1, [SUB_STATUS.COMPLETED]: 2, [SUB_STATUS.CANCELLED]: 3 }
  return [...list].sort(
    (a, b) =>
      (rank[a.status] ?? 9) - (rank[b.status] ?? 9) ||
      String(a.dateKey || '').localeCompare(String(b.dateKey || '')) ||
      toMinutes(a.start || '00:00') - toMinutes(b.start || '00:00') ||
      Number(a.period) - Number(b.period),
  )
}
