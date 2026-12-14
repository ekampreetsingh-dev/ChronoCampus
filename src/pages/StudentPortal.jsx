import { createContext, useContext, useMemo, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  ArrowRightLeft,
  Bell,
  BookOpenText,
  CalendarClock,
  CalendarX2,
  Clock4,
  Coffee,
  DoorOpen,
  GraduationCap,
  Lock,
  MapPin,
  ShieldCheck,
  Sunrise,
  Sunset,
  Table2,
  Unlock,
  UserRound,
  Users,
} from 'lucide-react'
import AppShell from '../components/shell/AppShell'
import ClassCodeModal from '../components/ClassCodeModal'
import { DayRows, TimetableBoard } from '../components/timetable/Board'
import HeaderSearch from '../components/shell/HeaderSearch'
import PageTransition from '../components/shell/PageTransition'
import { StaggerGrid } from '../components/ui/motion'
import { useNotifications } from '../components/shell/NotificationPanel'
import { useApp } from '../context/AppContext'
import { useSchool } from '../hooks/useSchool'
import { periodsFor } from '../lib/bellSchedule'
import { DAY_STATE, dayPlan, durationLabel, periodName, planSummary, rowsForSections } from '../lib/schoolClock'
import { classFacts, enrolmentFacts, homeworkList, nextClassPeriod, studentWeek } from '../lib/studentStats'
import { formatCount, formatDateTimeInZone, formatInZone, formatKey, relativeLabel, zoneLabel } from '../lib/schoolTime'
import { roomShort, subjectShort, subjectTone } from '../lib/subjects'
import { firstName } from '../lib/names'
import {
  Alert,
  Avatar,
  Button,
  Card,
  CardHead,
  Chip,
  EmptyState,
  KeyValue,
  Modal,
  PageHeader,
  SkeletonRows,
  Stat,
} from '../components/ui/primitives'
import { ProgressBar } from '../components/ui/charts'

const pl = (n) => (Number(n) === 1 ? '' : 's')

const StudentCtx = createContext(null)
export const useStudentData = () => useContext(StudentCtx)

export function StudentLayout() {
  const { profile, setProfile, now, todayKey, holidays } = useApp()
  const school = useSchool()
  const [gate, setGate] = useState(null)
  const needsCode = profile?.role === 'student' && !profile?.class_section
  const section = profile?.class_section || ''

  /* One clock, one board, one week — worked out here and shared by every student
     page, the way the teacher portal does it. Deriving them per screen is what
     let the hero, the four statistics and the board each hold a different idea
     of "now": the hero read four unrelated bell helpers, the statistics counted
     published rows with no day in mind, and the board read a weekday that had
     been clamped to Saturday on a Sunday. `plan.runs` is false on a weekly off,
     a holiday and an unpublished schedule alike, so a closed day names no live
     period and no period "up next" anywhere on the dashboard. */
  const rows = useMemo(() => rowsForSections(section ? [section] : []), [section])
  const plan = useMemo(
    () => dayPlan({ now, rows, holidays, todayKey, timezone: school.settings?.timezone }),
    [now, rows, holidays, todayKey, school.settings?.timezone],
  )
  const records = school.substitutions
  /* Read once, here, so the badge in the bar, the dashboard's notice line and the
     homework page's card count the same rows from the same read. `forMe` inside
     `listNotifications` scopes them to this student and this class. */
  const { items: notices } = useNotifications(needsCode ? null : 'student')
  const week = useMemo(
    () => studentWeek({ slots: school.slots, plan, holidays, records, notices, at: now }),
    [school.slots, plan, holidays, records, notices, now],
  )
  const next = useMemo(
    () => nextClassPeriod({ slots: school.slots, plan, holidays, records, at: now }),
    [school.slots, plan, holidays, records, now],
  )
  /* The dashboard preview and the homework page read this one list, so the two
     can never show a different set of notes. */
  const homework = useMemo(
    () => homeworkList({ slots: school.slots, plan, holidays, records, at: now }),
    [school.slots, plan, holidays, records, now],
  )
  const facts = useMemo(
    () => classFacts({ section, sections: school.sections, schedules: school.schedules, teachers: school.teachers, slots: school.slots }),
    [section, school.sections, school.schedules, school.teachers, school.slots],
  )
  const enrolment = useMemo(() => enrolmentFacts({ enrollments: school.enrollments, section }), [school.enrollments, section])

  const value = {
    ...school,
    classSlots: school.slots,
    loading: school.loading,
    reload: school.reload,
    section,
    rows,
    plan,
    week,
    day: week.today,
    next,
    homework,
    facts,
    enrolment,
    notices,
    onChangeClass: () => setGate({ mode: 'promote' }),
  }

  return (
    <StudentCtx.Provider value={value}>
      <AppShell
        role="student"
        actions={
          /* While the class gate is mandatory the sheet is already on screen, so a
             second button that only re-opens it would be a dead control. */
          needsCode ? null : (
            <Button
              size="sm"
              variant="quiet"
              tone="accent"
              icon={Unlock}
              onClick={() => setGate({ mode: 'promote' })}
              title="Enrolment changes need a class code issued by the school office. You cannot edit your class, section or academic record yourself."
            >
              Change class
            </Button>
          )
        }
      >
        <PageTransition>{needsCode ? <Unverified /> : <Outlet />}</PageTransition>
        <ClassCodeModal
          open={Boolean(gate) || needsCode}
          onClose={needsCode ? undefined : () => setGate(null)}
          mode={gate?.mode || 'verify'}
          onSuccess={({ class_section }) => {
            setProfile({ class_section })
            setGate(null)
          }}
        />
      </AppShell>
    </StudentCtx.Provider>
  )
}

function Unverified() {
  return (
    <Card className="p-8 max-w-[580px] mx-auto text-center">
      <span className="avatar avatar-lg mx-auto mb-4" data-tone="accent" aria-hidden>
        <Unlock size={22} />
      </span>
      <h2 className="display text-lg font-bold">Your class is not verified yet</h2>
      <p className="lede mt-2 mx-auto">
        The access code is on your class notice and in the letter the office sent home. It is checked against the school's own
        records — guessing only shows an error, and five wrong attempts lock the form for ten minutes.
      </p>
      <p className="meta mt-3">
        Nothing is published to you until the office's code verifies: no timetable, no homework and no class group.
      </p>
    </Card>
  )
}

/* ---------------------------------------------------------- live now hero -- */

/**
 * The one thing the header chip may say. Each state of the school day has exactly
 * one sentence, and a period is only named as running when it is one of *this
 * class's* board rows — a bell ringing for a period the office never published to
 * this class is a free period, not a lesson.
 */
