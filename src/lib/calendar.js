/**
 * The academic calendar, read the same way everywhere.
 *
 * Calendar rows reach the dashboard from two tables — `calendar_events` and the
 * seeded `school_holidays` — and the holiday rows carry `name` where the event
 * rows carry `title`, plus an optional `ends_on` for multi-day entries. Reading
 * only `title` is what left the dashboard's upcoming list showing blank rows,
 * so both shapes are normalised here once.
 *
 * Dates are compared as `YYYY-MM-DD` strings. A date-only value parsed with
 * `new Date('2026-12-25')` is UTC midnight, which is still the 24th west of
 * Greenwich — an off-by-one that silently drops today's event.
 */

import { daysBetweenKeys, toDateKey } from './schoolTime.js'

export const CALENDAR_KINDS = {
  holiday: { label: 'Holiday', tone: 'danger' },
  exam: { label: 'Exam', tone: 'warning' },
  event: { label: 'Event', tone: 'accent' },
  break: { label: 'Break', tone: 'success' },
}

export const KIND_ORDER = ['holiday', 'exam', 'event', 'break']

export const kindMeta = (kind) => CALENDAR_KINDS[kind] || CALENDAR_KINDS.event

/** One shape for a calendar row, whichever table it came from. */
export function normaliseEvent(row = {}) {
  const date = toDateKey(row.date)
  const endsOn = row.ends_on ? toDateKey(row.ends_on) : ''
  return {
    id: row.id || `${date}-${row.title || row.name || 'entry'}`,
    title: row.title || row.name || 'Untitled entry',
    kind: CALENDAR_KINDS[row.kind] ? row.kind : 'event',
    date,
    /** Multi-day entries keep their range; a missing or backwards end is ignored. */
    endsOn: endsOn && date && endsOn > date ? endsOn : '',
    note: row.note || '',
    raw: row,
  }
}

export const normaliseCalendar = (rows = []) => (rows || []).map(normaliseEvent).filter((e) => e.date)

/**
 * Kinds that close the school. `school_holidays` also stores exams and events,
 * and those do not: a day with an exam is still a teaching day, so treating it
 * as a holiday would cancel periods that really run.
 */
export const CLOSING_KINDS = ['holiday', 'vacation', 'break']
export const isClosingKind = (kind) => CLOSING_KINDS.includes(String(kind ?? 'holiday').toLowerCase())

/**
 * The entry that closes the school on `dateKey`, or null. Multi-day closures are
 * honoured through `ends_on`; a row dated the other way round is read as a
 * single day rather than dropped.
 */
export function holidayOn(rows = [], dateKey = '') {
  const key = toDateKey(dateKey)
  if (!key) return null
  for (const row of rows || []) {
    const from = toDateKey(row?.date)
    if (!from || !isClosingKind(row?.kind)) continue
    const endsOn = toDateKey(row?.ends_on)
    const to = endsOn && endsOn > from ? endsOn : from
    if (key < from || key > to) continue
    return { ...normaliseEvent(row), kind: 'holiday', closing: true, ongoing: key > from, daysAway: daysBetweenKeys(key, from) }
  }
  return null
}

/**
 * Entries the school still has ahead of it, soonest first. An entry that started
 * earlier and is still running (`ends_on` in the future) is included and flagged
 * `ongoing` rather than being dropped as past.
 */
export function upcomingEvents(events = [], { todayKey = '', limit = 6 } = {}) {
  const today = toDateKey(todayKey)
  const list = normaliseCalendar(events)
  const ahead = list
    .filter((e) => (today ? (e.endsOn || e.date) >= today : true))
    .map((e) => ({
      ...e,
      ongoing: Boolean(today && e.date < today && e.endsOn && e.endsOn >= today),
      daysAway: today ? daysBetweenKeys(today, e.date) : null,
      daysLeft: today && e.endsOn ? daysBetweenKeys(today, e.endsOn) : null,
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.endsOn || a.date).localeCompare(b.endsOn || b.date) || a.title.localeCompare(b.title))
  return Number(limit) > 0 ? ahead.slice(0, Number(limit)) : ahead
}

/** What the calendar holds overall, for an empty state that says something useful. */
export function calendarSummary(events = [], { todayKey = '' } = {}) {
  const list = normaliseCalendar(events)
  const today = toDateKey(todayKey)
  const byKind = {}
  for (const e of list) byKind[e.kind] = (byKind[e.kind] || 0) + 1
  const upcoming = list.filter((e) => (today ? (e.endsOn || e.date) >= today : true))
  return {
    total: list.length,
    byKind,
    upcoming: upcoming.length,
    past: list.length - upcoming.length,
    nextHoliday: upcoming.filter((e) => e.kind === 'holiday').sort((a, b) => a.date.localeCompare(b.date))[0] || null,
    nextExam: upcoming.filter((e) => e.kind === 'exam').sort((a, b) => a.date.localeCompare(b.date))[0] || null,
  }
}
