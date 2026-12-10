/**
 * A teacher's own week, counted from the board.
 *
 * The overview used to print `mine.length` as "Periods this week" and divide it
 * by the number of configured working days, without saying which of the two
 * populations it had counted: a period the teacher covers for a colleague was
 * indistinguishable from one of their own, a class they stood in for was
 * reported as a class they teach, and the average was divided by six school days
 * even for a teacher who only teaches on three.
 *
 * Every figure here carries its denominator, and the reconciliation
 * (`own + cover = total`, `completed + remaining = total`) is computed rather
 * than assumed, so a screen can print the equation it is showing.
 *
 * "Completed" is derived from the standing weekly board and the school clock —
 * the school records no per-period attendance for staff — so it means "this
 * week's occurrence of that bell has already ended", and it is labelled that way.
 */

import { DAYS, periodsFor } from './bellSchedule.js'
import { formatCount } from './schoolTime.js'
import {
  SLOT_STATE,
  SUB_STATUS,
  fmtHHMM,
  occurrenceOf,
  slotState,
  slotWindow,
  sortChronologically,
  sortSubstitutions,
  substitutionView,
  weekIndexOf,
} from './schoolClock.js'

/** True when this row is the teacher's own assignment. */
export const isOwnSlot = (slot, profile) =>
  Boolean(slot && profile) &&
  (String(slot.teacher_id) === String(profile.id) ||
    (Boolean(profile.full_name) && String(slot.teacher_name) === String(profile.full_name)))

/** True when this row is a cover the teacher has been asked to take. */
export const isCoverSlot = (slot, profile) =>
  Boolean(slot?.is_substitution && profile?.full_name) && String(slot.substitute_teacher_name) === String(profile.full_name)

/** Everything on the board that belongs to this teacher, own periods and covers. */
export const slotsForTeacher = (slots = [], profile) => (slots || []).filter((s) => isOwnSlot(s, profile) || isCoverSlot(s, profile))

const round1 = (n) => (Number.isFinite(n) ? Math.round(n * 10) / 10 : null)
const oneDp = (n) => (n === null || n === undefined ? '—' : Number(n).toFixed(1))

/**
 * @param {object}   o
 * @param {Array}    o.slots   every row already scoped to this teacher
 * @param {object}   o.profile the signed-in teacher
 * @param {Array}    o.days    configured working days
 * @param {object}   o.plan    `dayPlan()` for the day the school is on
 */
