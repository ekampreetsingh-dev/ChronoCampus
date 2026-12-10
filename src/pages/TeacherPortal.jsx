import { createContext, useContext, useMemo, useState } from 'react'
import { Outlet, useNavigate } from 'react-router-dom'
import {
  ArrowRightLeft,
  BookOpenText,
  CalendarClock,
  CalendarX2,
  CheckCircle2,
  Clock4,
  Coffee,
  DoorOpen,
  History,
  Save,
  ShieldCheck,
  Sunrise,
  Sunset,
  TriangleAlert,
  Users,
} from 'lucide-react'
import AppShell from '../components/shell/AppShell'
import { LiveRail, TimetableBoard } from '../components/timetable/Board'
import { db } from '../lib/supabase'
import { useApp } from '../context/AppContext'
import { useSchool } from '../hooks/useSchool'
import {
  DAY_STATE,
  SLOT_STATE,
  SLOT_STATE_META,
  SUB_STATUS_META,
  dayPlan,
  durationLabel,
  periodName,
  planSummary,
  rowsForSections,
  slotWindow,
  weekIndexOf,
} from '../lib/schoolClock'
import { teacherCovers, teacherWeek } from '../lib/teacherStats'
import { formatCount, formatDateTimeInZone, formatKey, formatTimeInZone, relativeLabel, zoneLabel } from '../lib/schoolTime'
import { roomShort, subjectShort, subjectTone } from '../lib/subjects'
import { firstName } from '../lib/names'
import {
  Alert,
  Avatar,
  Button,
  Card,
  CardHead,
  Chip,
  Drawer,
  EmptyState,
  Field,
  KeyValue,
  PageHeader,
  SectionTitle,
  SkeletonRows,
  Stat,
  Textarea,
} from '../components/ui/primitives'

/** "" for one, "s" for anything else — the counts on this page are read aloud. */
const pl = (n) => (Number(n) === 1 ? '' : 's')

const isMine = (slot, p) =>
  p && (String(slot.teacher_id) === String(p.id) || (Boolean(p.full_name) && slot.teacher_name === p.full_name))
const isMySub = (slot, p) => Boolean(p?.full_name) && slot.is_substitution && slot.substitute_teacher_name === p.full_name

const TeacherCtx = createContext(null)
export const useTeacher = () => useContext(TeacherCtx)

export function TeacherLayout() {
  const { profile, now, todayKey } = useApp()
  const school = useSchool()
  const mine = useMemo(() => school.slots.filter((s) => isMine(s, profile) || isMySub(s, profile)), [school.slots, profile])
  const classes = useMemo(() => [...new Set(mine.map((s) => s.class_section))].filter(Boolean).sort(), [mine])

  /* One clock, one week, one cover list — worked out here and shared by every
     teacher page. Deriving them per screen is what let the header chip, the live
     rail and the timetable each hold a different idea of "now": the chip read the
     school-wide bell list, the rail read whatever schedule it was handed, and the
     board read the first slot's section. */
  const rows = useMemo(() => rowsForSections(classes), [classes])
  const plan = useMemo(
    () => dayPlan({ now, rows, holidays: school.holidays, todayKey, timezone: school.settings?.timezone }),
    [now, rows, school.holidays, todayKey, school.settings?.timezone],
  )
  const week = useMemo(() => teacherWeek({ slots: mine, profile, plan }), [mine, profile, plan])
  const covers = useMemo(
    () => teacherCovers({ slots: mine, profile, records: school.substitutions, plan, holidays: school.holidays }),
    [mine, profile, school.substitutions, plan, school.holidays],
  )

  return (
    <TeacherCtx.Provider value={{ ...school, mine, classes, rows, plan, week, covers }}>
      <AppShell role="teacher">
        <Outlet />
      </AppShell>
    </TeacherCtx.Provider>
  )
}

/* --------------------------------------------------------------- overview -- */

/**
 * The one thing the header chip may say. Each day state has exactly one sentence,
 * and a period is only named as running when it is one of *this teacher's* rows —
 * naming a school-wide bell as "in progress" for someone who is free is what made
 * the chip contradict the rail beside it.
 */
function clockChip(plan, week) {
  const live = week.today.liveRow
  if (plan.state === DAY_STATE.HOLIDAY) return { tone: 'danger', icon: CalendarX2, text: `${plan.holiday?.title || 'School holiday'} · no periods` }
  if (plan.state === DAY_STATE.WEEKLY_OFF) return { tone: 'neutral', icon: Coffee, text: `${plan.dayName} · not a school day` }
  if (plan.state === DAY_STATE.NO_SCHEDULE) return { tone: 'neutral', icon: Clock4, text: 'No bell schedule' }
  if (live) {
    const w = slotWindow(live)
    return { tone: 'success', icon: Clock4, text: `${w.label} · ${live.class_section} in progress` }
  }
  if (plan.state === DAY_STATE.BEFORE_SCHOOL) return { tone: 'neutral', icon: Sunrise, text: `Before the first bell · ${plan.first?.start || '—'}` }
  if (plan.state === DAY_STATE.IN_PROGRESS) return { tone: 'neutral', icon: Coffee, text: `Free period · ${periodName(plan.current)} is running` }
  if (plan.state === DAY_STATE.BETWEEN_PERIODS) {
    const next = week.today.nextRow
    return next
      ? { tone: 'neutral', icon: Clock4, text: `Between bells · next ${slotWindow(next).label} at ${slotWindow(next).start}` }
      : { tone: 'neutral', icon: Coffee, text: `${plan.interlude ? plan.interlude.label : 'Between bells'} · nothing left today` }
  }
  return { tone: 'neutral', icon: Sunset, text: `Day finished · last bell ${plan.last?.end || '—'}` }
}