function clockChip(plan, day, facts) {
  if (plan.state === DAY_STATE.HOLIDAY) return { tone: 'danger', icon: CalendarX2, text: `${plan.holiday?.title || 'School holiday'} · no periods` }
  if (plan.state === DAY_STATE.WEEKLY_OFF) return { tone: 'neutral', icon: Coffee, text: `${plan.dayName} · not a school day` }
  if (plan.state === DAY_STATE.NO_SCHEDULE) return { tone: 'neutral', icon: Clock4, text: 'No bell schedule' }
  if (day.cancelled.some((r) => plan.minutes >= r.startMinutes && plan.minutes < r.endMinutes))
    return { tone: 'warning', icon: CalendarX2, text: 'A period was cancelled' }
  if (day.live) return { tone: 'success', icon: Clock4, text: `${day.live.periodLabel} now · ${day.live.subject}` }
  if (plan.state === DAY_STATE.BEFORE_SCHOOL) return { tone: 'neutral', icon: Sunrise, text: `Before the first bell · ${plan.first?.start || '—'}` }
  if (plan.state === DAY_STATE.IN_PROGRESS)
    return { tone: 'neutral', icon: Coffee, text: `${periodName(plan.current)} is ringing · nothing published for ${facts.name || 'your class'}` }
  if (plan.state === DAY_STATE.BETWEEN_PERIODS) {
    const label = plan.interlude ? plan.interlude.label : 'Between periods'
    return day.next ? { tone: 'neutral', icon: Coffee, text: `${label} · next ${day.next.periodLabel} at ${day.next.start}` } : { tone: 'neutral', icon: Sunset, text: `${label} · nothing left today` }
  }
  return { tone: 'neutral', icon: Sunset, text: `Day finished · last bell ${plan.last?.end || '—'}` }
}

/**
 * The live card. Every time on it comes from one `dayPlan` and one `slotWindow`,
 * so the progress bar, the minutes printed beside it and the period named as "up
 * next" are the same arithmetic rather than three opinions. Exported so the
 * render harness can drive the closed-day and out-of-hours states from a forced
 * plan — the demo clock only ever plays a working day inside school hours.
 */
