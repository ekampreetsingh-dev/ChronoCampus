/**
 * School time. One place for "which day is it for this school?" and "how is an
 * instant written down?".
 *
 * Two clocks matter and they are not the same thing:
 *
 *  - the school clock (`useApp().now`) — the wall time of the school's own
 *    timezone, and in pitch mode a simulated school day. Its *local* fields are
 *    the school's wall time, so `dateKeyOf(now)` is the day the school is on.
 *  - real instants — audit rows, notifications and absence records are stored as
 *    ISO timestamps. They must be read in the school's timezone, never in the
 *    browser's, or a change made at 23:40 IST lands on the wrong day for anyone
 *    viewing the dashboard from another zone.
 *
 * Everything here is pure so the numbers on the dashboard can be tested in node
 * against the same rules the UI uses.
 */

import { DAYS } from './bellSchedule.js'

/** Full weekday names, Sunday first, matching `Date.prototype.getDay()`. */
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** Monday = 0 … Sunday = 6, the order the timetable board uses. */
export const WEEK_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

const pad2 = (n) => String(n).padStart(2, '0')

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** `YYYY-MM-DD` from a Date's own fields — no timezone shift, no UTC surprise. */
export const dateKeyOf = (date) => {
  const d = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/**
 * A date-only string is a calendar day, not an instant. Parsing it as UTC puts
 * the evening before in every zone west of Greenwich, so it is read as local
 * noon instead — the one hour that is the same day everywhere.
 */
export function parseDateKey(key) {
  const m = ISO_DATE.exec(String(key || '').slice(0, 10))
  if (!m) return null
  const [y, mo, d] = m[0].split('-').map(Number)
  const date = new Date(y, mo - 1, d, 12, 0, 0, 0)
  return Number.isNaN(date.getTime()) ? null : date
}

/** Accepts `YYYY-MM-DD`, a full ISO instant or a Date, and returns a date key. */
export function toDateKey(value) {
  if (!value) return ''
  if (value instanceof Date) return dateKeyOf(value)
  const s = String(value)
  if (ISO_DATE.test(s.slice(0, 10)) && s.length === 10) return s.slice(0, 10)
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? '' : dateKeyOf(d)
}

export function addDaysToKey(key, days) {
  const d = parseDateKey(key)
  if (!d) return ''
  d.setDate(d.getDate() + Number(days || 0))
  return dateKeyOf(d)
}

/** Whole days between two date keys; negative when `to` is earlier. */
export function daysBetweenKeys(fromKey, toKey) {
  const a = parseDateKey(fromKey)
  const b = parseDateKey(toKey)
  if (!a || !b) return 0
  return Math.round((b.getTime() - a.getTime()) / 86400000)
}

export const weekdayNameOfKey = (key) => {
  const d = parseDateKey(key)
  return d ? WEEKDAY_NAMES[d.getDay()] : ''
}

/** Monday-first index of a date key, the same index the board's columns use. */
export const weekIndexOfKey = (key) => WEEK_ORDER.indexOf(weekdayNameOfKey(key))

/** Is this date key one of the school's configured working days? */
export const isWorkingDayKey = (key, days = DAYS) => days.includes(weekdayNameOfKey(key))

/**
 * The school day a date belongs to. A Sunday (or any day the school does not
 * run) rolls forward to the next configured working day, so the demo clock and
 * the demo register always describe a day the school is actually open.
 */
export function schoolDayFrom(date, days = DAYS) {
  const base = date instanceof Date ? new Date(date) : new Date(date || Date.now())
  if (Number.isNaN(base.getTime())) base.setTime(Date.now())
  const list = Array.isArray(days) && days.length ? days : DAYS
  if (!list.includes(WEEKDAY_NAMES[base.getDay()])) {
    for (let step = 1; step <= 7; step += 1) {
      const next = new Date(base)
      next.setDate(next.getDate() + step)
      if (list.includes(WEEKDAY_NAMES[next.getDay()])) {
        base.setTime(next.getTime())
        break
      }
    }
  }
  return { dateKey: dateKeyOf(base), dayName: WEEKDAY_NAMES[base.getDay()], date: base }
}

/* --------------------------------------------------------------- zones ---- */

const safeZone = (tz) => {
  if (!tz) return undefined
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz })
    return tz
  } catch {
    return undefined
  }
}