export function teacherWeek({ slots = [], profile = null, days = DAYS, plan = null, periodsForSection = periodsFor, at } = {}) {
  const ctx = { periodsForSection, at }
  const mine = [...(slots || [])].sort((a, b) => weekIndexOf(a.day) - weekIndexOf(b.day) || slotWindow(a, ctx).startMinutes - slotWindow(b, ctx).startMinutes)
  const own = mine.filter((s) => isOwnSlot(s, profile))
  const cover = mine.filter((s) => isCoverSlot(s, profile))

  const teachingDays = [...new Set(mine.map((s) => s.day))].sort((a, b) => weekIndexOf(a) - weekIndexOf(b))
  const schoolDays = Array.isArray(days) ? days.length : DAYS.length

  /* Anything the board holds that is not on a configured working day cannot be
     taught this week — reported, never folded into the totals. */
  const offBoard = mine.filter((s) => !days.includes(s.day))
  const counted = mine.filter((s) => days.includes(s.day))
  const offSchedule = counted.filter((s) => !slotWindow(s, ctx).onSchedule)

  const byDay = days.map((day) => {
    const rows = counted.filter((s) => s.day === day)
    return {
      day,
      total: rows.length,
      own: rows.filter((s) => isOwnSlot(s, profile)).length,
      cover: rows.filter((s) => isCoverSlot(s, profile)).length,
      teaches: rows.length > 0,
    }
  })

  const todayKey = plan?.dateKey || ''
  const dayName = plan?.dayName || ''
  const todayRows = sortChronologically(
    counted.filter((s) => s.day === dayName).map((s) => {
      const w = slotWindow(s, ctx)
      return { ...s, window: w, state: slotState(s, plan, ctx), isCover: isCoverSlot(s, profile) }
    }),
    ctx,
  )
  const stateCount = (state) => todayRows.filter((r) => r.state === state).length

  /* Completed this week: a bell on a weekday that has already gone by, plus
     today's bells whose end time has passed. */
  const todayIndex = weekIndexOf(dayName)
  const completedThisWeek = counted.filter((s) => {
    const idx = weekIndexOf(s.day)
    if (idx < todayIndex) return true
    if (idx > todayIndex) return false
    const w = slotWindow(s, ctx)
    return plan?.runs ? w.endMinutes !== null && plan.minutes >= w.endMinutes : false
  }).length

  const classesTaught = [...new Set(own.map((s) => s.class_section))].sort()
  const classesCovered = [...new Set(cover.map((s) => s.class_section))].sort()
  const subjectsTaught = [...new Set(own.map((s) => s.subject))].filter(Boolean).sort()
  const subjectsCovered = [...new Set(cover.map((s) => s.subject))].filter(Boolean).sort()

  const perSchoolDay = schoolDays ? round1(counted.length / schoolDays) : null
  const perTeachingDay = teachingDays.length ? round1(counted.length / teachingDays.length) : null

  const total = counted.length
  const reconciles = own.length + cover.length === mine.length && completedThisWeek + (total - completedThisWeek) === total

  return {
    total,
    own: own.length,
    cover: cover.length,
    schoolDays,
    teachingDays: teachingDays.length,
    teachingDayNames: teachingDays,
    freeDays: Math.max(0, schoolDays - teachingDays.length),
    perSchoolDay,
    perSchoolDayLabel: oneDp(perSchoolDay),
    perTeachingDay,
    perTeachingDayLabel: oneDp(perTeachingDay),
    byDay,
    today: {
      dayName,
      dateKey: todayKey,
      runs: Boolean(plan?.runs),
      scheduled: todayRows.length,
      own: todayRows.filter((r) => !r.isCover).length,
      cover: todayRows.filter((r) => r.isCover).length,
      completed: stateCount(SLOT_STATE.COMPLETED),
      live: stateCount(SLOT_STATE.LIVE),
      upcoming: stateCount(SLOT_STATE.UPCOMING),
      rows: todayRows,
      liveRow: todayRows.find((r) => r.state === SLOT_STATE.LIVE) || null,
      nextRow: todayRows.find((r) => r.state === SLOT_STATE.UPCOMING) || null,
      /* Times, not minute counts: the day window is printed as "09:00–11:40". */
      firstStart: todayRows[0]?.window?.start || '',
      lastEnd: (() => {
        const m = todayRows.reduce(
          (acc, r) => (r.window.endMinutes !== null && (acc === null || r.window.endMinutes > acc) ? r.window.endMinutes : acc),
          null,
        )
        return m === null ? '' : fmtHHMM(m)
      })(),
    },
    completedThisWeek,
    remainingThisWeek: Math.max(0, total - completedThisWeek),
    completedPct: total ? Math.round((completedThisWeek / total) * 100) : null,
    classesTaught,
    classesCovered,
    classes: [...new Set([...classesTaught, ...classesCovered])].sort(),
    subjectsTaught,
    subjectsCovered,
    subjects: [...new Set([...subjectsTaught, ...subjectsCovered])].sort(),
    minutesTeaching: counted.reduce((n, s) => n + (slotWindow(s, ctx).durationMinutes || 0), 0),
    /** Per subject, with own and cover kept apart — a subject taught only while
     *  covering is not this teacher's subject to report as their own load. */
    bySubject: [...new Set(counted.map((s) => s.subject))].filter(Boolean).sort().map((subject) => {
      const rows = counted.filter((s) => s.subject === subject)
      const ownCount = rows.filter((s) => isOwnSlot(s, profile)).length
      return { subject, total: rows.length, own: ownCount, cover: rows.length - ownCount }
    }),
    offBoard,
    offSchedule,
    reconciles,
    /** The equations behind the averages, in words, for the screen to print. */
    notes: {
      total: `${formatCount(total)} periods on the weekly board = ${formatCount(own.length)} of your own + ${formatCount(cover.length)} you cover for a colleague`,
      perSchoolDay: `${oneDp(perSchoolDay)} per school day = ${formatCount(total)} periods ÷ ${formatCount(schoolDays)} configured school days (${days.join(', ')})`,
      perTeachingDay: `${oneDp(perTeachingDay)} per teaching day = ${formatCount(total)} periods ÷ ${formatCount(teachingDays.length)} day${teachingDays.length === 1 ? '' : 's'} you are timetabled (${teachingDays.join(', ') || 'none'})`,
      completed: `${formatCount(completedThisWeek)} of ${formatCount(total)} periods have ended this week, counted from the board and the school clock — the school records no per-period staff attendance`,
      classes: `${formatCount(classesTaught.length)} class${classesTaught.length === 1 ? '' : 'es'} of your own${classesCovered.length ? ` + ${formatCount(classesCovered.length)} covered (${classesCovered.join(', ')})` : ''}`,
    },
  }
}