export function TeacherOverview() {
  const { profile, now, simulating, settings } = useApp()
  const { mine, loading, plan, week, covers } = useTeacher()
  const navigate = useNavigate()
  const tz = settings?.timezone || 'Asia/Kolkata'
  const chip = clockChip(plan, week)
  const summary = planSummary(plan)
  const todayCovers = covers.today
  const todayCoverStillToCome = todayCovers.filter((c) => c.status === 'upcoming' || c.status === 'active')
  const nextTeachingDay = week.byDay.find((d) => weekIndexOf(d.day) > weekIndexOf(plan.dayName) && d.teaches) || null
  const realClock = formatTimeInZone(new Date(), tz)

  return (
    <div className="flex flex-col gap-5">
      {todayCovers.length ? (
        <Alert
          tone="accent"
          icon={ArrowRightLeft}
          title={`Covering ${todayCovers.length} period${todayCovers.length === 1 ? '' : 's'} today`}
          action={
            <Button variant="ghost" size="sm" onClick={() => navigate('/teacher/substitutions')}>
              All cover
            </Button>
          }
        >
          <ul className="list-none m-0 p-0 mt-2 space-y-1.5">
            {todayCovers.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm min-w-0">
                <Chip tone={c.tone} title={SUB_STATUS_META[c.status].blurb}>
                  {c.statusLabel}
                </Chip>
                <span className="num t2 shrink-0" title={`${c.periodLabel} · ${c.time} · ${durationLabel(c.durationMinutes)}`}>
                  {c.time}
                </span>
                <Chip tone={subjectTone(c.subject)}>{subjectShort(c.subject)}</Chip>
                <span className="font-bold t1">{c.classSection}</span>
                <span className="meta">{roomShort(c.room) || 'no room'}</span>
                <span className="t2 min-w-0 truncate">for {c.originalTeacher}</span>
              </li>
            ))}
          </ul>
          <p className="meta mt-2">
            {todayCoverStillToCome.length
              ? `${todayCoverStillToCome.length} still to come today`
              : 'Today’s cover is already taught'}
            {covers.laterThisWeek.length ? ` · ${covers.laterThisWeek.length} later this week` : ''}
            {covers.earlierThisWeek.length ? ` · ${covers.earlierThisWeek.length} covered earlier this week` : ''}.
          </p>
        </Alert>
      ) : null}

      <PageHeader
        eyebrow={`${profile?.subject || 'Faculty'} · ${plan.dayName} ${formatKey(plan.dateKey)}${plan.holiday ? ` · ${plan.holiday.title}` : ''}`}
        title={`Good day, ${firstName(profile?.full_name) || 'teacher'}`}
        sub="Your own periods, plus anything the office has asked you to cover. Nothing here belongs to another teacher."
        breadcrumbs={[{ label: 'Teacher' }, { label: 'Overview' }]}
        actions={
          <Chip
            tone={chip.tone}
            icon={chip.icon}
            dot
            title={`${plan.dayName} ${formatKey(plan.dateKey)} · ${plan.clock} ${zoneLabel(tz)}${simulating ? ' · simulated demo clock' : ''}. ${summary.detail}`}
          >
            {chip.text}
            {simulating ? ' · simulated' : ''}
          </Chip>
        }
      />

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <Stat
          label="Periods this week"
          value={formatCount(week.total)}
          sub={`${week.own} yours · ${week.cover} cover`}
          hint={`${week.perSchoolDayLabel} per school day`}
          title={`${week.notes.total}. ${week.notes.perSchoolDay}. ${week.notes.perTeachingDay}.`}
          icon={CalendarClock}
          tone="brand"
        />
        <Stat
          label={`Today · ${plan.dayName.slice(0, 3)}`}
          value={plan.runs ? formatCount(week.today.scheduled) : 0}
          sub={
            !plan.runs
              ? plan.holiday
                ? 'School holiday'
                : 'Not a school day'
              : week.today.liveRow
                ? `${slotWindow(week.today.liveRow).label} now · ${week.today.upcoming} to come`
                : week.today.nextRow
                  ? `next ${slotWindow(week.today.nextRow).label} at ${slotWindow(week.today.nextRow).start}`
                  : week.today.scheduled
                    ? 'nothing left today'
                    : 'no periods scheduled'
          }
          hint={plan.runs ? `${week.today.completed} taught · ${durationLabel(week.today.rows.reduce((n, r) => n + (r.window.durationMinutes || 0), 0))} of teaching` : summary.headline}
          title={`Scheduled on ${plan.dayName} ${formatKey(plan.dateKey)}: ${week.today.scheduled} period${pl(week.today.scheduled)} = ${week.today.own} of your own + ${week.today.cover} cover. ${week.today.completed} ${week.today.completed === 1 ? 'has' : 'have'} ended, ${week.today.live} ${week.today.live === 1 ? 'is' : 'are'} running, ${week.today.upcoming} ${week.today.upcoming === 1 ? 'is' : 'are'} still to come.`}
          icon={Clock4}
          tone="accent"
        />
        <Stat
          label="Covering for others"
          value={formatCount(week.cover)}
          sub={
            covers.active.length
              ? `${covers.active.length} running now`
              : covers.upcoming.length
                ? `${covers.upcoming.length} still to come`
                : covers.completed.length
                  ? `${covers.completed.length} covered`
                  : 'no cover assigned'
          }
          hint={`${week.cover} of your ${week.total} periods`}
          title={`Cover assignment${pl(covers.all.length)} the office has written against you: ${covers.upcoming.length} upcoming, ${covers.active.length} running, ${covers.completed.length} taught, ${covers.cancelled.length} cancelled. These sit on top of your own ${week.own} period${pl(week.own)} and are counted separately everywhere on this page.`}
          icon={ArrowRightLeft}
          tone="warning"
        />
        <Stat
          label="Classes taught"
          value={formatCount(week.classesTaught.length)}
          sub={`${week.subjectsTaught.length} subject${week.subjectsTaught.length === 1 ? '' : 's'}${week.classesCovered.length ? ` · ${week.classesCovered.length} covered` : ''}`}
          hint={week.classesTaught.join(', ') || '—'}
          title={`${week.notes.classes}. Subjects: ${week.subjectsTaught.join(', ') || 'none of your own'}${week.subjectsCovered.length ? ` + ${week.subjectsCovered.join(', ')} while covering` : ''}.`}
          icon={Users}
          tone="sage"
        />
      </div>

      <div>
        <SectionTitle
          eyebrow={`${simulating ? 'Simulated clock' : 'Live clock'} · ${plan.clock} ${zoneLabel(tz)}`}
          title="Right now"
          sub={
            simulating
              ? `Demo mode is playing a school day: ${plan.dayName} ${plan.clock} in ${zoneLabel(tz)}, while the real time is ${realClock}. Every status on this page follows the simulated clock, never the browser's.`
              : `${summary.headline}. ${summary.detail}`
          }
          right={<Chip tone={plan.runs ? (plan.current ? 'success' : 'neutral') : 'warning'}>{plan.stateLabel}</Chip>}
        />
        <LiveRail slots={mine} now={now} plan={plan} />
      </div>

      <Card>
        <CardHead
          title="Your week in numbers"
          sub="Counted from the published board. The school keeps no per-period register for staff, so nothing here is inferred from attendance."
          icon={CalendarClock}
          right={
            <Chip tone="neutral" title={week.byDay.map((d) => `${d.day}: ${d.total}`).join(' · ')}>
              {week.teachingDays} of {week.schoolDays} school days
            </Chip>
          }
        />
        <div className="px-4 pb-4">
          {loading ? (
            <SkeletonRows rows={4} />
          ) : (
            <>
              <KeyValue
                cols={2}
                rows={[
                  ['Periods on the board', `${formatCount(week.total)} = ${week.own} yours + ${week.cover} cover`],
                  ['Days you teach', `${week.teachingDays} of ${week.schoolDays}${week.freeDays ? ` · ${week.freeDays} free` : ''}`],
                  ['Average per school day', `${week.perSchoolDayLabel} = ${week.total} ÷ ${week.schoolDays}`],
                  ['Average per teaching day', `${week.perTeachingDayLabel} = ${week.total} ÷ ${week.teachingDays || 0}`],
                  ['Ended this week', `${formatCount(week.completedThisWeek)} of ${formatCount(week.total)}${week.completedPct === null ? '' : ` (${week.completedPct}%)`}`],
                  ['Still to come', `${formatCount(week.remainingThisWeek)} periods`],
                  ['Classes of your own', week.classesTaught.join(', ') || '—'],
                  ['Classes you cover', week.classesCovered.join(', ') || '—'],
                  ['Subjects of your own', week.subjectsTaught.join(', ') || '—'],
                  ['Subjects while covering', week.subjectsCovered.join(', ') || '—'],
                  ['Teaching time', `${durationLabel(week.minutesTeaching)} across the week`],
                  ['Reconciliation', week.reconciles ? 'own + cover = total ✓' : 'does not add up'],
                ]}
              />
              <p className="meta mt-3 leading-relaxed">
                {week.notes.perSchoolDay}. {week.notes.perTeachingDay}. {week.notes.completed}.
              </p>
              {week.offBoard.length || week.offSchedule.length ? (
                <Alert tone="warning" icon={TriangleAlert} title="Rows this week cannot run" className="mt-3">
                  {week.offBoard.length
                    ? `${week.offBoard.length} ${week.offBoard.length === 1 ? 'sits' : 'sit'} on a day the school does not run (${[...new Set(week.offBoard.map((s) => s.day))].join(', ')}). `
                    : ''}
                  {week.offSchedule.length
                    ? `${week.offSchedule.length} ${week.offSchedule.length === 1 ? 'names' : 'name'} a period their class has no bell for. `
                    : ''}
                  They are excluded from every figure above and need the office to move them.
                </Alert>
              ) : null}
            </>
          )}
        </div>
      </Card>

      <Card>
        <CardHead
          title={`Today · ${plan.dayName} ${formatKey(plan.dateKey)}`}
          sub={
            loading
              ? 'Reading the board…'
              : !plan.runs
                ? plan.holiday
                  ? `${plan.holiday.title} — no period runs`
                  : `${plan.dayName} is not one of the school's working days`
                : `${week.today.scheduled} period${week.today.scheduled === 1 ? '' : 's'} · ${week.today.own} yours${week.today.cover ? ` · ${week.today.cover} cover` : ''} · ${week.today.firstStart || '—'}–${week.today.lastEnd || '—'}`
          }
          icon={CalendarClock}
          right={
            plan.runs && week.today.rows.length ? (
              <Chip tone="neutral">
                {week.today.completed} taught · {week.today.live} now · {week.today.upcoming} to come
              </Chip>
            ) : (
              <Chip tone={plan.runs ? 'neutral' : 'warning'}>{plan.stateLabel}</Chip>
            )
          }
        />
        <div className="px-4 pb-4">
          {loading ? (
            <SkeletonRows rows={4} />
          ) : !plan.runs ? (
            <EmptyState
              icon={plan.holiday ? CalendarX2 : Coffee}
              tone={plan.holiday ? 'danger' : 'neutral'}
              title={plan.holiday ? `${plan.holiday.title} · school holiday` : `${plan.dayName} is not a school day`}
              hint={summary.detail}
              action={
                <Button variant="ghost" onClick={() => navigate('/teacher/timetable')}>
                  Open my week
                </Button>
              }
            />
          ) : week.today.rows.length === 0 ? (
            <EmptyState
              icon={CalendarClock}
              title="No periods today"
              hint={
                nextTeachingDay
                  ? `Your next class is on ${nextTeachingDay.day} — ${nextTeachingDay.total} period${nextTeachingDay.total === 1 ? '' : 's'}. Open My Timetable for the whole week.`
                  : 'Nothing is assigned to you on this day of the week — open My Timetable for the whole week.'
              }
              action={
                <Button variant="ghost" onClick={() => navigate('/teacher/timetable')}>
                  Open my week
                </Button>
              }
            />
          ) : (
            <>
              <ul className="grid sm:grid-cols-2 gap-2 list-none m-0 p-0">
                {week.today.rows.map((s) => {
                  const state = SLOT_STATE_META[s.state]
                  const live = s.state === SLOT_STATE.LIVE
                  return (
                    <li key={s.id} data-tone={live ? 'success' : subjectTone(s.subject)}>
                      <div
                        className={`card-flat px-3 py-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 min-w-0 ${live ? '!border-[color:var(--tone-line)] bg-[color:var(--tone-soft)]' : ''} ${s.state === SLOT_STATE.COMPLETED ? 'opacity-75' : ''}`}
                        title={`${s.window.label} · ${s.window.time} · ${durationLabel(s.window.durationMinutes)} · ${state.label}${s.isCover ? ' · you are covering this period' : ''}${s.homework_note ? ' · note published' : ' · no note yet'}`}
                      >
                        <span className="shrink-0 w-[86px]">
                          <span className="num text-2xs t2 block leading-tight">{s.window.time}</span>
                          <span className="meta block leading-tight">{durationLabel(s.window.durationMinutes)}</span>
                        </span>
                        <Chip tone={subjectTone(s.subject)}>{subjectShort(s.subject)}</Chip>
                        <span className="text-sm font-semibold t1 truncate flex-1" title={s.class_section}>
                          {s.class_section}
                        </span>
                        {s.isCover ? (
                          <ArrowRightLeft size={13} className="text-[color:var(--color-accent-ink)] shrink-0" aria-label="you are covering this period" />
                        ) : null}
                        <span className="meta shrink-0 hidden sm:inline">{roomShort(s.room) || '—'}</span>
                        <Chip tone={state.tone}>{live ? `${state.label} · ${durationLabel(plan.minutesLeft)} left` : state.label}</Chip>
                      </div>
                    </li>
                  )
                })}
              </ul>
              <p className="meta mt-3">
                Listed in the order the bells run, each timed on its own class's schedule
                {week.today.rows.some((r) => r.isCover) ? ' — the arrows are periods you cover for a colleague' : ''}. Taught
                means the bell has ended; the school records no per-period attendance for staff.
              </p>
            </>
          )}
        </div>
      </Card>
    </div>
  )
}

