import { memo, Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import { Outlet, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  BookOpenText,
  Building2,
  CalendarClock,
  CalendarDays,
  CalendarX2,
  CheckCircle2,
  CircleDashed,
  Clock,
  Download,
  History,
  KeyRound,
  Layers,
  Printer,
  ScanLine,
  School,
  Settings as SettingsIcon,
  ShieldAlert,
  Sparkles,
  Sun,
  TrendingUp,
  UserCheck,
  UserX2,
  Users,
  Users2,
} from 'lucide-react'
import AppShell from '../../components/shell/AppShell'
import { db } from '../../lib/supabase'
import { useApp } from '../../context/AppContext'
import { SchoolProvider, useSchoolData } from '../../hooks/useSchool'
import {
  DAYS,
  PERIODS,
  currentPeriodIndex,
  nowInTimezone,
  periodAt,
  periodRows,
  periodsFor,
  weekCapacity,
} from '../../lib/bellSchedule'
import { checkSlot, normPeriod } from '../../lib/conflicts'
import { dayPlan, rowsForSections } from '../../lib/schoolClock'
import { allSubjects, roomShort } from '../../lib/subjects'
import { ATTENDANCE, STATE_META, attendanceRates, buildRegister, outTeacherIds, registerHeadline, registerSlices } from '../../lib/attendance'
import { boardStaff, dailyCoverage, prioritiseToday, weeklyActivity, weeklyTimetable } from '../../lib/timetableStats'
import { calendarSummary, kindMeta, upcomingEvents } from '../../lib/calendar'
import {
  addDaysToKey,
  dateKeyInZone,
  formatCount,
  formatDateTimeInZone,
  formatDayMonth,
  formatKey,
  formatTimeInZone,
  parseDateKey,
  relativeLabel,
  schoolDayFrom,
  zoneLabel,
} from '../../lib/schoolTime'
import { AreaLine, BarChart, ChartCard, DonutChart, ProgressBar } from '../../components/ui/charts'
import TimetableBoard, { BoardLegend, DayRows } from '../../components/timetable/Board'
import HeaderSearch from '../../components/shell/HeaderSearch'
import PageTransition from '../../components/shell/PageTransition'
import { StaggerGrid } from '../../components/ui/motion'
import SlotEditor from '../../components/SlotEditor'
import BoardTools from '../../components/BoardTools'
import {
  Alert,
  Avatar,
  Button,
  Card,
  CardHead,
  Chip,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  SearchSelect,
  Segmented,
  Select,
  Skeleton,
  Stat,
  cx,
} from '../../components/ui/primitives'
import SubstituteTab from './SubstituteTab'
/* The analytics screen is the heaviest thing the admin section owns: four kinds of
   chart, a data table and a print sheet, none of which anybody needs until they
   open that one route. It is fetched when the route asks for it and not before,
   so the rest of the admin section — and both other roles — never downloads or
   parses it. The fallback is the shape of what is coming, not a spinner: a
   reader who sees the layout arrive knows the screen is being built rather than
   wondering whether anything happened. */
const AnalyticsTab = lazy(() => import('./AnalyticsTab'))
import { CodesPage, DirectoryPage, SectionsPage, SessionsPage } from './Records'
import BellSchedulesPage from './Schedules'
import { firstName } from '../../lib/names'
import { greetingWord } from '../../lib/greeting'
import { NoticeBoardSheet, PrintLayer } from '../../components/NoticeBoardSheet'

/* ------------------------------------------------------ thin record pages -- */

export const AdminStaffDirectory = () => <DirectoryPage kind="admin" />
export const AdminTeachers = () => <DirectoryPage kind="teacher" />
export const AdminStudents = () => <DirectoryPage kind="student" />
export const AdminSections = () => <SectionsPage />
export const AdminSessions = () => <SessionsPage />
export const AdminCodes = () => <CodesPage />
export const AdminBellSchedules = () => <BellSchedulesPage />

/* ------------------------------------------------------------------ layout -- */

export function AdminLayout() {
  return (
    <SchoolProvider>
      <AppShell role="admin">
        <PageTransition>
          <Outlet />
        </PageTransition>
      </AppShell>
    </SchoolProvider>
  )
}

/* ------------------------------------------------------- shared tab props -- */

function useTabProps() {
  const school = useSchoolData()
  const { pushToast } = useApp()
  return {
    ...school,
    classSections: school.sections.filter((s) => s.is_active).map((s) => s.name),
    rooms: school.settings?.rooms || [],
    pushToast,
  }
}

/* ----------------------------------------------------------------- overview -- */

export function AdminOverview() {
  const {
    slots,
    teachers,
    admins,
    studentDirectory,
    sections,
    codes,
    absences,
    conflicts,
    audit,
    loading,
    activeSession,
    settings,
    todayKey,
    auditLimit,
  } = useSchoolData()
  const { now, dayName, isWorkingDay, profile, simulating } = useApp()
  const navigate = useNavigate()
  const timezone = settings?.timezone || 'Asia/Kolkata'
  const livePeriod = currentPeriodIndex(now)
  /* The zero period's own label is "0", which reads as a count inside a sentence. */
  const liveBell = livePeriod >= 0 ? periodAt(livePeriod) : null
  const liveLabel = liveBell ? `${liveBell.label === '0' ? 'Zero period' : liveBell.label} (${liveBell.start}–${liveBell.end})` : ''
  const booting = loading && !slots.length && !teachers.length

  const [calendar, setCalendar] = useState([])
  useEffect(() => {
    let alive = true
    db.listCalendar()
      .then((rows) => alive && setCalendar(Array.isArray(rows) ? rows : []))
      .catch(() => alive && setCalendar([]))
    return () => {
      alive = false
    }
  }, [])

  const active = useMemo(() => sections.filter((s) => s.is_active), [sections])

  /* ------------------------------------------------------- A. weekly board --
     Completion is a statement about the whole master timetable: every period the
     active sections sit across the configured working days. Its denominator is
     carried with it so the percentage can never be read against today's numbers. */
  const weekly = useMemo(() => weeklyTimetable({ slots, sections }), [slots, sections])
  const staff = useMemo(() => boardStaff(slots, teachers), [slots, teachers])

  /* ------------------------------------------------------- the day's register
     Built only from records the school wrote. A teacher with no record is
     "not marked" — never present, because nothing says they are. */
  const periodsTodayByTeacher = useMemo(() => {
    const map = new Map()
    for (const s of slots) {
      if (s.day !== dayName || !s.teacher_id) continue
      const id = String(s.teacher_id)
      map.set(id, (map.get(id) || 0) + 1)
    }
    return map
  }, [slots, dayName])

  const register = useMemo(
    () => buildRegister({ teachers, absences, dateKey: todayKey, dayName, periodsToday: periodsTodayByTeacher }),
    [teachers, absences, todayKey, dayName, periodsTodayByTeacher],
  )
  const rates = useMemo(() => attendanceRates(register), [register])

  /* --------------------------------------------------- B. today's coverage --
     Only the periods scheduled on the day the school is on, and only cover that
     the records support: a period is covered when a teacher who is not recorded
     out holds it, or a substitute has been assigned to it. */
  const today = useMemo(() => {
    const out = outTeacherIds(register)
    const recorded = new Set(register.rows.filter((r) => r.source !== 'none').map((r) => r.id))
    return dailyCoverage({ slots, sections, dayName, outIds: out, recordedIds: recorded })
  }, [slots, sections, dayName, register])
  const outIds = useMemo(() => outTeacherIds(register), [register])

  /* Two different measures over two different ranges, kept apart on purpose:
     periods per weekday of the working week, and audit rows per calendar date in
     the school's timezone over a rolling window. */
  const activity = useMemo(
    () =>
      weeklyActivity({
        slots,
        sections,
        audit: audit || [],
        tz: timezone,
        windowDays: 7,
        now: nowInTimezone(),
        auditCap: auditLimit || 0,
      }),
    [slots, sections, audit, timezone, auditLimit],
  )

  const upcoming = useMemo(() => upcomingEvents(calendar, { todayKey, limit: 5 }), [calendar, todayKey])
  const calendarTotals = useMemo(() => calendarSummary(calendar, { todayKey }), [calendar, todayKey])

  const auditRows = useMemo(() => {
    const byId = new Map((teachers || []).map((t) => [String(t.id), t.full_name]))
    for (const a of admins || []) byId.set(String(a.id), a.full_name)
    for (const s of sections || []) if (s.mentor_teacher_id && s.mentor_teacher_name) byId.set(String(s.mentor_teacher_id), s.mentor_teacher_name)
    return (audit || [])
      .filter((row) => row && row.at)
      .slice()
      .sort((a, b) => String(b.at).localeCompare(String(a.at)))
      .map((row) => ({
        ...row,
        actor: byId.get(String(row.actor_id)) || (row.actor_role === 'system' || !row.actor_id ? 'System' : 'Unregistered actor'),
        role: row.actor_role || 'system',
        when: relativeLabel(row.at),
        clock: `${formatDayMonth(row.at, timezone)} · ${formatTimeInZone(row.at, timezone)}`,
        full: formatDateTimeInZone(row.at, timezone),
        sameDay: dateKeyInZone(row.at, timezone) === dateKeyInZone(new Date(), timezone),
      }))
  }, [audit, teachers, admins, sections, timezone])

  const unverified = studentDirectory.filter((s) => !s.class_section)
  const activeCodes = codes.filter((c) => c.status === 'active').length
  const noMentor = active.filter((s) => !s.mentor_teacher_id).length
  /* Where the empty-state points on a day the school does not run. */
  const nextWorking = useMemo(() => {
    const next = schoolDayFrom(parseDateKey(addDaysToKey(todayKey, 1)) || new Date(), DAYS)
    const row = weekly.byDay.find((d) => d.day === next.dayName)
    return { ...next, assigned: row ? row.assigned : 0, expected: row ? row.expected : 0 }
  }, [todayKey, weekly])

  /* ------------------------------------------------------------- the alerts --
     Every entry is an open item counted from live records, so resolving the
     underlying problem removes it from the board — nothing here is remembered
     after it has been fixed. */
  const alerts = useMemo(() => {
    const list = []
    if (conflicts.length)
      list.push({
        id: 'conflicts',
        tone: 'danger',
        icon: AlertTriangle,
        title: `${conflicts.length} timetable clash${conflicts.length > 1 ? 'es' : ''} on the board`,
        detail: 'A teacher or a room holds two classes in the same period. Found by auditing every row of the master timetable.',
        items: conflicts.slice(0, 5).map((c) => ({
          chip: `${c.day.slice(0, 3)} P${normPeriod(c.period)}`,
          text: `${c.who} — ${c.detail}`,
        })),
        to: '/admin/timetable',
        cta: 'Resolve',
      })
    if (today.needsCover)
      list.push({
        id: 'cover',
        tone: 'danger',
        icon: ArrowRightLeft,
        title: `${today.needsCover} period${today.needsCover > 1 ? 's' : ''} need cover on ${dayName}`,
        detail: [
          today.uncovered ? `${today.uncovered} held by staff recorded out with no substitute` : '',
          today.unstaffed ? `${today.unstaffed} with no teacher assigned at all` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        items: today.uncoveredRows.slice(0, 5).map((s) => ({
          chip: `${dayName.slice(0, 3)} · P${normPeriod(s.period)}`,
          text: `${s.class_section} · ${s.subject} · ${s.teacher_name || 'no teacher assigned'}`,
        })),
        to: '/admin/substitutes',
        cta: 'Cover them',
      })
    if (weekly.sections.empty.length)
      list.push({
        id: 'empty-sections',
        tone: 'warning',
        icon: Building2,
        title: `${weekly.sections.empty.length} section${weekly.sections.empty.length > 1 ? 's have' : ' has'} no timetable`,
        detail: `${weekly.sections.empty.slice(0, 4).join(', ')}${weekly.sections.empty.length > 4 ? ` and ${weekly.sections.empty.length - 4} more` : ''} — nothing is scheduled for ${weekly.sections.empty.length > 1 ? 'these classes' : 'this class'} in the whole week.`,
        to: '/admin/timetable',
        cta: 'Build it',
      })
    else if (weekly.unassigned)
      list.push({
        id: 'open-periods',
        tone: 'warning',
        icon: Layers,
        title: `${formatCount(weekly.unassigned)} weekly period${weekly.unassigned > 1 ? 's are' : ' is'} still unassigned`,
        detail: `${weekly.sections.incomplete} of ${active.length} active sections have at least one open cell across the week.`,
        to: '/admin/timetable',
        cta: 'Open the board',
      })
    if (register.sources.unmatchedRecords)
      list.push({
        id: 'orphan-records',
        tone: 'warning',
        icon: ShieldAlert,
        title: `${register.sources.unmatchedRecords} attendance record${register.sources.unmatchedRecords > 1 ? 's' : ''} name nobody on the register`,
        detail: 'They are excluded from every percentage rather than being counted against a teacher who has left the directory.',
        to: '/admin/teachers',
        cta: 'Check the directory',
      })
    if (unverified.length)
      list.push({
        id: 'unverified',
        tone: 'warning',
        icon: KeyRound,
        title: `${unverified.length} student account${unverified.length > 1 ? 's have' : ' has'} no class`,
        detail: `Signed in, but no class code verified — so no timetable, homework or group reaches them: ${unverified.slice(0, 3).map((s) => s.full_name).join(', ')}${unverified.length > 3 ? ` and ${unverified.length - 3} more` : ''}.`,
        to: '/admin/students',
        cta: 'Seat them',
      })
    if (noMentor)
      list.push({
        id: 'mentors',
        tone: 'info',
        icon: Users,
        title: `${noMentor} section${noMentor > 1 ? 's have' : ' has'} no class teacher`,
        detail: 'Groups, reports and parent contact for those sections have nobody to route to.',
        to: '/admin/sections',
        cta: 'Assign one',
      })
    return list
  }, [conflicts, today, weekly, register, unverified, noMentor, active, dayName])

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <PageHeader
        eyebrow={activeSession?.name || 'No active session'}
        title={`Welcome back, ${firstName(profile?.full_name) || 'Principal'}`}
        sub={`${dayName} ${formatKey(todayKey)} · ${
          alerts.length ? `${alerts.length} alert${alerts.length === 1 ? '' : 's'} pending` : 'nothing needs deciding'
        }${simulating ? ' · simulated clock' : ''}`}
        actions={
          <>
            <HeaderSearch hint="Search people, classes, rooms" className="hidden sm:inline-flex" />
            <Chip tone={conflicts.length ? 'danger' : 'success'} icon={conflicts.length ? AlertTriangle : CheckCircle2}>
              {conflicts.length ? `${conflicts.length} timetable clash${conflicts.length > 1 ? 'es' : ''}` : 'timetable is clean'}
            </Chip>
            <Button variant="primary" icon={Layers} onClick={() => navigate('/admin/timetable')}>
              Open timetable
            </Button>
          </>
        }
      />

      {booting ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-[112px] rounded-[10px]" />
          ))}
        </div>
      ) : (
        <StaggerGrid className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {/* The directory holds the student accounts that can sign in, not a
              headcount of the school — beside 56 sections, "Students" reads as a
              contradiction, so the card is named for what it counts. */}
          <Stat
            label="Student accounts"
            value={studentDirectory.length}
            sub={`${unverified.length} still without a class`}
            tone="brand"
            icon={Users2}
            className="min-w-0"
          />
          <Stat
            label="Teaching staff"
            value={teachers.length}
            sub={`plus ${admins.length} administrators, counted apart`}
            tone="info"
            icon={Users}
          />
          <Stat
            label="Classes & sections"
            value={active.length}
            sub={`${weekly.sections.grades} grades · ${Math.max(0, sections.length - active.length)} archived`}
            tone="accent"
            icon={School}
          />
          <Stat
            label="Weekly timetable"
            value={weekly.pct === null ? '—' : `${weekly.pct}%`}
            sub={`${formatCount(weekly.assigned)} of ${formatCount(weekly.expected)} periods assigned`}
            tone={weekly.pct === null ? 'neutral' : weekly.pct >= 90 ? 'success' : 'warning'}
            icon={TrendingUp}
          />
          <Stat
            label="Needs cover today"
            value={isWorkingDay ? today.needsCover : '—'}
            sub={isWorkingDay ? `of ${formatCount(today.scheduled)} periods scheduled on ${dayName}` : `${dayName} is not a working day`}
            tone={!isWorkingDay ? 'neutral' : today.needsCover ? 'danger' : 'success'}
            icon={ArrowRightLeft}
          />
          <Stat
            label="Recorded out today"
            value={register.out}
            sub={`of ${register.registered} registered · ${register.notMarked} not marked`}
            tone={register.out ? 'warning' : 'neutral'}
            icon={UserX2}
          />
          <Stat
            label="Students without a class"
            value={unverified.length}
            sub="signed in, no class code verified"
            tone={unverified.length ? 'warning' : 'success'}
            icon={KeyRound}
          />
          <Stat
            label="Recent changes"
            value={auditRows.length}
            sub={`newest ${auditLimit || auditRows.length} rows of the audit log`}
            tone="neutral"
            icon={History}
          />
        </StaggerGrid>
      )}

      <div className="grid lg:grid-cols-[1.35fr_1fr] gap-3 items-start">
        <ChartCard
          title="Weekly activity"
          sub="Two measures that are not comparable, each on its own scale: periods placed per weekday of the working week, and privileged changes per calendar date."
          right={<Chip tone="brand">{formatCount(weekly.assigned)} periods on the board</Chip>}
          footer={`${weekly.pct ?? 0}% of the ${formatCount(weekly.expected)} periods the ${active.length} active sections run each week · changes counted ${activity.window.startLabel}–${activity.window.endLabel} (${zoneLabel(timezone)})`}
        >
          <div className="flex flex-col gap-4 min-w-0">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1.5">
                <p className="field-label mb-0">Periods placed · by weekday</p>
                <p className="meta">whole master timetable</p>
              </div>
              {booting ? <Skeleton className="h-[176px] w-full rounded-[12px]" /> : (
              <AreaLine
                xLabels={activity.bells.map((d) => d.label)}
                height={176}
                label={`Periods placed per weekday: ${activity.bells.map((d) => `${d.day} ${d.assigned} of ${d.expected}`).join(', ')}`}
                zeroHint="No periods are placed on the board yet."
                series={[
                  {
                    name: 'Periods placed',
                    values: activity.bells.map((d) => d.assigned),
                    tone: 'brand',
                    hints: activity.bells.map(
                      (d) => `${d.day}: ${d.assigned} of ${d.expected} periods placed${d.pct === null ? '' : ` (${d.pct}%)`}`,
                    ),
                  },
                ]}
              />
              )}
            </div>

            <div className="pt-3.5 border-t border-[color:var(--color-line-soft)] min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
                <p className="field-label mb-0">Privileged changes · by date</p>
                <p className="meta">
                  {activity.window.startLabel} – {activity.window.endLabel} · {zoneLabel(timezone)}
                </p>
              </div>
              {booting ? (
                <Skeleton className="h-[104px] w-full rounded-[12px]" />
              ) : activity.changesInWindow ? (
                <BarChart
                  height={104}
                  unit="changes"
                  label={`Privileged changes recorded per day, ${activity.window.startLabel} to ${activity.window.endLabel}`}
                  data={activity.changes.map((c) => ({
                    label: c.shortLabel,
                    value: c.value,
                    tone: c.value ? 'accent' : 'neutral',
                    hint: `${c.label}: ${c.value} change${c.value === 1 ? '' : 's'} logged`,
                  }))}
                />
              ) : (
                <p className="text-sm t3 py-1.5 leading-relaxed">
                  No privileged change was recorded in these {activity.window.days} days
                  {activity.auditRows
                    ? ` — the ${activity.auditRows} loaded rows${activity.auditTruncated ? ' (the newest the log holds)' : ''} run from ${formatKey(dateKeyInZone(activity.oldestAt, timezone), { day: '2-digit', month: 'short', year: 'numeric' })} to ${formatKey(dateKeyInZone(activity.newestAt, timezone), { day: '2-digit', month: 'short', year: 'numeric' })}`
                    : ' and the audit log is empty'}
                  .
                </p>
              )}
            </div>
          </div>
        </ChartCard>

        <Card className="p-0">
          <CardHead
            title="Weekly timetable completion"
            sub="The whole working week, measured against every period the active sections are timetabled to sit."
            icon={Layers}
            right={<Chip tone={weekly.pct === null ? 'neutral' : weekly.pct >= 90 ? 'success' : 'warning'}>{weekly.pct === null ? 'no data' : `${weekly.pct}%`}</Chip>}
          />
          <div className="px-4 pb-4 flex flex-col gap-4">
            {booting ? <Skeleton className="h-[46px] w-full rounded-[10px]" /> : (
            <ProgressBar
              value={weekly.assigned}
              max={weekly.expected}
              tone={weekly.pct === null ? 'neutral' : weekly.pct >= 90 ? 'success' : 'warning'}
              label="Periods assigned"
              sub={`${formatCount(weekly.unassigned)} of ${formatCount(weekly.expected)} still open across ${DAYS.length} working days`}
              height={10}
            />
            )}
            <ul className="flex flex-col gap-2 m-0 p-0 list-none text-sm">
              <CoverageRow label="Active sections" value={active.length} tone="info" />
              <CoverageRow label="Sections fully timetabled" value={weekly.sections.complete} tone="success" />
              <CoverageRow label="Sections with open periods" value={weekly.sections.incomplete} tone={weekly.sections.incomplete ? 'warning' : 'neutral'} />
              <CoverageRow label="Sections with no timetable" value={weekly.sections.empty.length} tone={weekly.sections.empty.length ? 'danger' : 'neutral'} />
              <CoverageRow label={`Staff on the board · of ${staff.registered}`} value={staff.onBoard} tone="brand" />
            </ul>
            {weekly.reconciles ? (
              <p className="meta leading-relaxed">
                {weekly.denominator}. {formatCount(weekly.assigned)} assigned + {formatCount(weekly.unassigned)} open = {formatCount(weekly.expected)}
                {weekly.excludedTotal ? ` · ${weekly.excludedTotal} timetable row${weekly.excludedTotal > 1 ? 's' : ''} excluded (${excludedNote(weekly.excluded)})` : ''}.
              </p>
            ) : (
              <Alert tone="danger" title="These figures do not reconcile" icon={ShieldAlert}>
                {formatCount(weekly.assigned)} assigned + {formatCount(weekly.unassigned)} open does not equal the {formatCount(weekly.expected)} periods expected. Nothing has been hidden — the board should be checked before this number is quoted.
              </Alert>
            )}
          </div>
        </Card>
      </div>

      <div className="grid lg:grid-cols-[1.35fr_1fr] gap-3 items-start">
        <Card className="p-0">
          <CardHead
            title={`Today · ${dayName} ${formatKey(todayKey)}`}
            sub={
              !isWorkingDay
                ? `Not one of the school's ${DAYS.length} working days, so no period is scheduled.`
                : `${formatCount(today.covered)} of ${formatCount(today.scheduled)} scheduled periods covered${liveBell ? ` · ${liveLabel} is running now` : ' · between bells'}.`
            }
            icon={Clock}
            right={
              <Chip tone={!isWorkingDay ? 'neutral' : livePeriod >= 0 ? 'accent' : 'neutral'} dot>
                {!isWorkingDay ? 'non-working day' : livePeriod >= 0 ? 'in progress' : 'no period running'}
              </Chip>
            }
          />
          <div className="px-4 pb-4">
            {booting ? (
              <Skeleton className="h-40 w-full rounded-[12px]" />
            ) : !isWorkingDay ? (
              <EmptyState
                icon={CalendarX2}
                title={`No periods run on ${dayName}`}
                hint={`The school works ${DAYS.join(', ')}. ${nextWorking.dayName} holds ${nextWorking.assigned} scheduled period${nextWorking.assigned === 1 ? '' : 's'} on the board.`}
                action={
                  <Button size="sm" variant="quiet" tone="brand" iconRight={ArrowRight} onClick={() => navigate('/admin/timetable')}>
                    View the week
                  </Button>
                }
              />
            ) : !today.scheduled ? (
              <EmptyState
                icon={CalendarClock}
                title="Nothing scheduled today"
                hint={`${dayName} is a working day but no period is on the board for it — either the school is open without classes or the timetable has not been built for this day yet.`}
                action={
                  <Button size="sm" variant="quiet" tone="brand" iconRight={ArrowRight} onClick={() => navigate('/admin/timetable')}>
                    Build the timetable
                  </Button>
                }
              />
            ) : (
              <TodayPreview
                coverage={today}
                livePeriod={livePeriod}
                outIds={outIds}
                dayName={dayName}
                onOpenFull={() => navigate('/admin/timetable')}
              />
            )}
          </div>
        </Card>

        <div className="flex flex-col gap-3 min-w-0">
          <Card className="p-0">
            <CardHead
              title="Teacher attendance"
              sub={`${registerHeadline(register)} · ${formatKey(todayKey, { weekday: 'short', day: '2-digit', month: 'short' })}`}
              icon={UserCheck}
              right={
                <Chip tone={register.hasAnyRecord ? 'brand' : 'warning'} dot>
                  {register.hasAnyRecord ? `${register.recorded} recorded` : 'not recorded'}
                </Chip>
              }
            />
            <div className="px-4 pb-4">
              {booting ? (
                <Skeleton className="h-[140px] w-full rounded-[12px]" />
              ) : register.hasAnyRecord ? (
                <DonutChart
                  size={140}
                  centerLabel="of staff with a record today"
                  centerValue={`${register.recorded}/${register.registered}`}
                  emptyHint="No attendance record exists for today."
                  data={registerSlices(register)}
                />
              ) : (
                <Alert tone="warning" title="Attendance not recorded" icon={CircleDashed}>
                  No attendance record exists for any of the {register.registered} registered teachers on {dayName}. Nobody is counted present, because the school has not said so.
                </Alert>
              )}

              {register.outRows.length ? (
                <ul className="flex flex-col gap-1.5 m-0 mt-3 p-0 list-none">
                  {register.outRows.slice(0, 4).map((row) => (
                    <li key={row.id} className="flex items-center gap-2.5 min-w-0">
                      <Avatar name={row.name} size="sm" tone={STATE_META[row.state].tone} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-semibold t1 truncate">{row.name}</span>
                        <span className="block meta truncate">
                          {row.reason || (row.state === ATTENDANCE.ON_LEAVE ? 'Leave recorded' : 'Marked absent')} · {row.periodsToday ?? 0} period
                          {row.periodsToday === 1 ? '' : 's'} today
                        </span>
                      </span>
                      <Chip tone={STATE_META[row.state].tone} className="shrink-0">
                        {STATE_META[row.state].label}
                      </Chip>
                    </li>
                  ))}
                  {register.outRows.length > 4 ? (
                    <li className="meta">and {register.outRows.length - 4} more on the register</li>
                  ) : null}
                </ul>
              ) : null}

              <p className="meta mt-3 leading-relaxed">
                Counted from {register.sources.absenceRecords} absence record{register.sources.absenceRecords === 1 ? '' : 's'} filed for {formatKey(todayKey)}
                {register.sources.attendanceRecords ? ` and ${register.sources.attendanceRecords} attendance record${register.sources.attendanceRecords === 1 ? '' : 's'}` : ''}. The
                register records absences only — this data model has no present or late marker — so the {register.notMarked} staff with no record are reported as
                {` `}not marked, never as present{rates.recordedPct === null ? '' : `. ${rates.recordedPct}% of the ${register.registered} registered staff have a record today`}
                {register.supportsLate ? '' : ', and lateness cannot be reported at all'}.
              </p>
              <Button
                size="sm"
                variant="quiet"
                tone="brand"
                className="mt-2.5"
                iconRight={ArrowRight}
                onClick={() => navigate('/admin/substitutes')}
              >
                Open the staff register
              </Button>
            </div>
          </Card>

          <Card className="p-0">
            <CardHead
              title="Upcoming calendar"
              sub="Next entries from the academic calendar, dated in the school's own timezone."
              icon={CalendarDays}
              right={
                <Button size="sm" variant="ghost" iconRight={ArrowRight} onClick={() => navigate('/admin/calendar')}>
                  Calendar
                </Button>
              }
            />
            <div className="px-4 pb-4">
              {booting ? (
                <Skeleton className="h-24 w-full rounded-[12px]" />
              ) : upcoming.length ? (
                <ul className="flex flex-col gap-1.5 m-0 p-0 list-none">
                  {upcoming.map((e) => (
                    <li key={`${e.id}-${e.date}`} className="flex items-center gap-2.5 px-1.5 py-1.5 min-w-0">
                      <span className="chip shrink-0" data-tone={kindMeta(e.kind).tone} title={`${kindMeta(e.kind).label} · ${e.date}${e.endsOn ? ` to ${e.endsOn}` : ''}`}>
                        {formatKey(e.date)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold t1 truncate">{e.title}</span>
                        <span className="block meta truncate">
                          {kindMeta(e.kind).label}
                          {e.endsOn ? ` · until ${formatKey(e.endsOn)}` : ''}
                          {e.ongoing ? ' · in progress' : e.daysAway === 0 ? ' · today' : e.daysAway === 1 ? ' · tomorrow' : ` · in ${e.daysAway} days`}
                          {e.note ? ` — ${e.note}` : ''}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="px-1.5 py-2">
                  <p className="text-sm t2">Nothing ahead on the academic calendar.</p>
                  <p className="meta mt-1 leading-relaxed">
                    {calendarTotals.total
                      ? `${calendarTotals.total} entr${calendarTotals.total === 1 ? 'y' : 'ies'} on record, all of them in the past — the most recent ended before ${formatKey(todayKey)}.`
                      : 'The calendar holds no entries yet.'}{' '}
                    Add holidays, exams and events so every portal can see them.
                  </p>
                  <Button size="sm" variant="quiet" tone="brand" className="mt-2" iconRight={ArrowRight} onClick={() => navigate('/admin/calendar')}>
                    Open the calendar
                  </Button>
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>

      <div className="grid lg:grid-cols-[1fr_1.35fr] gap-3 items-start">
        <Card className="p-0">
          <CardHead
            title="Alerts"
            sub="Open items only, each counted from the records behind it — resolving one removes it here."
            icon={AlertTriangle}
            right={<Chip tone={alerts.length ? 'danger' : 'success'}>{alerts.length ? `${alerts.length} open` : 'all clear'}</Chip>}
          />
          <div className="px-4 pb-4 flex flex-col gap-2">
            {booting ? (
              <Skeleton className="h-32 w-full rounded-[12px]" />
            ) : alerts.length ? (
              alerts.map((a) => (
                <Alert
                  key={a.id}
                  tone={a.tone}
                  title={a.title}
                  icon={a.icon}
                  action={
                    a.to ? (
                      <Button size="sm" variant="quiet" tone={a.tone} iconRight={ArrowRight} onClick={() => navigate(a.to)}>
                        {a.cta}
                      </Button>
                    ) : null
                  }
                >
                  {a.detail}
                  {a.items?.length ? (
                    <ul className="m-0 mt-1.5 list-none p-0 space-y-1.5">
                      {a.items.map((it, i) => (
                        <li key={i} className="flex items-center gap-2 text-sm min-w-0">
                          <span className="chip shrink-0" data-tone={a.tone}>
                            {it.chip}
                          </span>
                          <span className="truncate">{it.text}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </Alert>
              ))
            ) : (
              <Alert tone="success" title="Nothing needs a decision" icon={CheckCircle2}>
                Checked just now: {conflicts.length ? '' : 'no teacher or room is double-booked anywhere on the timetable, '}
                {today.needsCover ? '' : `every one of today's ${today.scheduled} scheduled periods has cover, `}
                {weekly.sections.empty.length ? '' : `all ${active.length} active sections have a timetable, `}
                {noMentor ? '' : 'every section has a class teacher, '}
                and {unverified.length ? '' : 'every student account is seated in a class.'}
              </Alert>
            )}
          </div>
        </Card>

        <Card className="p-0">
          <CardHead
            title="Recent activity"
            sub={`The newest ${auditLimit || (audit || []).length} rows of the audit log, timed in ${timezone.replace(/_/g, ' ')}.`}
            icon={Activity}
            right={
              <Button size="sm" variant="ghost" iconRight={ArrowRight} onClick={() => navigate('/admin/activity')}>
                Full log
              </Button>
            }
          />
          <div className="px-4 pb-4">
            {booting ? (
              <Skeleton className="h-40 w-full rounded-[12px]" />
            ) : auditRows.length ? (
              <>
                <ul className="flex flex-col gap-1 m-0 p-0 list-none">
                  {auditRows.slice(0, 7).map((a) => (
                    <li key={a.id} className="flex items-start gap-2.5 text-sm min-w-0 py-1" title={a.full}>
                      <span className="num text-2xs t3 w-[58px] shrink-0 tabular-nums">{a.when}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-semibold t1 truncate">
                          {a.action}
                          <span className="t3 font-medium"> · {a.actor}</span>
                        </span>
                        <span className="block meta truncate">
                          {a.clock} · {a.role}
                          {a.target ? ` · ${a.target}` : ''}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="meta mt-2 leading-relaxed">
                  {auditRows.length} row{auditRows.length === 1 ? '' : 's'} shown of {(audit || []).length} loaded
                  {activity.auditTruncated ? ` — the feed is capped at the newest ${auditLimit} entries` : ''}
                  {activity.changesOutsideWindow
                    ? ` · ${activity.changesOutsideWindow} of them older than the ${activity.window.days}-day window the activity chart counts`
                    : ''}
                  . The
                  full trail, with actors and details, is on the activity log.
                </p>
              </>
            ) : (
              <EmptyState
                icon={History}
                title="Nothing recorded yet"
                hint="The audit trail starts with the first privileged change — issuing a class code, importing a directory, saving a timetable row or marking the register."
                className="py-8"
                action={
                  <Button size="sm" variant="quiet" tone="brand" iconRight={ArrowRight} onClick={() => navigate('/admin/activity')}>
                    Open the activity log
                  </Button>
                }
              />
            )}
          </div>
        </Card>
      </div>

      <Card className="p-0">
        <CardHead title="Quick actions" sub="Jump straight to the desk that handles it." icon={Sparkles} />
        <div className="px-4 pb-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
          <QuickAction icon={Layers} title="Build timetable" sub={`${formatCount(weekly.unassigned)} periods open`} onClick={() => navigate('/admin/timetable')} />
          <QuickAction icon={ArrowRightLeft} title="Substitute desk" sub={`${today.needsCover} need cover today`} onClick={() => navigate('/admin/substitutes')} />
          <QuickAction icon={TrendingUp} title="Workload analytics" sub={`${staff.onBoard} of ${staff.registered} staff on the board`} onClick={() => navigate('/admin/workload')} />
          <QuickAction icon={KeyRound} title="Class codes" sub={`${activeCodes} active`} onClick={() => navigate('/admin/codes')} />
          <QuickAction icon={Users2} title="Student directory" sub={`${unverified.length} without a class`} onClick={() => navigate('/admin/students')} />
          <QuickAction icon={Printer} title="Print reports" sub="A4 timetable sheets" onClick={() => navigate('/admin/reports')} />
          <QuickAction icon={Building2} title="Sections" sub={`${active.length} running`} onClick={() => navigate('/admin/sections')} />
          <QuickAction icon={SettingsIcon} title="School settings" sub="Days & timings" onClick={() => navigate('/admin/settings')} />
        </div>
      </Card>
    </div>
  )
}

/**
 * A dashboard preview, not the timetable. The school runs several hundred periods
 * a day, so the panel leads with the bell that is running, then anything needing a
 * decision, then the rest of the day in time order — and it says how much of the
 * day that is. Nothing is filtered away: every scheduled period appears once the
 * list is widened, and the full board is one click away.
 */
function TodayPreview({ coverage, livePeriod, outIds, dayName, onOpenFull }) {
  const [expanded, setExpanded] = useState(false)
  const PREVIEW = 6

  const { ordered, running, problems } = useMemo(
    () => prioritiseToday(coverage.rows, { livePeriod, outIds }),
    [coverage.rows, livePeriod, outIds],
  )

  const shown = expanded ? ordered : ordered.slice(0, PREVIEW)
  const remaining = Math.max(0, ordered.length - PREVIEW)

  return (
    <div className="min-w-0">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
        {[
          ['Periods scheduled', coverage.scheduled, 'brand', `of ${formatCount(coverage.expectedToday)} the sections sit on ${dayName}`],
          ['Classes running', coverage.classesRunning, 'sage', `${coverage.gradesRunning} grades · ${coverage.teachersTeaching} staff teaching`],
          ['Covered', coverage.covered, 'success', `${coverage.coveredBySubstitute} held by a substitute`],
          ['Needing cover', coverage.needsCover, coverage.needsCover ? 'danger' : 'neutral', `${coverage.uncovered} held by staff out · ${coverage.unstaffed} with no teacher`],
        ].map(([label, value, tone, hint]) => (
          <div key={label} data-tone={tone} className="card-flat px-3 py-2 min-w-0" title={hint}>
            <p className="meta truncate">{label}</p>
            <p className="num text-md font-extrabold t1 leading-tight">{formatCount(value)}</p>
            <p className="meta truncate hidden sm:block">{hint}</p>
          </div>
        ))}
      </div>

      <p className="meta mb-2.5 leading-relaxed">
        Coverage counts only the {formatCount(coverage.scheduled)} periods scheduled on {dayName}
        {coverage.unassignedToday
          ? ` — ${formatCount(coverage.unassignedToday)} of the ${formatCount(coverage.expectedToday)} those sections would sit are not on the board yet`
          : `, out of the ${formatCount(coverage.expectedToday)} those sections sit on a full day`}
        . Weekly completion above counts every period of the whole working week: the two percentages answer different questions and are never interchangeable.
      </p>

      <ul className="flex flex-col gap-1 m-0 p-0 list-none">
        {shown.map((s) => (
          <TodayRow key={s.id} slot={s} livePeriod={livePeriod} outIds={outIds} />
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-2 mt-3">
        <p className="meta min-w-0">
          Showing {formatCount(shown.length)} of {formatCount(ordered.length)} periods
          {!expanded && running.length ? ` — the running bell first, then ${problems.length} more needing cover, then the day in time order` : ''}
        </p>
        {remaining ? (
          <Button size="sm" variant="ghost" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded} className="ml-auto">
            {expanded ? 'Show less' : `Show all ${formatCount(ordered.length)}`}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="quiet"
          tone="brand"
          className={remaining ? '' : 'ml-auto'}
          iconRight={ArrowRight}
          onClick={onOpenFull}
        >
          View full timetable
        </Button>
      </div>
    </div>
  )
}

/** One row of the day. Memoised so widening a 400-period day stays smooth. */
const TodayRow = memo(function TodayRow({ slot, livePeriod, outIds }) {
  const isNow = Number(slot.period) === Number(livePeriod)
  const subbed = Boolean(slot.is_substitution)
  const teacherId = String(slot.teacher_id ?? '')
  const out = Boolean(teacherId) && outIds.has(teacherId)
  const periods = periodsFor(slot.class_section)
  return (
    <li
      className={cx(
        'flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] min-w-0',
        isNow ? 'well' : 'hover:bg-[color:var(--hovered)] transition-colors',
      )}
    >
      <span className="num text-2xs t3 w-[46px] shrink-0 tabular-nums" title={`${periodAt(Number(slot.period), periods).label} · ${periodAt(Number(slot.period), periods).start}–${periodAt(Number(slot.period), periods).end}`}>
        {periodAt(Number(slot.period), periods).start}
      </span>
      <span className="text-xs font-semibold t1 w-[86px] shrink-0 truncate" title={slot.class_section}>
        {slot.class_section}
      </span>
      <span className="text-sm t2 truncate flex-1 min-w-0">
        {slot.subject} · {subbed ? slot.substitute_teacher_name : slot.teacher_name || 'no teacher assigned'}
      </span>
      <span className="num text-2xs t3 shrink-0 hidden sm:inline">{roomShort(slot.room)}</span>
      {subbed ? (
        <Chip tone="accent" className="shrink-0">
          covered
        </Chip>
      ) : out ? (
        <Chip tone="danger" className="shrink-0">
          uncovered
        </Chip>
      ) : !teacherId ? (
        <Chip tone="warning" className="shrink-0">
          unstaffed
        </Chip>
      ) : null}
    </li>
  )
})

/** Why rows were left out of the completion count, in plain words. */
function excludedNote(excluded = {}) {
  const parts = []
  if (excluded.inactiveOrUnknownSection) parts.push(`${excluded.inactiveOrUnknownSection} for an archived or unknown section`)
  if (excluded.nonWorkingDay) parts.push(`${excluded.nonWorkingDay} on a non-working day`)
  if (excluded.outsideBellSchedule) parts.push(`${excluded.outsideBellSchedule} outside the section's bell schedule`)
  if (excluded.duplicateCell) parts.push(`${excluded.duplicateCell} duplicate`)
  return parts.join(', ') || 'none'
}

function CoverageRow({ label, value, tone }) {
  return (
    <li className="flex items-center justify-between gap-3 min-w-0">
      <span className="text-sm t2 truncate">{label}</span>
      <Chip tone={value ? tone : 'neutral'}>{value}</Chip>
    </li>
  )
}

function QuickAction({ icon: Icon, title, sub, onClick }) {
  return (
    <button type="button" onClick={onClick} className="card card-raise text-left p-3.5 flex items-center gap-3 min-w-0">
      <span className="avatar avatar-sm shrink-0" data-tone="brand" aria-hidden>
        <Icon size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold t1 truncate">{title}</span>
        <span className="block meta truncate">{sub}</span>
      </span>
      <ArrowRight size={15} className="t3 shrink-0" aria-hidden />
    </button>
  )
}

/* ---------------------------------------------------------------- timetable -- */

const VIEWS = [
  { id: 'class', label: 'Class', icon: Building2 },
  { id: 'teacher', label: 'Teacher', icon: Users },
  { id: 'room', label: 'Room', icon: ScanLine },
]

export function AdminTimetable() {
  const { slots, teachers, sections, settings, conflicts, reload, loading, classSections, rooms, pushToast, holidays } = useTabProps()
  const { now, todayName, todayKey } = useApp()
  const [params] = useSearchParams()
  /* A figure on another page can name the teacher it came from, so the reader
     lands on that teacher's own week rather than on the first class in the list
     and has to find them again. The board still validates the answer below: an
     unknown mode falls back to the class reading, an unknown name to the first
     entry of whichever list is in play. */
  const asked = params.get('mode')
  const askedValue = params.get('value')
  const [mode, setMode] = useState(VIEWS.some((v) => v.id === asked) ? asked : 'class')
  const [value, setValue] = useState(
    asked === 'teacher'
      ? (teachers.find((t) => String(t.id) === String(askedValue))?.id ?? classSections[0] ?? '')
      : (askedValue || classSections[0] || ''),
  )
  const [target, setTarget] = useState(null)
  const [chooser, setChooser] = useState(null)
  /* A period the reader has asked to move, and nothing written yet. A drag is the
     quickest way to move a lesson and the easiest way to move it by accident, so
     it always ends here first: one line saying what will move and where, and the
     reason it cannot if it cannot. */
  const [move, setMove] = useState(null)
  const [moveBusy, setMoveBusy] = useState(false)

  const livePeriod = currentPeriodIndex(now)

  const options = mode === 'class' ? classSections : mode === 'teacher' ? teachers : rooms
  const activeValue =
    mode === 'teacher'
      ? (teachers.find((t) => String(t.id) === String(value))?.id ?? teachers[0]?.id ?? '')
      : options.includes(value)
        ? value
        : options[0] ?? ''

  const pickerOptions = useMemo(() => {
    if (mode === 'teacher')
      return teachers.map((t) => ({ value: String(t.id), label: t.full_name, hint: [t.subject, ...(t.extra || [])].join(' · ') }))
    if (mode === 'room')
      return rooms.map((r) => ({ value: r, label: r, hint: /lab|library|hall|studio/i.test(r) ? 'practical room' : 'class room' }))
    return classSections.map((name) => {
      const s = sections.find((x) => x.name === name)
      return { value: name, label: name, hint: s ? s.default_room : '' }
    })
  }, [mode, teachers, rooms, classSections, sections])

  const editorClass = target?.slot?.class_section || (mode === 'class' ? activeValue : '')
  const editorSection = sections.find((s) => s.name === editorClass)
  // A class only ever needs the subjects it actually teaches; until a syllabus is
  // published for it, the whole-school list keeps the editor usable.
  const subjectOptions = useMemo(() => {
    const plan = editorSection?.curriculum
    const owned = plan ? Object.entries(plan).sort((a, b) => b[1] - a[1]).map(([s]) => s) : []
    return owned.length ? [...new Set([...owned, ...allSubjects])] : allSubjects
  }, [editorSection])

  const filtered = useMemo(() => {
    if (mode === 'class') return slots.filter((s) => s.class_section === activeValue)
    if (mode === 'teacher') return slots.filter((s) => String(s.teacher_id) === String(activeValue))
    return slots.filter((s) => s.room === activeValue)
  }, [slots, mode, activeValue])

  const boardPeriods = mode === 'class' ? periodsFor(activeValue) : periodRows(classSections)
  /* The live rail is handed the day plan instead of working one out from the
     weekday: a published holiday or a weekly off is a closed day, not a day
     whose first bell has not rung yet. */
  const railPlan = useMemo(
    () =>
      dayPlan({
        now,
        rows: rowsForSections(mode === 'class' && activeValue ? [activeValue] : []),
        holidays,
        todayKey,
        timezone: settings?.timezone,
      }),
    [now, mode, activeValue, holidays, todayKey, settings?.timezone],
  )
  const capacity = weekCapacity(boardPeriods)
  const label = mode === 'teacher' ? teachers.find((t) => String(t.id) === String(activeValue))?.full_name : String(activeValue)
  const legendSubjects = useMemo(() => [...new Set(filtered.map((s) => s.subject))].filter(Boolean).sort(), [filtered])

  const onCell = ({ day, period, slot }) => {
    if (slot) return setTarget({ day, period, slot })
    if (mode === 'class') return setTarget({ day, period, slot: null })
    setChooser({ day, period }) // teacher / room views must still learn which class this is
  }

  /**
   * Whether the whole school can take this period in that cell.
   *
   * The same engine the editor runs before it will save, so a move cannot land
   * something a click-through edit would have refused: the teacher's other
   * classes, the room's other bookings, and a day that would leave one teacher
   * with more than seven periods. It runs while the card is in the air, which is
   * why it only ever sees one candidate — the board asks again when the cell
   * under the pointer changes, and not on every pointer event.
   */
  const canDrop = useCallback(
    ({ slot, to }) => {
      const verdict = checkSlot(slots.filter((s) => String(s.id) !== String(slot.id)), { ...slot, day: to.day, period: to.period }, teachers, {
        maxPeriodsPerDay: 7,
      })
      if (verdict.ok) return { ok: true }
      return { ok: false, reason: verdict.conflicts[0]?.message || 'That cell is not free.' }
    },
    [slots, teachers],
  )

  const blocked = useCallback(
    ({ slot, to, reason }) =>
      pushToast({
        tone: 'danger',
        title: to ? `${slot.subject} stays where it is` : 'There is no cell that way',
        message: reason || 'That cell cannot take this period.',
      }),
    [pushToast],
  )

  const doMove = async () => {
    if (!move) return
    setMoveBusy(true)
    try {
      const row = await db.moveSlot(move.slot, move.to)
      await reload()
      pushToast({
        tone: 'success',
        title: 'Period moved',
        message: `${row.subject} · ${move.from.day} P${normPeriod(move.from.period)} → ${row.day} P${normPeriod(row.period)} for ${row.class_section}`,
      })
      setMove(null)
    } catch (err) {
      /* The browser checked this before offering it, and Postgres checks it again:
         two offices can be editing the same board. The write is refused, the card
         is still where it was, and the reason is the database's own. */
      pushToast({
        tone: 'danger',
        title: 'The move was refused',
        message: err?.conflicts?.map((c) => c.message).join(' ') || err?.message || 'Nothing was changed.',
      })
      setMove(null)
    } finally {
      setMoveBusy(false)
    }
  }

  const filledPct = capacity ? Math.round((filtered.length / capacity) * 100) : 0

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <PageHeader
        eyebrow="Academic operations"
        title="Master timetable"
        sub="Click any cell to assign or edit. Before saving, the same day and period is checked across every other class — a teacher or room collision blocks the write in the browser and again in Postgres."
        actions={<Chip tone={conflicts.length ? 'danger' : 'success'} icon={conflicts.length ? AlertTriangle : CheckCircle2}>{conflicts.length ? `${conflicts.length} clash${conflicts.length > 1 ? 'es' : ''} on the board` : 'board is clean'}</Chip>}
      />

      {conflicts.length ? (
        <Alert tone="danger" title="Inherited conflicts on the whole board" icon={AlertTriangle}>
          <ul className="m-0 mt-1.5 grid sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1.5 list-none p-0">
            {conflicts.slice(0, 6).map((c, i) => (
              <li key={i} className="flex items-center gap-2 text-sm min-w-0">
                <span className="chip shrink-0" data-tone="danger">{c.day.slice(0, 3)} P{normPeriod(c.period)}</span>
                <span className="truncate">{c.who} — {c.detail}</span>
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <Card className="p-0">
        <CardHead
          title="Board"
          sub={`${mode === 'class' ? 'Class' : mode === 'teacher' ? 'Teacher' : 'Room'} reading · ${filtered.length}/${capacity} bells placed (${filledPct}%).`}
          icon={Layers}
          right={<Segmented label="Reading mode" value={mode} onChange={(id) => { setMode(id); setValue('') }} items={VIEWS} />}
        />
        <div className="px-4 pb-4 flex flex-col gap-4">
          <div className="grid lg:grid-cols-[1fr_1.1fr] gap-4 items-end">
            <Field label="Show" className="min-w-0">
              <SearchSelect
                value={String(activeValue)}
                onChange={(v) => setValue(v)}
                options={pickerOptions}
                placeholder={mode === 'teacher' ? 'Choose a teacher' : mode === 'room' ? 'Choose a room' : 'Choose a class'}
                searchPlaceholder={mode === 'teacher' ? 'Search staff by name or subject' : mode === 'room' ? 'Search rooms and labs' : 'Search a class'}
                emptyText="Nothing matches that name."
              />
            </Field>

            <BoardTools
              slots={slots}
              sections={sections}
              classSections={classSections}
              activeClass={mode === 'class' ? activeValue : ''}
              reload={reload}
              pushToast={pushToast}
              onCopied={(name) => {
                setMode('class')
                setValue(name)
              }}
            />
          </div>

          {mode === 'class' && activeValue ? (
            <DayRows
              slots={filtered}
              plan={railPlan}
              title={`Today in ${activeValue}`}
              emptyTitle={`Nothing published for ${activeValue} today`}
              emptyHint={railPlan?.holiday?.title ? `${railPlan.dayName} ${formatKey(railPlan.dateKey)} is a school holiday — ${railPlan.holiday.title}.` : 'Pick another class, or assign a period on the board below.'}
            />
          ) : null}

          <div className="min-w-0">
            <TimetableBoard
              slots={filtered}
              mode={mode === 'teacher' ? 'teacher' : 'class'}
              liveDay={todayName}
              livePeriod={livePeriod}
              onCellClick={onCell}
              editable
              showClass={mode !== 'class'}
              periods={boardPeriods}
              /* A move is only offered in the class reading. In the teacher and
                 room readings the board is one person's or one room's week drawn
                 across every class, so a cell there is not a cell this period
                 could occupy — dropping it would mean guessing a class. */
              onMoveRequest={mode === 'class' && activeValue ? ({ slot, from, to }) => setMove({ slot, from, to }) : undefined}
              onMoveBlocked={mode === 'class' ? blocked : undefined}
              canDrop={canDrop}
            />
          </div>

          <BoardLegend subjects={legendSubjects} />
        </div>
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Open cells" value={Math.max(0, capacity - filtered.length)} sub="click to assign" tone="brand" icon={Layers} />
        <Stat label="Substitutions live" value={slots.filter((s) => s.is_substitution).length} sub="across the week" tone="accent" icon={ArrowRightLeft} />
        <Stat
          label="Homework notes"
          value={slots.filter((s) => s.homework_note).length}
          sub={`${Math.round((slots.filter((s) => s.homework_note).length / Math.max(1, slots.length)) * 100)}% of slots`}
          tone="info"
          icon={BookOpenText}
        />
        <Stat label="Staff on the board" value={new Set(slots.map((s) => s.teacher_id)).size} sub={`of ${teachers.length} in directory`} tone="success" icon={Users} />
      </div>

      <SlotEditor
        open={Boolean(target)}
        onClose={() => setTarget(null)}
        target={target}
        classSection={editorClass}
        allSlots={slots}
        teachers={teachers}
        rooms={rooms}
        homeRoom={editorSection?.default_room || ''}
        subjects={subjectOptions}
        onSaved={(row) =>
          pushToast({ tone: 'success', title: target?.slot ? 'Period updated' : 'Period assigned', message: `${row.subject} · ${row.day} P${row.period} → ${row.class_section}` })
        }
        onDeleted={() => pushToast({ tone: 'warning', title: 'Period cleared', message: 'The cell is open again.' })}
      />

      <ConfirmDialog
        open={Boolean(move)}
        onClose={moveBusy ? undefined : () => setMove(null)}
        onConfirm={doMove}
        busy={moveBusy}
        tone="brand"
        confirmLabel="Move it"
        title="Move this period?"
        body={
          move ? (
            <span>
              <strong className="t1">{move.slot.subject}</strong> with {move.slot.teacher_name || 'no teacher assigned'}
              {move.slot.room ? ` in ${move.slot.room}` : ''} moves from{' '}
              <strong className="t1">
                {move.from.day} P{normPeriod(move.from.period)}
              </strong>{' '}
              to{' '}
              <strong className="t1">
                {move.to.day} P{normPeriod(move.to.period)}
              </strong>{' '}
              for {move.slot.class_section}. The teacher, the room and every other class are checked again before it is
              written, and the board will refuse it if any of them is already taken.
            </span>
          ) : null
        }
      />

      <Modal
        open={Boolean(chooser)}
        onClose={() => setChooser(null)}
        title="Which class takes this period?"
        sub={`${chooser?.day} · ${chooser ? periodAt(chooser.period, boardPeriods).label : ''} is open for ${label}. Choose the section to assign.`}
        icon={Building2}
        width="max-w-[400px]"
      >
        <div className="grid gap-1.5">
          {classSections.map((c) => (
            <button
              key={c}
              onClick={() => {
                setTarget({ day: chooser.day, period: chooser.period, slot: null })
                setChooser(null)
                setValue(c)
                setMode('class')
              }}
              className="well px-3.5 py-2.5 text-left flex items-center gap-2 hover:bg-[color:var(--well-hover)] transition-colors"
            >
              <Building2 size={14} className="t3" />
              <span className="text-sm font-semibold t1">{c}</span>
              <ArrowRight size={14} className="ml-auto t3" />
            </button>
          ))}
        </div>
      </Modal>
    </div>
  )
}

/* -------------------------------------------------------------- thin tabs --- */

export function AdminSubstitutes() {
  const p = useTabProps()
  return (
    <div className="flex flex-col gap-4 min-w-0">
      <PageHeader
        eyebrow="Academic operations"
        title="Substitute manager"
        sub="Mark a teacher absent and their periods appear here with only the staff who are genuinely free at that bell — subject matches listed first."
      />
      <SubstituteTab {...p} />
    </div>
  )
}

export function AdminWorkload() {
  const p = useTabProps()
  return (
    <div className="flex flex-col gap-4 min-w-0">
      <PageHeader
        eyebrow="Academic operations"
        title="Workload analytics"
        sub="Period load per teacher, how much of the week each room holds, and where the balance has drifted."
      />
      <Suspense
        fallback={
          <div className="flex flex-col gap-4" aria-busy="true">
            <Skeleton className="h-[76px] rounded-[10px]" />
            <div className="grid lg:grid-cols-[1.15fr_1fr] gap-3 items-start">
              <Skeleton className="h-[280px] rounded-[12px]" />
              <Skeleton className="h-[280px] rounded-[12px]" />
              <Skeleton className="h-[220px] rounded-[12px]" />
              <Skeleton className="h-[220px] rounded-[12px]" />
            </div>
          </div>
        }
      >
        <AnalyticsTab {...p} />
      </Suspense>
    </div>
  )
}

/* ----------------------------------------------------------------- reports -- */

export function AdminReports() {
  const { slots, sections, settings } = useSchoolData()
  const { pushToast } = useApp()
  const active = sections.filter((s) => s.is_active)
  const [target, setTarget] = useState(active[0]?.name || '')
  const [job, setJob] = useState(null)

  const build = (section) => ({ classSection: section, slots: slots.filter((s) => s.class_section === section), school: settings?.school_name })

  const print = () => {
    if (!target) return
    setJob(build(target))
    setTimeout(() => window.print(), 120)
    pushToast({ tone: 'success', title: 'Sent to print', message: `${target} laid out for A4 landscape.` })
  }

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <PageHeader
        eyebrow="Academic operations"
        title="Reports & printing"
        sub="One class per A4 landscape sheet. The glass and chrome drop away — what reaches the printer is ink on paper."
        actions={<Button variant="primary" icon={Printer} onClick={print} disabled={!target}>Print now</Button>}
      />

      <Card className="p-0">
        <CardHead title="Choose a class" sub="The sheet carries the school name, session, signature lines and the substitution marker." icon={Printer} />
        <div className="px-4 pb-4 flex flex-wrap gap-1.5">
          {active.map((s) => {
            const count = slots.filter((x) => x.class_section === s.name).length
            return (
              <button
                key={s.id}
                onClick={() => {
                  setTarget(s.name)
                  setJob(build(s.name))
                }}
                className={cx('seg-item', target === s.name && 'is-active')}
              >
                {s.name}
                <span className="num tabular-nums">{count}</span>
              </button>
            )
          })}
        </div>
      </Card>

      {job ? (
        <div className="overflow-x-auto scroll rounded-[10px] border border-[color:var(--color-line-soft)] bg-[color:var(--glass-2)]">
          <NoticeBoardSheet {...job} />
        </div>
      ) : (
        <Card>
          <EmptyState icon={Printer} title="Pick a class to preview" hint="The preview below is exactly what the printer receives." />
        </Card>
      )}

      <PrintLayer job={job} />
    </div>
  )
}

/* ---------------------------------------------------------------- settings -- */

export function AdminSettings() {
  const { settings, reload, sections } = useSchoolData()
  const { pushToast } = useApp()
  const [form, setForm] = useState(settings || {})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setForm(settings || {})
  }, [settings])

  const set = (patch) => setForm((f) => ({ ...f, ...patch }))

  const save = async () => {
    setBusy(true)
    try {
      await db.saveSettings(form)
      await db.applySchedule()
      await reload()
      pushToast({ tone: 'success', title: 'Settings saved', message: 'Timings now flow to every timetable screen from here, not from code.' })
    } finally {
      setBusy(false)
    }
  }

  const workingDays = form.working_days || DAYS

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <PageHeader
        eyebrow="Configuration"
        title="School settings"
        sub="Working days, bell gaps and the school's identity. The live clock reads the configured timezone, so a school in another zone behaves correctly."
        actions={<Button variant="primary" icon={Download} loading={busy} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</Button>}
      />

      <div className="grid lg:grid-cols-2 gap-3 items-start">
        <Card className="p-0">
          <CardHead title="Identity" sub="Printed on every report sheet and shown across the portal." icon={School} />
          <div className="px-4 pb-4 flex flex-col gap-3 min-w-0">
            <Field label="School name">
              <Input value={form.school_name || ''} onChange={(e) => set({ school_name: e.target.value })} placeholder="ChronoCampus Public School" />
            </Field>
            <Field label="Address">
              <Input value={form.address || ''} onChange={(e) => set({ address: e.target.value })} />
            </Field>
            <Field label="Approved email domain" hint="Supplementary only — a matching domain never replaces the directory check.">
              <Input value={form.approved_domain || ''} onChange={(e) => set({ approved_domain: e.target.value })} placeholder="school.edu.in" />
            </Field>
          </div>
        </Card>

        <Card className="p-0">
          <CardHead title="Schedule" sub="These values drive every timetable, the live rail and the print sheet." icon={CalendarClock} />
          <div className="px-4 pb-4 flex flex-col gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Timezone">
                <Input value={form.timezone || ''} onChange={(e) => set({ timezone: e.target.value })} placeholder="Asia/Kolkata" />
              </Field>
              <Field label="Email + password sign-in" hint="Off means Google only.">
                <Select value={String(Boolean(form.email_password_enabled))} onChange={(e) => set({ email_password_enabled: e.target.value === 'true' })}>
                  <option value="true">Allowed</option>
                  <option value="false">Disabled</option>
                </Select>
              </Field>
              <Field label="Break after period">
                <Input type="number" min="1" max={PERIODS.length - 1} value={form.break_after ?? 2} onChange={(e) => set({ break_after: Number(e.target.value) })} />
              </Field>
              <Field label="Lunch after period">
                <Input type="number" min="1" max={PERIODS.length - 1} value={form.lunch_after ?? 4} onChange={(e) => set({ lunch_after: Number(e.target.value) })} />
              </Field>
            </div>

            <div>
              <p className="field-label">Working days</p>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {DAYS.map((d) => {
                  const on = workingDays.includes(d)
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        set({
                          working_days: on
                            ? workingDays.filter((x) => x !== d)
                            : [...workingDays, d].sort((a, b) => DAYS.indexOf(a) - DAYS.indexOf(b)),
                        })
                      }
                      className={cx('seg-item', on && 'is-active')}
                    >
                      {d.slice(0, 3)}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="well px-4 py-3 text-sm t2 leading-relaxed flex flex-wrap items-center gap-x-5 gap-y-1.5">
              <span className="flex items-center gap-1.5"><Sun size={13} className="t3" /> {PERIODS.length} periods</span>
              <span className="flex items-center gap-1.5"><Clock size={13} className="t3" /> {weekCapacity()} slots per class per week</span>
              <span className="flex items-center gap-1.5"><CalendarDays size={13} className="t3" /> {workingDays.length} working days</span>
              <span className="flex items-center gap-1.5"><Building2 size={13} className="t3" /> {sections.filter((s) => s.is_active).length} active sections</span>
            </div>
          </div>
        </Card>
      </div>
    </div>
  )
}

/* --------------------------------------------------------------------- bits -- */