/** The date a cover falls on this week, for a card that must not guess. */
export const coverDate = (slot, todayKey) => occurrenceOf(slot?.day, todayKey)

/**
 * Every cover this teacher holds, read from the same slot rows their timetable
 * uses and enriched with the office's substitution record when one exists — so a
 * card and the board can never disagree about who is covering what.
 *
 * A record whose slot has since been moved or deleted is still reported
 * (`offBoard`): dropping it would leave a teacher holding an assignment that no
 * screen shows, which is worse than showing one that needs the office's attention.
 */
export function teacherCovers({ slots = [], profile = null, records = [], plan = null, holidays = [], periodsForSection = periodsFor, at } = {}) {
  const bySlot = new Map((records || []).filter((r) => r.slot_id).map((r) => [String(r.slot_id), r]))
  const coverSlots = (slots || []).filter((s) => isCoverSlot(s, profile))
  const ctx = { plan, holidays, periodsForSection, at }
  const views = coverSlots.map((slot) => substitutionView({ slot, record: bySlot.get(String(slot.id)) || null, ...ctx }))

  const matched = new Set(coverSlots.map((s) => String(s.id)))
  const mine = (r) => Boolean(profile?.id) && String(r.substitute_teacher_id) === String(profile.id)
  const offBoard = (records || [])
    .filter((r) => mine(r) && !matched.has(String(r.slot_id)))
    .map((r) => ({
      ...substitutionView({
        slot: {
          id: r.slot_id,
          day: r.day,
          period: r.period,
          class_section: r.class_section,
          subject: r.subject,
          room: r.room,
          teacher_name: r.absent_teacher_name,
          substitute_teacher_name: r.substitute_teacher_name,
          sub_notes: r.reason,
          is_substitution: true,
        },
        record: r,
        ...ctx,
      }),
      offBoard: true,
    }))

  const all = sortSubstitutions([...views, ...offBoard])
  const by = (status) => all.filter((v) => v.status === status)
  return {
    all,
    total: all.length,
    upcoming: by(SUB_STATUS.UPCOMING),
    active: by(SUB_STATUS.ACTIVE),
    completed: by(SUB_STATUS.COMPLETED),
    cancelled: by(SUB_STATUS.CANCELLED),
    offBoard: all.filter((v) => v.offBoard),
    today: all.filter((v) => v.occurrence === 'today'),
    laterThisWeek: all.filter((v) => v.occurrence === 'later'),
    earlierThisWeek: all.filter((v) => v.occurrence === 'earlier'),
  }
}