/* -------------------------------------------------------------- timetable -- */

export function TeacherTimetable() {
  const { profile, pushToast } = useApp()
  const { mine, loading, reload, classes, rows, plan, week } = useTeacher()
  const { open, close, edit, draft, setDraft } = useNoteDrawer()

  const save = async () => {
    if (!open) return
    try {
      await db.setHomework(open.id, draft)
      await reload()
      pushToast({
        tone: 'success',
        title: 'Note published',
        message: `${open.class_section} sees it on ${open.day} ${slotWindow(open).label}.`,
      })
      close()
    } catch (e) {
      pushToast({ tone: 'error', title: 'Could not save', message: e.message })
    }
  }

  const openWindow = open ? slotWindow(open) : null
  const isCover = open ? isMySub(open, profile) : false

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="My week"
        title="My timetable"
        sub="Open any period to publish homework or a topic note for that class. Free periods stay empty on purpose."
        breadcrumbs={[{ label: 'Teacher', to: '/teacher' }, { label: 'My Timetable' }]}
        actions={
          classes.length ? (
            <span
              className="meta"
              title={`${week.notes.total}. The grid runs on the union of your ${classes.length} classes' bell schedules (${rows.length} period rows), and every filled cell is timed on its own class's schedule — a period that exists for only one of your classes is never hidden.`}
            >
              {formatCount(week.total)} periods · {week.teachingDays} of {week.schoolDays} days · {rows.length} bell rows
            </span>
          ) : null
        }
      />

      {loading ? (
        <SkeletonRows rows={8} />
      ) : mine.length === 0 ? (
        <Card>
          <EmptyState
            icon={ArrowRightLeft}
            title="Nothing is assigned to you yet"
            hint="The office builds the board. Once a period carries your name it appears here."
          />
        </Card>
      ) : (
        <TimetableBoard
          slots={mine}
          mode="teacher"
          periods={rows}
          liveDay={plan.dayName}
          livePeriod={plan.current?.n ?? -1}
          onCellClick={({ slot }) => slot && edit(slot)}
        />
      )}

      <Drawer
        open={Boolean(open)}
        onClose={close}
        title={open ? `${open.subject} · ${open.class_section}` : ''}
        sub={
          open
            ? `${open.day} ${openWindow.label} · ${openWindow.time}${openWindow.durationMinutes === null ? '' : ` · ${durationLabel(openWindow.durationMinutes)}`}${open.room ? ` · ${open.room}` : ''}`
            : ''
        }
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              Close
            </Button>
            <Button
              variant="primary"
              icon={Save}
              onClick={save}
              disabled={isCover}
              title={isCover ? 'A note on a period you cover belongs to the class teacher — the school’s policy lets only them, or the office, publish here.' : 'Publish this note to the class'}
            >
              Save note
            </Button>
          </>
        }
      >
        {open ? (
          <div className="flex flex-col gap-5">
            {isCover ? (
              <Alert tone="accent" icon={ArrowRightLeft} title="You are standing in for this period">
                {open.teacher_name} is off{open.sub_notes ? ` — ${open.sub_notes}` : ''}. The class teacher or the office
                publishes notes for {open.class_section}; yours would be refused by the school's own permissions, so the
                field is read-only here rather than failing when you save.
              </Alert>
            ) : null}
            <Field
              label="Homework & topic note"
              htmlFor="teacher-homework-note"
              hint={
                isCover
                  ? `Read-only: this period belongs to ${open.teacher_name}'s ${open.class_section} class.`
                  : `Students in ${open.class_section} see this the moment they open the period.`
              }
            >
              <Textarea
                id="teacher-homework-note"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                readOnly={isCover}
                placeholder="Complete NCERT Ex 3.2 and bring the lab manual. Next class: numericals from page 74."
              />
            </Field>
            <KeyValue
              rows={[
                ['Room', roomShort(open.room) || 'Not assigned'],
                ['Period', `${openWindow.label} · ${open.day}`],
                ['Time', openWindow.onSchedule ? `${openWindow.time} (${durationLabel(openWindow.durationMinutes)})` : 'No bell on this class’s schedule'],
                ['Held by', isCover ? `You, covering ${open.teacher_name}` : open.teacher_name || 'You'],
              ]}
              cols={2}
            />
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}

/* ----------------------------------------------------------- homework list -- */

export function TeacherHomework() {
  const { profile } = useApp()
  const { mine, loading, reload, pushToast, week } = useTeacher()
  const { open, close, edit, draft, setDraft } = useNoteDrawer()

  const grouped = useMemo(() => {
    const map = new Map()
    for (const s of mine) {
      if (!map.has(s.subject)) map.set(s.subject, [])
      map.get(s.subject).push(s)
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [mine])

  const save = async () => {
    if (!open) return
    try {
      await db.setHomework(open.id, draft)
      await reload()
      pushToast({ tone: 'success', title: 'Note saved', message: `${open.class_section} · ${slotWindow(open).label}` })
      close()
    } catch (e) {
      pushToast({ tone: 'error', title: 'Could not save', message: e.message })
    }
  }

  /* Only periods this teacher owns can carry their note: the school's own
     permissions refuse a note on a covered period, so counting those as "blank"
     would ask for something that cannot be done. */
  const own = mine.filter((s) => !isMySub(s, profile))
  const coverRows = mine.length - own.length
  const blank = own.filter((s) => !String(s.homework_note || '').trim()).length
  const openWindow = open ? slotWindow(open) : null
  const isCover = open ? isMySub(open, profile) : false

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="My week"
        title="Homework & notes"
        sub="Everything you have published, grouped by subject, with the periods still blank called out."
        breadcrumbs={[{ label: 'Teacher', to: '/teacher' }, { label: 'Homework & Notes' }]}
        actions={
          <Chip
            tone={blank ? 'warning' : 'success'}
            icon={TriangleAlert}
            title={`${blank} of your ${own.length} own periods carry no note${coverRows ? `. The ${coverRows} period${coverRows === 1 ? '' : 's'} you cover ${coverRows === 1 ? 'is' : 'are'} counted apart: their notes belong to the class teacher.` : '.'}`}
          >
            {blank} of your {own.length} period{pl(own.length)} have no note
          </Chip>
        }
      />

      {loading ? (
        <SkeletonRows rows={6} />
      ) : grouped.length === 0 ? (
        <Card>
          <EmptyState icon={BookOpenText} title="No periods yet" hint="Notes become available once the office assigns you periods." />
        </Card>
      ) : (
        <div className="grid lg:grid-cols-2 gap-3">
          {grouped.map(([subject, list]) => {
            const ownList = list.filter((s) => !isMySub(s, profile))
            const published = ownList.filter((s) => String(s.homework_note || '').trim()).length
            return (
              <Card key={subject}>
                <CardHead
                  title={subject}
                  sub={
                    ownList.length
                      ? `${published} of your ${ownList.length} period${pl(ownList.length)} published${list.length - ownList.length ? ` · ${list.length - ownList.length} covered` : ''}`
                      : `Taught only while covering · ${list.length} period${list.length === 1 ? '' : 's'}`
                  }
                  right={<Chip tone={subjectTone(subject)}>{subjectShort(subject)}</Chip>}
                />
                <ul className="px-3 pb-3 m-0 list-none space-y-0.5">
                  {list
                    .slice()
                    .sort((a, b) => weekIndexOf(a.day) - weekIndexOf(b.day) || (slotWindow(a).startMinutes ?? 0) - (slotWindow(b).startMinutes ?? 0))
                    .map((s) => {
                      const w = slotWindow(s)
                      const covered = isMySub(s, profile)
                      return (
                        <li key={s.id}>
                          <button
                            type="button"
                            onClick={() => edit(s)}
                            title={`${s.day} ${w.label} · ${w.time}${covered ? ' · you are covering for ' + s.teacher_name : ''}${s.homework_note ? ' · note published' : ' · no note'}`}
                            className="w-full text-left px-3 py-2.5 rounded-[12px] hover:bg-[color:var(--hovered)] transition-colors border-0 bg-transparent cursor-pointer"
                          >
                            <span className="flex items-center gap-2.5 text-sm min-w-0">
                              <span className="num text-2xs t3 shrink-0 w-[86px]">
                                {s.day.slice(0, 3)} · {w.label} {w.start}
                              </span>
                              <span className="font-semibold t1 truncate">{s.class_section}</span>
                              {covered ? (
                                <ArrowRightLeft size={13} className="shrink-0 text-[color:var(--color-accent-ink)]" aria-label="you cover this period" />
                              ) : null}
                              {s.homework_note ? (
                                <CheckCircle2 size={14} className="ml-auto shrink-0 text-[color:var(--color-success-ink)]" aria-label="note published" />
                              ) : covered ? (
                                <span className="ml-auto text-2xs t3 shrink-0">class teacher’s</span>
                              ) : (
                                <span className="ml-auto text-2xs t3 shrink-0">no note</span>
                              )}
                            </span>
                            {s.homework_note ? (
                              <span className="block text-xs t2 mt-1.5 leading-relaxed line-clamp-2">{s.homework_note}</span>
                            ) : null}
                          </button>
                        </li>
                      )
                    })}
                </ul>
              </Card>
            )
          })}
        </div>
      )}

      <Drawer
        open={Boolean(open)}
        onClose={close}
        title={open ? `${open.subject} · ${open.class_section}` : ''}
        sub={open ? `${open.day} ${openWindow.label} · ${openWindow.time}` : ''}
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="primary"
              icon={Save}
              onClick={save}
              disabled={isCover}
              title={isCover ? 'A note on a period you cover belongs to the class teacher.' : 'Publish this note to the class'}
            >
              Save note
            </Button>
          </>
        }
      >
        {isCover ? (
          <Alert tone="accent" icon={ArrowRightLeft} title="You are standing in for this period">
            {open?.teacher_name} holds {open?.class_section}. Notes here are theirs to publish — the school's permissions
            refuse an edit from a substitute, so the field is read-only rather than failing on save.
          </Alert>
        ) : null}
        <Field label="Homework & topic note" htmlFor="hw-note" hint={isCover ? 'Read-only for a covered period.' : undefined}>
          <Textarea
            id="hw-note"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            readOnly={isCover}
            placeholder="What the class should do before the next period"
          />
        </Field>
      </Drawer>
    </div>
  )
}

/* ----------------------------------------------------------- substitutions -- */

/**
 * One card per cover, holding everything the office recorded: the date it falls
 * on this week, the day, the bell and its times, the class, the subject, the
 * room, who is being covered and why, and what has become of it.
 *
 * The board repeats weekly and stores a weekday rather than a date, so the date
 * shown is this week's occurrence of that weekday — derived, and labelled as
 * derived. Status comes from the record (`cancelled`) or from the school clock:
 * a cover whose bell has already gone is *covered*, never *upcoming*.
 */
function CoverCard({ cover, tz }) {
  const meta = SUB_STATUS_META[cover.status]
  return (
    <Card tone={cover.status === 'cancelled' ? undefined : 'accent'} className="p-4 flex flex-col gap-2 min-w-0">
      <div className="flex items-center justify-between gap-2 min-w-0">
        <Chip tone={meta.tone} title={meta.blurb}>
          {meta.label}
        </Chip>
        <span className="num text-2xs t3 shrink-0" title={`${cover.periodLabel} · ${cover.time} · ${durationLabel(cover.durationMinutes)}`}>
          {cover.time}
        </span>
      </div>

      <p className="display text-lg font-extrabold t1 leading-none truncate" title={cover.classSection}>
        {cover.classSection || 'Class not recorded'}
      </p>
      <p className="text-sm t2 truncate" title={`${cover.subject} · ${cover.periodLabel}`}>
        {cover.subject || 'Subject not recorded'} · {cover.periodLabel}
      </p>
      <p className="text-xs t3">
        {cover.dayName} {cover.dateLabel}
        {cover.startsIn === null || cover.status === 'cancelled'
          ? ''
          : cover.status === 'active'
            ? ` · ${durationLabel(cover.durationMinutes)} period, running now`
            : cover.status === 'upcoming'
              ? ` · starts in ${durationLabel(cover.startsIn)}`
              : ` · ended ${durationLabel(Math.abs(cover.startsIn))} ago`}
      </p>

      <p className="flex items-center gap-2 text-sm t2 min-w-0">
        <DoorOpen size={14} aria-hidden /> <span className="truncate">{cover.room ? roomShort(cover.room) : 'Room to be announced'}</span>
      </p>
      <p className="text-xs t2 leading-relaxed">
        Standing in for <span className="font-semibold t1">{cover.originalTeacher || 'a colleague'}</span>
        {cover.reason ? ` — ${cover.reason}` : '. The office has not recorded a reason.'}
      </p>

      {cover.assignedAt ? (
        <p className="meta" title={`Assigned ${formatDateTimeInZone(cover.assignedAt, tz)}`}>
          Assigned {relativeLabel(cover.assignedAt)}
          {cover.recordStatus ? ` · ${cover.recordStatus}` : ''}
        </p>
      ) : null}

      {cover.offBoard ? (
        <Alert tone="warning" icon={TriangleAlert} title="No longer on the board">
          The office assigned this cover, but the period it pointed at has since been moved or removed. Ask the office to
          confirm it — nothing here was invented to fill the gap.
        </Alert>
      ) : null}
      {cover.holiday ? (
        <Alert tone="danger" icon={CalendarX2} title={`${cover.holiday.title} · school holiday`}>
          {cover.dayName} {cover.dateLabel} is a holiday, so this period does not run.
        </Alert>
      ) : null}
      {!cover.onSchedule && !cover.offBoard ? (
        <Alert tone="warning" icon={TriangleAlert} title="No bell for this period">
          {cover.classSection} has no {cover.periodLabel} on its schedule, so the times above could not be read from it.
        </Alert>
      ) : null}
    </Card>
  )
}

export function TeacherSubstitutions() {
  const { settings } = useApp()
  const { plan, covers, week } = useTeacher()
  const tz = settings?.timezone || 'Asia/Kolkata'
  const groups = [
    {
      key: 'todo',
      title: 'Still to come',
      icon: ArrowRightLeft,
      items: [...covers.active, ...covers.upcoming],
      empty: 'Nothing is pending. When the office assigns you a cover it appears here, on your overview and in your notifications.',
    },
    { key: 'done', title: 'Already covered', icon: CheckCircle2, items: covers.completed, empty: 'No cover of yours has ended yet this week.' },
    { key: 'cancelled', title: 'Released by the office', icon: ShieldCheck, items: covers.cancelled, empty: 'No cover assigned to you has been cancelled.' },
  ]
  const listed = groups.reduce((n, g) => n + g.items.length, 0)

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="My week"
        title="Substitutions"
        sub="Periods the office has asked you to cover. Your own timetable is unchanged — these sit on top of it."
        breadcrumbs={[{ label: 'Teacher', to: '/teacher' }, { label: 'Substitutions' }]}
        actions={
          <Chip
            tone={covers.upcoming.length + covers.active.length ? 'warning' : 'neutral'}
            dot
            title={`${covers.all.length} cover record${pl(covers.all.length)} in total: ${covers.upcoming.length} upcoming, ${covers.active.length} running, ${covers.completed.length} covered, ${covers.cancelled.length} cancelled.`}
          >
            {covers.upcoming.length + covers.active.length} to come · {covers.completed.length} covered
          </Chip>
        }
      />

      {covers.all.length === 0 ? (
        <Card>
          <EmptyState
            icon={ShieldCheck}
            title="You are not covering anything"
            hint="When the office assigns you a substitute period it appears here and in the banner on your overview."
          />
        </Card>
      ) : (
        <>
          <p className="meta -mt-2">
            Read from the same {formatCount(week.total)} board rows as your timetable, joined to the office's cover
            records. The board repeats weekly and stores a weekday rather than a date, so each cover is shown against
            this week's occurrence of that weekday — today is {plan.dayName} {formatKey(plan.dateKey)}.
          </p>

          {groups.map((g) =>
            g.items.length ? (
              <div key={g.key}>
                <SectionTitle
                  eyebrow={`${g.items.length} record${g.items.length === 1 ? '' : 's'}`}
                  title={g.title}
                  right={<Chip tone="neutral" icon={g.icon}>{g.items.length}</Chip>}
                />
                <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
                  {g.items.map((c) => (
                    <CoverCard key={c.id} cover={c} tz={tz} />
                  ))}
                </div>
              </div>
            ) : null,
          )}

          {groups.every((g) => !g.items.length) ? (
            <Card>
              <EmptyState icon={History} title="No cover records" hint={`${listed} records were read, none of them in a state this page lists.`} />
            </Card>
          ) : null}
        </>
      )}
    </div>
  )
}