export function StudentHero({ plan, day, week, next, facts, clockLine, onOpenTimetable }) {
  const summary = planSummary(plan)
  const live = day.live
  const cancelledNow = day.cancelled.find((r) => plan.minutes >= (r.startMinutes ?? -1) && plan.minutes < (r.endMinutes ?? -1)) || null

  /* Elapsed and remaining both come from the live row's own window, so the
     percentage and the minutes cannot drift apart, and neither is floored at 1
     to hide a bar that has already reached 100%. */
  const duration = live?.durationMinutes ?? 0
  const elapsed = live ? Math.max(0, Math.min(plan.minutes - live.startMinutes, duration)) : 0
  const remaining = live ? Math.max(0, duration - elapsed) : 0
  const progressPct = live && duration ? Math.round((elapsed / duration) * 100) : 0

  const nextLine = next ? (
    <p className="text-sm t2">
      Next period for {facts.name || 'your class'}: <span className="font-bold t1">{next.label}</span>{' '}
      <span className="num text-2xs t3">{next.row.time}</span> · {next.today ? `starts in ${durationLabel(next.startsIn)}` : next.dateLabel}
    </p>
  ) : (
    <p className="text-sm t3">Nothing further is published for your class in the next fortnight.</p>
  )

  if (!week.board.length) {
    return (
      <Card>
        <EmptyState
          icon={CalendarX2}
          title="No periods published for your class"
          hint={`Your class is verified, but the office has not assigned any periods to ${facts.name || 'it'} yet. Nothing on this dashboard can be counted until it does.`}
          action={onOpenTimetable ? <Button variant="ghost" size="sm" icon={Table2} onClick={onOpenTimetable}>Open my timetable</Button> : null}
        />
      </Card>
    )
  }

  if (!plan.runs) {
    const holiday = plan.state === DAY_STATE.HOLIDAY
    return (
      <Card>
        <EmptyState
          icon={holiday ? CalendarX2 : Coffee}
          tone={holiday ? 'danger' : 'neutral'}
          title={holiday ? plan.holiday?.title || 'School holiday' : plan.state === DAY_STATE.NO_SCHEDULE ? 'No bell schedule for your class' : `${plan.dayName} is not a school day`}
          hint={`${plan.dayName} ${formatKey(plan.dateKey)} · ${holiday ? `The office published ${plan.holiday?.title || 'a holiday'} for this date, so the school is closed whatever the weekday says.` : plan.state === DAY_STATE.NO_SCHEDULE ? 'No bell schedule applies to your class, so no period can be timed.' : `${plan.dayName} is not one of the school's working days.`} ${day.boardRows ? `${facts.name || 'Your class'} has ${day.boardRows} period${pl(day.boardRows)} on the board for ${plan.dayName}; none of them are held.` : ''}`}
          action={<div className="flex flex-col items-center gap-2">{nextLine}</div>}
        />
        <p className="meta px-4 pb-4">{clockLine} · {summary.headline}</p>
      </Card>
    )
  }

  if (cancelledNow) {
    return (
      <div className="grid lg:grid-cols-[1.35fr_1fr] gap-3 items-start">
        <Card tone="warning" className="p-4 h-full">
          <div className="flex items-center gap-2.5 mb-3">
            <span className="dot" data-tone="warning" aria-hidden />
            <span className="eyebrow" style={{ color: 'var(--tone-ink)' }}>
              Cancelled · {cancelledNow.periodLabel} {cancelledNow.time}
            </span>
          </div>
          <h2 className="display text-xl sm:text-2xl font-extrabold leading-none">{cancelledNow.subject}</h2>
          <p className="lede mt-2.5">
            The office cancelled this period{cancelledNow.cancelReason ? `: ${cancelledNow.cancelReason}` : ''}. It is not being held, and it is not
            counted as one of today's periods.
          </p>
          <div className="mt-4">{nextLine}</div>
        </Card>
        <HeroNext plan={plan} day={day} next={next} facts={facts} clockLine={clockLine} onOpenTimetable={onOpenTimetable} />
      </div>
    )
  }

  if (!day.rows.length) {
    return (
      <Card>
        <EmptyState
          icon={CalendarX2}
          title={`No periods for your class on ${plan.dayName}`}
          hint={`The school is open on ${plan.dayName} ${formatKey(plan.dateKey)}, but the office published nothing to ${facts.name || 'your class'} for it. ${week.scheduled} period${pl(week.scheduled)} are published across the rest of the week.`}
          action={<div className="flex flex-col items-center gap-2">{nextLine}</div>}
        />
        <p className="meta px-4 pb-4">{clockLine}</p>
      </Card>
    )
  }

  return (
    <div className="grid lg:grid-cols-[1.35fr_1fr] gap-3 items-start">
      <Card tone={live ? subjectTone(live.subject) : 'neutral'} className="p-4 h-full">
        {live ? (
          <>
            <div className="flex items-center gap-2.5 mb-3">
              <span className="dot" data-tone="danger" aria-hidden />
              <span className="eyebrow" style={{ color: 'var(--tone-ink)' }}>
                Live now · {live.periodLabel} {live.time}
              </span>
            </div>
            <h2 className="display text-xl sm:text-2xl font-extrabold leading-none">{live.subject}</h2>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-2.5 text-sm t2">
              <span className="flex items-center gap-1.5 t1">
                <UserRound size={14} className="t3" aria-hidden />
                {live.covered ? (
                  <>
                    <span className="font-semibold" style={{ color: 'var(--color-accent-ink)' }}>{live.teacher}</span>
                    <span className="t3">covering for {live.boardTeacher || 'the class teacher'}</span>
                  </>
                ) : (
                  live.teacher
                )}
              </span>
              <span className="flex items-center gap-1.5">
                <MapPin size={14} className="t3" aria-hidden />
                <span className="num">{live.room || 'No room set'}</span>
              </span>
              {live.onSchedule ? null : (
                <Chip tone="warning" title="The office published this period at a number your class's bell schedule does not define, so it cannot be timed.">
                  untimed
                </Chip>
              )}
            </div>

            <div className="mt-4">
              <ProgressBar
                value={progressPct}
                tone={subjectTone(live.subject)}
                label="Period progress"
                sub={`${remaining} of ${duration} minute${pl(duration)} left`}
                title={`${live.periodLabel} runs ${live.time} — ${duration} minutes. ${elapsed} elapsed + ${remaining} left = ${duration}, and the bar shows ${progressPct}% of the same window.`}
              />
            </div>

            <div className="well px-4 py-3 mt-4 flex items-start gap-2.5">
              <BookOpenText size={15} className="t3 shrink-0 mt-0.5" aria-hidden />
              <p className="text-sm t1 leading-relaxed">
                {live.note || <span className="t3">No homework published for this period yet.</span>}
              </p>
            </div>
          </>
        ) : (
          <div className="flex items-start gap-4 h-full">
            <span className="avatar shrink-0" data-tone="accent" aria-hidden>
              {plan.state === DAY_STATE.BEFORE_SCHOOL ? <Sunrise size={20} /> : plan.state === DAY_STATE.AFTER_SCHOOL ? <Sunset size={20} /> : <Clock4 size={20} />}
            </span>
            <div className="min-w-0">
              <p className="eyebrow mb-1">
                {plan.state === DAY_STATE.BEFORE_SCHOOL
                  ? 'Before the first bell'
                  : plan.state === DAY_STATE.AFTER_SCHOOL
                    ? 'Day finished'
                    : plan.interlude
                      ? plan.interlude.label
                      : 'Between periods'}
              </p>
              <h2 className="display text-lg font-bold leading-tight">
                {next ? (next.today ? `${next.row.periodLabel} starts at ${next.row.start}` : next.label) : 'Board is clear'}
              </h2>
              <p className="lede mt-1.5">
                {plan.state === DAY_STATE.AFTER_SCHOOL
                  ? `${day.completed.length} of ${day.scheduled} period${pl(day.scheduled)} were held today; the last bell was ${plan.last?.end || '—'}.`
                  : plan.interlude
                    ? `A ${plan.interlude.minutes}-minute ${plan.interlude.label.toLowerCase()} — nothing is running for ${facts.name || 'your class'} right now.`
                    : plan.state === DAY_STATE.BEFORE_SCHOOL
                      ? `The first bell for ${facts.name || 'your class'} is ${plan.first?.start || '—'}; ${day.scheduled} period${pl(day.scheduled)} are published today.`
                      : `${day.completed.length} held so far today, ${day.upcoming.length} still to come.`}
              </p>
              <div className="mt-3">{nextLine}</div>
            </div>
          </div>
        )}
      </Card>

      <HeroNext plan={plan} day={day} next={next} facts={facts} clockLine={clockLine} onOpenTimetable={onOpenTimetable} />
    </div>
  )
}

/** Up next, and the rest of today — the two lists that used to overlap. */
function HeroNext({ plan, day, next, facts, clockLine, onOpenTimetable }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 mb-3">
        <ArrowRight size={15} className="text-[color:var(--color-brand-strong)]" aria-hidden />
        <span className="eyebrow">Up next</span>
      </div>
      {next ? (
        <div className="mb-4">
          <Chip tone={subjectTone(next.row.subject)} large title={next.row.subject}>
            {next.row.subject}
          </Chip>
          <p className="text-sm t1 mt-2">
            {next.row.teacher}
            {next.row.covered ? <span className="t3"> · covering for {next.row.boardTeacher || 'the class teacher'}</span> : null}
          </p>
          <div className="flex flex-wrap items-center gap-3 mt-1.5">
            <span className="flex items-center gap-1.5 meta">
              <DoorOpen size={13} aria-hidden /> {roomShort(next.row.room) || '—'}
            </span>
            <span className="num text-2xs t3">
              {next.row.periodLabel} · {next.row.time}
            </span>
          </div>
          <p className="meta mt-1.5" title={next.today ? `Today, ${plan.dayName} ${formatKey(plan.dateKey)}` : `${next.dayName} ${next.dateLabel}`}>
            {next.today ? `Today · starts in ${durationLabel(next.startsIn)}` : `${next.dayName} ${next.dateLabel} · ${next.row.time}`}
          </p>
          {next.row.hasHomework ? (
            <p className="text-2xs t3 mt-1.5 flex items-start gap-1.5">
              <BookOpenText size={12} className="shrink-0 mt-0.5" aria-hidden /> Homework is published for this period.
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-sm t3 mb-4">Nothing left on your board this week.</p>
      )}

      <hr className="divider my-3" />
      <div className="flex items-baseline justify-between gap-2 mb-2">
        <p className="field-label mb-0">Rest of {plan.dayName}</p>
        <span className="num text-2xs t3">{day.upcoming.length} to come</span>
      </div>
      <ul className="list-none m-0 p-0 space-y-1.5 max-h-[190px] overflow-y-auto scroll pr-1">
        {day.upcoming.map((r) => (
          <li key={r.id} className="flex items-center gap-2 min-w-0">
            <span className="num text-2xs t3 w-[42px] shrink-0" title={r.periodLabel}>{r.start || '—'}</span>
            <Chip tone={subjectTone(r.subject)} title={`${r.subject} · ${r.periodLabel} ${r.time}`}>
              {subjectShort(r.subject)}
            </Chip>
            <span className="text-xs t3 truncate" title={r.covered ? `${r.teacher}, covering for ${r.boardTeacher}` : r.teacher}>
              {r.teacher}
            </span>
            {r.covered ? (
              <Chip tone="accent" className="ml-auto shrink-0" title={`${r.boardTeacher || 'The class teacher'} is out; ${r.teacher} is covering${r.coverReason ? ` — ${r.coverReason}` : ''}`}>
                sub
              </Chip>
            ) : r.hasHomework ? (
              <BookOpenText size={13} className="t3 ml-auto shrink-0" aria-label="Homework published" />
            ) : null}
          </li>
        ))}
        {!day.upcoming.length ? (
          <li className="text-sm t3">
            {day.liveCount
              ? `${day.live.periodLabel} is running now${day.live.hasHomework ? ', with homework published against it' : ''}, and nothing follows it today.`
              : day.scheduled
                ? `Every period published for ${plan.dayName} has been held.`
                : `No periods are published for ${facts.name || 'your class'} today.`}
          </li>
        ) : null}
      </ul>

      <p className="meta mt-3" title="Completed + running + still to come = the periods the office published for today, minus any it cancelled.">
        {day.completed.length} held · {day.liveCount} running · {day.upcoming.length} to come = {day.scheduled} today
        {day.cancelled.length ? ` · ${day.cancelled.length} cancelled` : ''}
      </p>
      <p className="meta mt-1">{clockLine}</p>
      {onOpenTimetable ? (
        <Button variant="ghost" size="sm" icon={Table2} className="mt-3" onClick={onOpenTimetable}>
          Open my full timetable
        </Button>
      ) : null}
    </Card>
  )
}

/* --------------------------------------------------------------- overview -- */

export function StudentOverview() {
  const { profile, simulating, settings } = useApp()
  const { loading, plan, week, day, next, facts, homework, notices } = useStudentData()
  const navigate = useNavigate()
  const tz = settings?.timezone || 'Asia/Kolkata'
  const summary = planSummary(plan)
  const chip = clockChip(plan, day, facts)
  const clockLine = `${plan.dayName} ${formatKey(plan.dateKey)} · ${plan.clock} ${zoneLabel(tz)}${simulating ? ' · simulated demo clock' : ''}`
  const openTimetable = () => navigate('/student/timetable')
  const coveredToday = day.held.filter((r) => r.covered)

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        eyebrow={`${facts.name || 'Class not verified'} · read only`}
        title={`Welcome back, ${firstName(profile?.full_name) || 'there'}`}
        sub={`${plan.dayName} ${formatKey(plan.dateKey)} · ${
          next?.start ? `Next up: ${next.label || next.row?.subject || 'class'} in ${next.room || next.row?.room || 'room'} at ${next.start}` : summary.headline
        }`}
        actions={
          <>
            <HeaderSearch hint="Search classes, periods, notes" className="hidden sm:inline-flex" />
            <Chip tone={chip.tone} icon={chip.icon} dot title={`${clockLine}. ${summary.detail}`}>
              {chip.text}
              {simulating ? ' · simulated' : ''}
            </Chip>
          </>
        }
      />
      {loading ? (
        <SkeletonRows rows={5} />
      ) : (
        <>
          {coveredToday.length ? (
            <Alert
              tone="accent"
              icon={ArrowRightLeft}
              title={`A substitute is holding ${coveredToday.length} period${pl(coveredToday.length)} today`}
              action={
                <Button variant="ghost" size="sm" onClick={openTimetable}>
                  My timetable
                </Button>
              }
            >
              <ul className="list-none m-0 p-0 mt-2 space-y-1.5">
                {coveredToday.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm min-w-0">
                    <span className="num t2 shrink-0" title={`${r.periodLabel} · ${r.time}`}>{r.time}</span>
                    <Chip tone={subjectTone(r.subject)}>{subjectShort(r.subject)}</Chip>
                    <span className="font-bold t1">{r.teacher}</span>
                    <span className="t2 min-w-0 truncate">covering for {r.boardTeacher || 'the class teacher'}</span>
                    {r.coverReason ? <span className="meta min-w-0 truncate">· {r.coverReason}</span> : null}
                    <span className="meta ml-auto shrink-0">{roomShort(r.room) || 'no room'}</span>
                  </li>
                ))}
              </ul>
            </Alert>
          ) : null}

          {day.cancelled.length ? (
            <Alert tone="warning" icon={CalendarX2} title={`The office cancelled ${day.cancelled.length} period${pl(day.cancelled.length)} today`}>
              <ul className="list-none m-0 p-0 mt-2 space-y-1">
                {day.cancelled.map((r) => (
                  <li key={r.id} className="text-sm t2">
                    <span className="num t3">{r.time}</span> {r.subject} · {r.periodLabel}
                    {r.cancelReason ? ` — ${r.cancelReason}` : ''}
                  </li>
                ))}
              </ul>
              <p className="meta mt-2">Cancelled periods are not counted in today's totals and are not shown as still to come.</p>
            </Alert>
          ) : null}

          <StudentHero plan={plan} day={day} week={week} next={next} facts={facts} clockLine={clockLine} onOpenTimetable={openTimetable} />

          <StaggerGrid className="grid grid-cols-2 xl:grid-cols-4 gap-3">
            <Stat
              label="Periods this week"
              value={formatCount(week.scheduled)}
              to="/student/timetable"
              sub={`${week.schoolDays} school days · ${facts.periodsPerDay} a day`}
              hint={week.lostToHoliday ? `${week.expected} after ${week.lostToHoliday} holiday period${pl(week.lostToHoliday)}` : `${week.teachingDays} day${pl(week.teachingDays)} on your board`}
              title={`${week.notes.scheduled} ${week.notes.expected} ${week.notes.offBoard}`}
              icon={CalendarClock}
              tone="brand"
            />
            <Stat
              label={`Today · ${plan.dayName.slice(0, 3)}`}
              value={formatCount(day.scheduled)}
              to="/student/timetable"
              sub={
                !plan.runs
                  ? plan.holiday
                    ? 'School holiday'
                    : plan.state === DAY_STATE.NO_SCHEDULE
                      ? 'No bell schedule'
                      : 'Not a school day'
                  : day.live
                    ? `${day.live.periodLabel} now · ${day.upcoming.length} to come`
                    : day.next
                      ? `next ${day.next.periodLabel} at ${day.next.start}`
                      : day.scheduled
                        ? 'nothing left today'
                        : 'no periods published'
              }
              hint={
                plan.runs
                  ? `${day.completed.length} held · ${durationLabel(day.minutesSoFar)} of class so far${day.minutesLeft ? ` · ${durationLabel(day.minutesLeft)} left` : ''}`
                  : summary.headline
              }
              title={`${day.notes.scheduled} ${day.completed.length} held + ${day.liveCount} running + ${day.upcoming.length} to come = ${day.scheduled}${day.cancelled.length ? `, and ${day.cancelled.length} cancelled by the office` : ''}. ${durationLabel(day.minutesSoFar)} has gone: ${durationLabel(day.minutesCompleted)} in the ${day.completed.length} finished period${pl(day.completed.length)}${day.minutesElapsed ? ` plus ${durationLabel(day.minutesElapsed)} of the running one` : ''}; ${durationLabel(day.minutesLeft)} is still ahead on the board.`}
              icon={Clock4}
              tone="accent"
            />
            <Stat
              label="With homework set"
              value={formatCount(week.withHomework)}
              to="/student/homework"
              sub={week.homeworkPct === null ? 'no periods published' : `${week.homeworkPct}% of ${week.scheduled} period${pl(week.scheduled)}`}
              hint={
                homework.running
                  ? `${homework.held} held · ${homework.running} running now · ${homework.laterToday + homework.laterThisWeek} still to come`
                  : `${homework.held} held · ${homework.laterToday + homework.laterThisWeek} still to come`
              }
              title={week.notes.homework}
              icon={BookOpenText}
              tone="success"
            />
            <Stat
              label="Covered by a substitute"
              value={formatCount(week.covered)}
              to="/student/timetable"
              sub={week.covered ? `${week.substituteTeachers.length} teacher${pl(week.substituteTeachers.length)} covering` : 'no cover recorded'}
              hint={day.covered ? `${day.covered} today` : week.cancelledThisWeek ? `${week.cancelledThisWeek} cancelled this week` : 'none today'}
              title={`${week.notes.covered} ${week.notes.cancelled}`}
              icon={ArrowRightLeft}
              tone="warning"
            />
          </StaggerGrid>

          {/* Today, period by period: the same rows the office published, with
              the clock's verdict on each one. Read-only, like everything else a
              student sees of the board. */}
          {day.rows.length ? (
            <DayRows
              rows={day.rows}
              plan={plan}
              title={`Today's timetable · ${plan.dayName} ${formatKey(plan.dateKey)}`}
              sub={`${day.scheduled} period${pl(day.scheduled)} published for ${facts.name || 'your class'} · ${
                day.completed.length
              } completed · ${day.liveCount} running · ${day.upcoming.length} to come${
                day.cancelled.length ? ` · ${day.cancelled.length} cancelled by the office` : ''
              }`}
              right={
                <Chip tone={chip.tone} icon={chip.icon} title={`${clockLine}. ${summary.detail}`}>
                  {chip.text}
                </Chip>
              }
              action="Open timetable"
              actionTo="/student/timetable"
            />
          ) : null}

          <div className="grid lg:grid-cols-[1.15fr_1fr] gap-4 items-start">
            <Card>
              <CardHead
                title="Your week, day by day"
                sub={`${week.weekLabel || 'this week'} · the standing board the office published for ${facts.name || 'your class'}`}
                icon={CalendarClock}
                right={
                  <Button variant="ghost" size="sm" icon={Table2} onClick={openTimetable}>
                    Full timetable
                  </Button>
                }
              />
              <ul className="list-none m-0 p-0 px-4 pb-4 space-y-1.5">
                {week.byDay.map((d) => (
                  <li
                    key={d.day}
                    className="card-flat px-3.5 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0"
                    title={`${d.day}${d.dateKey ? ` ${formatKey(d.dateKey)}` : ''}: ${d.total} period${pl(d.total)} published${d.cancelled ? `, ${d.cancelled} cancelled` : ''}${d.covered ? `, ${d.covered} covered` : ''}${d.withHomework ? `, ${d.withHomework} with homework` : ''}${d.holiday ? ` · closed — ${d.holiday.title}` : ''}`}
                  >
                    <span className="text-sm font-bold t1 w-[86px] shrink-0">{d.day.slice(0, 3)}</span>
                    <span className="num text-2xs t3 w-[62px] shrink-0">{d.dateKey ? formatKey(d.dateKey) : '—'}</span>
                    <span className="num text-sm t2 shrink-0">{d.total} pds</span>
                    {d.withHomework ? (
                      <Chip tone="success" title={`${d.withHomework} of these periods carry a published note`}>
                        <BookOpenText size={12} aria-hidden /> {d.withHomework}
                      </Chip>
                    ) : null}
                    {d.covered ? (
                      <Chip tone="accent" title={`${d.covered} period${pl(d.covered)} have a cover record from the office`}>
                        sub {d.covered}
                      </Chip>
                    ) : null}
                    {d.holiday ? (
                      <Chip tone="danger" className="ml-auto" title={d.holiday.title}>
                        {d.holiday.title}
                      </Chip>
                    ) : d.total === 0 ? (
                      <span className="text-2xs t3 ml-auto">no periods</span>
                    ) : d.day === plan.dayName ? (
                      <Chip tone="brand" className="ml-auto" dot>
                        today
                      </Chip>
                    ) : null}
                  </li>
                ))}
              </ul>
              <div className="px-4 pb-4">
                <KeyValue
                  rows={[
                    ['Published this week', `${week.scheduled} period${pl(week.scheduled)} on ${week.schoolDays} school day${pl(week.schoolDays)}`],
                    ['Lost to a holiday', week.lostToHoliday ? `${week.lostToHoliday} period${pl(week.lostToHoliday)} · ${week.holidayDates.map((h) => `${h.dayName} ${formatKey(h.dateKey)}`).join(', ')}` : 'none'],
                    ['Expected to be held', `${week.expected} = ${week.scheduled} published − ${week.lostToHoliday} on a holiday`],
                    ['Cancelled by the office', week.cancelledThisWeek ? `${week.cancelledThisWeek} period${pl(week.cancelledThisWeek)}` : 'none'],
                    ['Rows that cannot run', week.offBoard.length ? `${week.offBoard.length} published on a day the school does not run` : 'none'],
                    ['Class time on the board', `${durationLabel(week.minutesOnBoard)} across ${week.teachingDays} teaching day${pl(week.teachingDays)}`],
                  ]}
                />
                <p className="meta mt-3" title={week.notes.scheduled}>
                  {week.reconciles.week && week.reconciles.board ? 'Both counts reconcile: published = held + holiday losses, and published = scheduled + cancelled ✓' : 'These counts do not reconcile — the board and the calendar disagree.'}
                </p>
              </div>
            </Card>

            <Card>
              <CardHead
                title="Homework published this week"
                sub={`${homework.total} of your ${week.scheduled} period${pl(week.scheduled)} carry a note from a teacher`}
                icon={BookOpenText}
                right={
                  <NavLink to="/student/homework" className="btn-ghost btn-sm">
                    Open homework
                  </NavLink>
                }
              />
              <div className="px-4 pb-4">
                {homework.total ? (
                  <>
                    <ul className="list-none m-0 p-0 space-y-1.5">
                      {homework.items.slice(0, 6).map((h) => (
                        <li key={h.id} className="flex items-start gap-2.5 min-w-0">
                          <span className="dot shrink-0 mt-1.5" data-tone={subjectTone(h.subject)} aria-hidden />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs t3">
                              <span className="num">{h.day.slice(0, 3)} {h.dateLabel}</span> · {h.periodLabel} {h.time} · {h.subject}
                            </p>
                            <p className="text-sm t1 truncate" title={h.note}>{h.note}</p>
                          </div>
                          <Chip
                            tone={h.tone}
                            className="shrink-0"
                            title={h.held ? 'This period has already been held this week' : h.when === 'Period running' ? 'This period is running now' : 'This period is still to come this week'}
                          >
                            {h.when}
                          </Chip>
                        </li>
                      ))}
                    </ul>
                    {homework.total > 6 ? <p className="meta mt-2">+ {homework.total - 6} more on the homework page.</p> : null}
                  </>
                ) : (
                  <p className="text-sm t3">No teacher has published a note against your periods this week.</p>
                )}
                <p className="meta mt-3" title={week.notes.homework}>
                  {homework.held} of these periods have already been held, {homework.laterToday + homework.laterThisWeek} are still to come. This school
                  records no due date, no submission and no completion, so nothing here is overdue or done.
                </p>
                <p className="meta mt-2 flex flex-wrap items-center gap-x-1.5" title={week.notes.notices}>
                  <Bell size={12} aria-hidden />
                  {week.notices.unread
                    ? `${week.notices.unread} unread notice${pl(week.notices.unread)} for you`
                    : week.notices.total
                      ? `${week.notices.total} notice${pl(week.notices.total)} addressed to you, all read`
                      : 'No notice has been sent to you yet'}
                  {notices[0] ? (
                    <span className="truncate" title={`${notices[0].title} · ${formatDateTimeInZone(notices[0].at, tz)}`}>
                      {' '}
                      · newest {relativeLabel(notices[0].at)}: {notices[0].title}
                    </span>
                  ) : null}
                  <NavLink to="/student/homework" className="font-bold shrink-0">
                    Open homework
                  </NavLink>
                </p>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}

/* -------------------------------------------------------------- timetable -- */

export function StudentTimetable() {
  const { settings } = useApp()
  const { classSlots, loading, plan, week, day, facts, section } = useStudentData()
  const [peek, setPeek] = useState(null)
  const periods = periodsFor(section)
  const tz = settings?.timezone || 'Asia/Kolkata'
  /* The decorated row carries the same window the hero and the statistics use, so
     the drawer cannot name a different time for the same period. */
  const peekRow = peek ? week.board.find((r) => r.id === peek.id) || null : null

  const legend = useMemo(() => week.subjects.slice(0, 10), [week.subjects])

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        eyebrow="My studies"
        title="My timetable"
        sub={`${facts.name || 'Your verified class'} only, for the active session. This is the same board the dashboard counts.`}
        breadcrumbs={[{ label: 'Student', to: '/student' }, { label: 'My Timetable' }]}
        actions={
          <Chip tone="brand" dot title={`${week.notes.scheduled} ${week.notes.expected}`}>
            {week.scheduled} periods · {week.weekLabel || 'this week'} · {zoneLabel(tz)}
          </Chip>
        }
      />
      {loading ? (
        <SkeletonRows rows={8} />
      ) : (
        <>
          {!plan.runs ? (
            <Alert tone={plan.holiday ? 'danger' : 'info'} icon={plan.holiday ? CalendarX2 : Coffee} title={plan.holiday ? `${plan.holiday.title} · the school is closed` : `${plan.dayName} is not a school day`}>
              {plan.dayName} {formatKey(plan.dateKey)} · nothing is held today. The board below is the standing week the office published; the highlighted
              day is only marked when the school is actually open.
            </Alert>
          ) : null}

          <TimetableBoard
            slots={classSlots}
            mode="class"
            periods={periods}
            liveDay={plan.runs ? plan.dayName : undefined}
            livePeriod={day.live ? day.live.period : -1}
            onCellClick={({ slot }) => slot && setPeek(slot)}
            emptyTitle="No periods on your board yet"
            emptyHint="The office has verified your class but has not published periods to it."
          />

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {week.byDay.map((d) => (
              <div key={d.day} className="card-flat px-3.5 py-3 min-w-0" title={`${d.day}${d.dateKey ? ` ${formatKey(d.dateKey)}` : ''}: ${d.total} published, ${d.cancelled} cancelled, ${d.covered} covered, ${d.withHomework} with homework${d.holiday ? ` · closed for ${d.holiday.title}` : ''}`}>
                <p className="field-label mb-1">{d.day}</p>
                <p className="num text-lg font-extrabold t1 leading-none">{d.total}</p>
                <p className="text-2xs t3 mt-1">
                  {d.dateKey ? formatKey(d.dateKey) : '—'}
                  {d.holiday ? ` · ${d.holiday.title}` : d.withHomework ? ` · ${d.withHomework} with homework` : ''}
                </p>
              </div>
            ))}
          </div>

          {legend.length ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="field-label mb-0 mr-1">Subjects on your board</span>
              {legend.map((s) => (
                <Chip key={s} tone={subjectTone(s)} title={`${week.bySubject.find((x) => x.subject === s)?.total || 0} period${pl(week.bySubject.find((x) => x.subject === s)?.total || 0)} a week`}>
                  {subjectShort(s)}
                </Chip>
              ))}
            </div>
          ) : null}

          <p className="meta" title={`${week.notes.scheduled} ${week.notes.offBoard}`}>
            {week.scheduled} period{pl(week.scheduled)} published across {week.schoolDays} school day{pl(week.schoolDays)}
            {week.lostToHoliday ? ` · ${week.lostToHoliday} fall on a holiday this week` : ''}
            {week.covered ? ` · ${week.covered} covered by a substitute` : ''}
            {week.offBoard.length ? ` · ${week.offBoard.length} published on a day the school does not run and excluded from every total` : ''}.
          </p>
        </>
      )}

      <Modal
        open={Boolean(peek)}
        onClose={() => setPeek(null)}
        title={peekRow ? `${peekRow.subject} · ${peekRow.periodLabel}` : ''}
        sub={peekRow ? `${peekRow.day}${peekRow.dateKey ? ` ${formatKey(peekRow.dateKey)}` : ''} · ${peekRow.time}` : ''}
        width="max-w-md"
      >
        {peekRow ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Chip tone={subjectTone(peekRow.subject)} large>
                {peekRow.subject}
              </Chip>
              {peekRow.room ? (
                <Chip tone="info" icon={MapPin}>
                  {peekRow.room}
                </Chip>
              ) : null}
              {peekRow.covered ? (
                <Chip tone="accent" icon={ArrowRightLeft}>
                  Substituted
                </Chip>
              ) : null}
              {peekRow.cancelled ? (
                <Chip tone="danger" icon={CalendarX2}>
                  Cancelled
                </Chip>
              ) : null}
              {peekRow.onSchedule ? null : (
                <Chip tone="warning" title="This period number is not on your class's bell schedule, so the office has not given it a time.">
                  Untimed
                </Chip>
              )}
            </div>

            {peekRow.covered ? (
              <Alert tone="accent" icon={ArrowRightLeft} title="A substitute is holding this period">
                {peekRow.boardTeacher || 'The class teacher'} is out{peekRow.coverReason ? `: ${peekRow.coverReason}` : '. The office will confirm the reason.'}
              </Alert>
            ) : null}
            {peekRow.cancelled ? (
              <Alert tone="warning" icon={CalendarX2} title="This period was cancelled">
                {peekRow.cancelReason || 'The office cancelled the cover for this period, so it is not held and is not counted in your week.'}
              </Alert>
            ) : null}

            <KeyValue
              rows={[
                ['Teacher', peekRow.teacher || '—'],
                ['Class', peekRow.classSection],
                ['Room', peekRow.room || 'Not assigned'],
                ['Period', `${peekRow.periodLabel} · ${peekRow.time}${peekRow.durationMinutes === null ? '' : ` (${durationLabel(peekRow.durationMinutes)})`}`],
                ['Date this week', peekRow.dateKey ? `${peekRow.day} ${formatKey(peekRow.dateKey)}` : peekRow.day],
              ]}
            />

            <div className="well px-4 py-3">
              <p className="field-label mb-1.5 flex items-center gap-1.5">
                <BookOpenText size={13} aria-hidden /> Homework & topic
              </p>
              <p className="text-sm t1 leading-relaxed">
                {peekRow.note || <span className="t3">Nothing published for this period yet.</span>}
              </p>
              <p className="meta mt-2">
                A note is the whole homework record: this school stores no due date, no submission and no completion against it.
              </p>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}

/* ---------------------------------------------------------------- homework -- */

export function StudentHomework() {
  const { settings } = useApp()
  const { loading, homework, week, plan, facts, notices } = useStudentData()
  const tz = settings?.timezone || 'Asia/Kolkata'
  const published = notices.filter((n) => String(n.kind || '').toLowerCase() === 'homework')

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        eyebrow="My studies"
        title="Homework"
        sub="Every note your teachers have published against this week's periods, grouped by subject."
        breadcrumbs={[{ label: 'Student', to: '/student' }, { label: 'Homework' }]}
        actions={
          <Chip tone={homework.total ? 'success' : 'neutral'} dot title={homework.notes.total}>
            {homework.total} published · {homework.subjects} subject{pl(homework.subjects)}
          </Chip>
        }
      />

      <Alert tone="info" icon={BookOpenText} title="What this list can and cannot tell you">
        <p className="text-sm t2">
          A teacher publishes one note against one period of your standing weekly board, and that note is the whole record. The school
          stores no due date, no submission and no completion for homework, so nothing here can be overdue, submitted or marked done —
          the only status shown is whether that period has been held yet this week.
        </p>
        <p className="meta mt-2">
          {homework.held} period{pl(homework.held)} already held · {homework.laterToday} later today · {homework.running} running now ·{' '}
          {homework.laterThisWeek} later this week
          {homework.onClosedDays ? ` · ${homework.onClosedDays} on a day the school is closed` : ''}. The dashboard's "With homework set"
          counts the same {week.withHomework} period{pl(week.withHomework)} of {week.scheduled}.
        </p>
      </Alert>

      {loading ? (
        <SkeletonRows rows={6} />
      ) : homework.total === 0 ? (
        <Card>
          <EmptyState
            icon={BookOpenText}
            title="No homework set yet"
            hint={`No teacher has published a note against any of the ${week.scheduled} period${pl(week.scheduled)} on ${facts.name || 'your class'} board this week. Notes appear here as soon as one does.`}
          />
        </Card>
      ) : (
        <div className="grid lg:grid-cols-2 gap-3">
          {homework.bySubject.map(({ subject, items }) => (
            <Card key={subject}>
              <CardHead
                title={subject}
                sub={`${items.length} note${pl(items.length)} this week · ${items.filter((i) => i.held).length} held, ${items.filter((i) => !i.held).length} to come`}
                right={<Chip tone={subjectTone(subject)}>{subjectShort(subject)}</Chip>}
              />
              <ul className="px-4 pb-4 m-0 list-none space-y-2">
                {items.map((h) => (
                  <li key={h.id} className="well px-3.5 py-3">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="num text-2xs t3 shrink-0" title={`${h.day} ${h.dateLabel} · ${h.periodLabel} runs ${h.time}`}>
                        {h.day.slice(0, 3)} {h.dateLabel} · {h.periodLabel} {h.time}
                      </span>
                      <span className="text-xs t3 truncate">· {h.teacher}</span>
                      <Chip tone={h.tone} className="ml-auto shrink-0" title={h.holiday ? `${h.holiday.title} — the school is closed on ${h.dateLabel}` : h.held ? 'This period has already been held this week' : h.when === 'Period running' ? 'This period is running now' : 'This period is still to come this week'}>
                        {h.when}
                      </Chip>
                      {h.covered ? (
                        <Chip tone="accent" className="shrink-0" title={`${h.boardTeacher || 'The class teacher'} is out; ${h.teacher} is covering`}>
                          sub
                        </Chip>
                      ) : null}
                    </div>
                    <p className="text-sm t1 mt-1.5 leading-relaxed">{h.note}</p>
                    {h.room ? <p className="meta mt-1">{roomShort(h.room)}</p> : null}
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHead
          title="Published by your teachers"
          sub="The notices the office and your teachers sent to your class, newest first"
          icon={Users}
          right={<Chip tone={published.length ? 'brand' : 'neutral'} dot>{published.length} about homework</Chip>}
        />
        <div className="px-4 pb-4">
          {published.length ? (
            <ul className="list-none m-0 p-0 space-y-2">
              {published.slice(0, 8).map((n) => (
                <li key={n.id} className="card-flat px-3.5 py-3 min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <p className="text-sm font-bold t1 truncate">{n.title}</p>
                    <span className="meta ml-auto shrink-0" title={formatDateTimeInZone(n.at, tz)}>
                      {relativeLabel(n.at)}
                    </span>
                  </div>
                  {n.body ? <p className="text-sm t2 mt-1">{n.body}</p> : null}
                  <p className="meta mt-1">
                    {n.class_section ? `Addressed to ${n.class_section}` : 'Addressed to every student'} · {plan.dayName} {formatKey(plan.dateKey)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm t3">No homework notice has been sent to your class yet.</p>
          )}
          <p className="meta mt-3">
            Notices are the announcement that a note was published; the note itself is on the card above, against the period it belongs to.
          </p>
        </div>
      </Card>
    </div>
  )
}

/* ------------------------------------------------------- academic history -- */

export function StudentAcademic() {
  const { profile, settings } = useApp()
  const { enrollments = [], week, facts, enrolment, onChangeClass } = useStudentData()
  const tz = settings?.timezone || 'Asia/Kolkata'
  const enrolledIn = (row) => (row?.enrolled_at ? formatInZone(new Date(row.enrolled_at), tz, { month: 'short', year: 'numeric' }) : '—')

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        eyebrow="My studies"
        title="Academic information"
        sub="Your enrolment history, exactly as the office filed it. Moving up never erases the year you came from."
        breadcrumbs={[{ label: 'Student', to: '/student' }, { label: 'Academic Record' }]}
        actions={
          <Chip tone="neutral" icon={Lock} title="Every field on this page is written by the school office. A student cannot edit any of it.">
            Read only
          </Chip>
        }
      />

      <Alert
        tone="info"
        icon={ShieldCheck}
        title="How your class and section can change"
        action={
          <Button variant="ghost" size="sm" icon={Unlock} onClick={onChangeClass}>
            Change class with a code
          </Button>
        }
      >
        <p className="text-sm t2">
          Your class, section, admission number and enrolment history are the school's records, not yours to edit: nothing on this page can
          be changed from a student account. An enrolment changes only when the office authorises it — it issues a class code for the new
          section, and entering that code is what records the move.
        </p>
        <ul className="list-none m-0 p-0 mt-2 space-y-1 text-sm t2">
          <li>· The code is checked against the school's own records; five wrong attempts lock the form for ten minutes.</li>
          <li>· Verifying it writes a new enrolment for you, marks the previous one superseded, and keeps it on this page.</li>
          <li>· The office's audit log records who moved you, from which class, and when.</li>
          <li>· Your class group membership follows the enrolment; the old group is revoked.</li>
        </ul>
      </Alert>

      <div className="grid lg:grid-cols-[1fr_360px] gap-4 items-start">
        <Card>
          <CardHead
            title="Enrolment history"
            sub={`${enrolment.total} record${pl(enrolment.total)} on file${enrolment.changes ? ` · ${enrolment.changes} change${pl(enrolment.changes)} of class` : ''}`}
            icon={GraduationCap}
          />
          <div className="px-4 pb-4">
            {enrollments.length ? (
              <ol className="list-none m-0 p-0 space-y-2">
                {enrolment.rows.map((e) => (
                  <li key={e.id} className="card-flat px-3.5 py-3 flex items-center gap-3">
                    <span className="dot shrink-0" data-tone={e.enrollment_status === 'active' ? 'success' : 'neutral'} aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold t1 truncate">{e.class_section}</p>
                      <p className="meta mt-0.5" title={e.enrolled_at ? formatDateTimeInZone(e.enrolled_at, tz) : undefined}>
                        {e.session_name || 'Session not recorded'} · enrolled {enrolledIn(e)}
                        {e.promoted_from_enrollment_id ? ' · moved up from a previous class' : ''}
                      </p>
                    </div>
                    <Chip tone={e.enrollment_status === 'active' ? 'success' : 'neutral'} title={e.enrollment_status === 'active' ? 'This is the enrolment your timetable, homework and class group are read from' : `Kept on file as ${e.enrollment_status}`}>
                      {e.enrollment_status}
                    </Chip>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm t3">No enrolment records yet.</p>
            )}
            {enrolment.active && !enrolment.matchesProfile ? (
              <p className="meta mt-3">
                The office's active enrolment says {enrolment.active.class_section}; your session says {profile?.class_section}. Sign out and back in to
                pick up the change.
              </p>
            ) : null}
          </div>
        </Card>

        <Card className="p-4">
          <h3 className="display text-md font-bold mb-3">Current standing</h3>
          <KeyValue
            rows={[
              ['Student', profile?.full_name],
              ['Admission no.', profile?.admission_number],
              ['Email', profile?.email],
              ['Class', facts.name || profile?.class_section],
              ['Grade & stream', facts.grade ? `${facts.grade}${facts.stream ? ` · ${facts.stream}` : ''}` : '—'],
              ['Home room', facts.room || '—'],
              ['Class teacher', facts.classTeacher || '—'],
              ['Bell schedule', facts.bellName ? `${facts.bellName} · ${facts.periods} periods, ${facts.firstBell}–${facts.lastBell}` : '—'],
              ['Session', enrolment.active?.session_name || '—'],
              ['Enrolled', enrolledIn(enrolment.active)],
              ['Periods / week', `${week.scheduled} on ${week.schoolDays} school day${pl(week.schoolDays)}`],
            ]}
          />
          <hr className="divider my-4" />
          <p className="field-label mb-2">Sessions on your record</p>
          <div className="flex flex-wrap gap-1.5">
            {enrolment.sessionNames.map((name) => (
              <Chip key={name} tone={name === enrolment.active?.session_name ? 'success' : 'neutral'} dot>
                {name}
              </Chip>
            ))}
            {!enrolment.sessionNames.length ? <span className="text-sm t3">No session is named on your enrolment records.</span> : null}
          </div>
          <p className="meta mt-3" title={week.notes.scheduled}>
            {week.notes.scheduled}
          </p>
        </Card>
      </div>
    </div>
  )
}

/* ----------------------------------------------------------------- profile -- */

export function StudentProfile() {
  const { profile, settings } = useApp()
  const { week, facts, enrolment, onChangeClass } = useStudentData()
  const tz = settings?.timezone || 'Asia/Kolkata'

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        eyebrow="Account"
        title="Profile"
        sub="Verified against the school's student directory. Admission numbers and class records are maintained by the office."
        breadcrumbs={[{ label: 'Student', to: '/student' }, { label: 'Profile' }]}
      />
      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2 p-4">
          <div className="flex items-center gap-4 mb-4">
            <Avatar name={profile?.full_name || ''} size="lg" tone="sage" />
            <div className="min-w-0">
              <h2 className="display text-lg font-bold truncate">{profile?.full_name}</h2>
              <p className="lede truncate">
                {facts.name || 'Class not verified'}
                {facts.grade ? ` · Grade ${facts.grade}${facts.stream ? ` ${facts.stream}` : ''}` : ''} · {week.scheduled} periods a week
              </p>
            </div>
          </div>
          <KeyValue
            cols={2}
            rows={[
              ['Name', profile?.full_name],
              ['School email', profile?.email],
              ['Admission number', profile?.admission_number],
              ['Class', facts.name || profile?.class_section],
              ['Home room', facts.room || '—'],
              ['Class teacher', facts.classTeacher || '—'],
              ['Session', enrolment.active?.session_name || '—'],
              ['Enrolled', enrolment.active?.enrolled_at ? formatInZone(new Date(enrolment.active.enrolled_at), tz, { day: '2-digit', month: 'short', year: 'numeric' }) : '—'],
              ['Role', 'Student'],
              ['School', settings?.school_name],
            ]}
          />
          <Alert
            tone="info"
            icon={ShieldCheck}
            className="mt-4"
            action={
              <Button variant="ghost" size="sm" icon={Unlock} onClick={onChangeClass}>
                Change class with a code
              </Button>
            }
          >
            Something wrong here? Only an administrator can change a directory record — ask the office. Your class and section change only
            when the school authorises it with a class code; a student account cannot edit any of these fields, including its own.
          </Alert>
        </Card>

        <Card className="p-4">
          <h3 className="display text-md font-bold mb-1">Your week</h3>
          <p className="meta mb-3" title={week.notes.scheduled}>
            {week.scheduled} period{pl(week.scheduled)} across {week.teachingDays} teaching day{pl(week.teachingDays)} · {week.weekLabel}
          </p>
          <ul className="list-none m-0 p-0 space-y-2.5">
            {week.bySubject.map((s) => (
              <li key={s.subject} className="flex items-center gap-2.5 min-w-0" title={`${s.total} period${pl(s.total)} a week${s.withHomework ? ` · ${s.withHomework} with a published note` : ''}${s.teachers.length ? ` · ${s.teachers.join(', ')}` : ''}`}>
                <span className="dot shrink-0" data-tone={subjectTone(s.subject)} aria-hidden />
                <span className="text-sm t1 truncate flex-1">{s.subject}</span>
                {s.withHomework ? <BookOpenText size={12} className="t3 shrink-0" aria-label={`${s.withHomework} with homework`} /> : null}
                <span className="num text-2xs t3 shrink-0">{s.total} pds</span>
              </li>
            ))}
            {!week.scheduled ? <li className="text-sm t3">No periods published to your class yet.</li> : null}
          </ul>
          <div className="mt-4 flex items-center gap-2">
            <Users size={14} className="t3" aria-hidden />
            <NavLink to="/student/groups" className="text-xs font-bold">
              Open your class group
            </NavLink>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <BookOpenText size={14} className="t3" aria-hidden />
            <NavLink to="/student/homework" className="text-xs font-bold">
              Open your homework
            </NavLink>
          </div>
        </Card>
      </div>
    </div>
  )
}