/** The date key an instant falls on *in the school's timezone*. */
export function dateKeyInZone(instant, tz) {
  const at = instant instanceof Date ? instant : new Date(instant)
  if (Number.isNaN(at.getTime())) return ''
  const zone = safeZone(tz)
  if (!zone) return dateKeyOf(at)
  try {
    // en-CA renders YYYY-MM-DD, which is exactly the key shape we store.
    return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
  } catch {
    return dateKeyOf(at)
  }
}

/** Monday-first weekday index of an instant in the school's timezone. */
export function weekIndexInZone(instant, tz) {
  const key = dateKeyInZone(instant, tz)
  return key ? weekIndexOfKey(key) : -1
}

export function formatInZone(instant, tz, opts = {}) {
  const at = instant instanceof Date ? instant : new Date(instant)
  if (Number.isNaN(at.getTime())) return '—'
  const zone = safeZone(tz)
  try {
    return new Intl.DateTimeFormat('en-GB', zone ? { timeZone: zone, ...opts } : { ...opts }).format(at)
  } catch {
    return new Intl.DateTimeFormat('en-GB', opts).format(at)
  }
}

export const formatTimeInZone = (instant, tz) => formatInZone(instant, tz, { hour: '2-digit', minute: '2-digit', hour12: false })

export const formatDayMonth = (instant, tz) => formatInZone(instant, tz, { day: '2-digit', month: 'short' })

export const formatFullDate = (instant, tz) => formatInZone(instant, tz, { day: '2-digit', month: 'short', year: 'numeric' })

/** `Asia/Kolkata` reads as `Kolkata` — enough to say which clock a time is on. */
export const zoneLabel = (tz) => String(tz || '').split('/').pop().replace(/_/g, ' ')

export const formatDateTimeInZone = (instant, tz) =>
  `${formatFullDate(instant, tz)} · ${formatTimeInZone(instant, tz)}${tz ? ` ${zoneLabel(tz)}` : ''}`

/** A date key written for a human, in the school's own calendar. */
export const formatKey = (key, opts = { day: '2-digit', month: 'short' }) => {
  const d = parseDateKey(key)
  return d ? new Intl.DateTimeFormat('en-GB', opts).format(d) : '—'
}

/**
 * Relative label for a stored instant. A future timestamp must never read as
 * "just now" — that would present something that has not happened as history —
 * so the sign is kept and the wording follows it.
 */
export function relativeLabel(instant, nowMs = Date.now()) {
  const at = instant instanceof Date ? instant.getTime() : new Date(instant).getTime()
  if (Number.isNaN(at)) return '—'
  const mins = Math.round((nowMs - at) / 60000)
  const future = mins < 0
  const abs = Math.abs(mins)
  if (abs < 1) return 'just now'
  if (abs < 60) return future ? `in ${abs}m` : `${abs}m ago`
  if (abs < 1440) {
    const h = Math.round(abs / 60)
    return future ? `in ${h}h` : `${h}h ago`
  }
  if (abs < 43200) {
    const d = Math.round(abs / 1440)
    return future ? `in ${d}d` : `${d}d ago`
  }
  if (abs < 525600) {
    const m = Math.round(abs / 43200)
    return future ? `in ${m}mo` : `${m}mo ago`
  }
  const y = Math.round(abs / 525600)
  return future ? `in ${y}y` : `${y}y ago`
}

/** A count for the screen: 2459 reads as 2,459, and a non-number passes through. */
export const formatCount = (value) => {
  const n = Number(value)
  return Number.isFinite(n) ? n.toLocaleString('en-GB') : String(value ?? '—')
}

/** True when the instant falls on `dateKey` in the school's timezone. */
export const isSameDayInZone = (instant, dateKey, tz) => dateKeyInZone(instant, tz) === dateKey

/**
 * A rolling window of `days` date keys ending on `endKey`, oldest first. Used to
 * give every "last 7 days" chart one explicit, stated range.
 */
export function keyWindow(endKey, days = 7) {
  const out = []
  for (let i = Number(days) - 1; i >= 0; i -= 1) out.push(addDaysToKey(endKey, -i))
  return out.filter(Boolean)
}