/* ----------------------------------------------------------------- profile -- */

export function TeacherProfile() {
  const { profile, settings } = useApp()
  const { classes, week, plan, covers } = useTeacher()
  const tz = settings?.timezone || 'Asia/Kolkata'

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Account"
        title="Profile"
        sub="Maintained by the school directory. Roles and staff numbers are edited by the office, never here."
        breadcrumbs={[{ label: 'Teacher', to: '/teacher' }, { label: 'Profile' }]}
      />

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2 p-5">
          <div className="flex items-center gap-4 mb-5">
            <Avatar name={profile?.full_name || ''} size="lg" tone="brand" />
            <div className="min-w-0">
              <h2 className="display text-lg font-bold truncate">{profile?.full_name}</h2>
              <p className="lede">{profile?.designation || profile?.subject || 'Faculty'}</p>
            </div>
          </div>
          <KeyValue
            cols={2}
            rows={[
              ['School email', profile?.email],
              ['Role', profile?.role],
              ['Primary subject', profile?.subject],
              ['Staff ID', profile?.employee_id],
              ['Weekly periods', `${formatCount(week.total)} = ${week.own} yours + ${week.cover} cover`],
              ['Classes of your own', classes.filter((c) => week.classesTaught.includes(c)).join(', ') || '—'],
              ['Classes you cover', week.classesCovered.join(', ') || '—'],
              ['Cover assignments', `${covers.all.length} on record · ${covers.upcoming.length + covers.active.length} still to come`],
              ['School', settings?.school_name],
              ['Timezone', `${tz} (${zoneLabel(tz)})`],
              ['School today', `${plan.dayName} ${formatKey(plan.dateKey)} · ${plan.stateLabel}`],
            ]}
          />
        </Card>

        <Card className="p-5">
          <h3 className="display text-md font-bold mb-1">Workload</h3>
          <p className="meta mb-3" title={week.notes.total}>
            {formatCount(week.total)} periods · {week.perSchoolDayLabel} per school day ({week.total} ÷ {week.schoolDays}) ·{' '}
            {durationLabel(week.minutesTeaching)} of teaching
          </p>
          <ul className="list-none m-0 p-0 space-y-2.5">
            {week.bySubject
              .slice()
              .sort((a, b) => b.total - a.total || a.subject.localeCompare(b.subject))
              .map((counts) => (
                <li key={counts.subject} className="flex items-center gap-2.5 min-w-0">
                  <span className="dot shrink-0" data-tone={subjectTone(counts.subject)} aria-hidden />
                  <span className="text-sm t1 truncate flex-1" title={counts.subject}>
                    {counts.subject}
                  </span>
                  <span
                    className="num text-2xs t3 shrink-0"
                    title={`${counts.own} of your own periods${counts.cover ? ` + ${counts.cover} covered for a colleague` : ''}`}
                  >
                    {counts.total} pds{counts.cover ? ` (${counts.cover} cover)` : ''}
                  </span>
                </li>
              ))}
            {!week.total ? <li className="text-sm t3">No periods assigned yet.</li> : null}
          </ul>
        </Card>
      </div>
    </div>
  )
}

/* --------------------------------------------------------------- tiny hooks */

/** The note drawer state shared by the timetable and homework pages. */
function useNoteDrawer() {
  const [open, setOpen] = useState(null)
  const [draft, setDraft] = useState('')
  const edit = (slot) => {
    setOpen(slot)
    setDraft(slot?.homework_note || '')
  }
  return { open, close: () => setOpen(null), edit, draft, setDraft }
}
