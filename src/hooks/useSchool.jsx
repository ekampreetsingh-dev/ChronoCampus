import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { db } from '../lib/supabase'
import { pitchStore } from '../lib/pitchStore'
import { useApp } from '../context/AppContext'
import { DAYS, PERIODS } from '../lib/bellSchedule'
import { auditConflicts } from '../lib/conflicts'
import { dateKeyOf } from '../lib/schoolTime'

const SchoolContext = createContext(null)

/**
 * The shared load caps the audit trail so the dashboard stays light; the
 * activity-log page asks for the deep history itself. The cap is exported so a
 * card can say "the newest 30 rows" instead of implying that is everything.
 */
export const AUDIT_PREVIEW_LIMIT = 30

/** Shares one load of the whole school across the admin section. */
export function SchoolProvider({ children }) {
  const school = useSchool({ withStudents: true })
  return <SchoolContext.Provider value={school}>{children}</SchoolContext.Provider>
}

/* Outside the admin section there is no provider, so the shell's search palette
   used to start a second load of the whole school — student directory included —
   for a teacher or a student who may see neither. Without `withStudents` the
   fallback loads only what the signed-in role is allowed to read. */
export const useSchoolData = () => useContext(SchoolContext) || useSchool()

/** Loads everything a portal needs, and stays live with the demo store. */
export function useSchool({ withStudents = false } = {}) {
  const { demoOn, pushToast, profile, now } = useApp()
  /* The day this school is on. The app clock is already the school's own wall
     time — and in pitch mode the simulated school day — so its fields, not a
     UTC slice of the browser's clock, are the date the attendance register and
     today's timetable describe. */
  const todayKey = dateKeyOf(now || new Date())
  const [data, setData] = useState({
    slots: [],
    teachers: [],
    admins: [],
    studentDirectory: [],
    sections: [],
    sessions: [],
    codes: [],
    absences: [],
    enrollments: [],
    schedules: [],
    substitutions: [],
    holidays: [],
    audit: [],
    settings: null,
  })
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    try {
      /* Several demo reads are synchronous snapshots of the store, so the seed
         has to exist before the first of them runs — otherwise a cold load with
         no cached seed reads an empty school and never asks again. */
      await db.ready()
      const role = profile?.role || null
      const isAdmin = role === 'admin'
      const isTeacher = role === 'teacher'
      /* One load per role, and each role asks only for what it may see. A teacher
         reads their own periods and the covers assigned to them; the staff
         directory, the class access codes and the whole-school absence register
         are the office's, and the demo store used to hand all three to any
         signed-in teacher because nothing asked. Bell schedules, sections,
         settings and holidays are structural: everyone needs them to read a
         timetable correctly. */
      const [slots, teachers, admins, sections, sessions, codes, absences, settings, schedules, holidays] = await Promise.all([
        isTeacher ? db.mySlots(profile) : db.listSlots(),
        isAdmin || role === 'student' ? db.teachers() : Promise.resolve([]),
        isAdmin ? db.listAdmins() : Promise.resolve([]),
        db.listSections(true),
        isAdmin ? db.listSessions() : Promise.resolve([]),
        isAdmin ? db.listClassCodes() : Promise.resolve([]),
        isAdmin ? db.listAbsences(todayKey) : Promise.resolve([]),
        db.getSettings(),
        db.listSchedules(),
        db.listHolidays(),
      ])
      const [studentDirectory, audit, enrollments, substitutions] = await Promise.all([
        isAdmin ? db.listStudentDirectory() : Promise.resolve([]),
        isAdmin ? db.listAudit(AUDIT_PREVIEW_LIMIT) : Promise.resolve([]),
        role === 'student' ? db.listEnrollments(profile.id) : Promise.resolve([]),
        isTeacher ? db.listSubstitutions({ substituteId: profile?.id }) : Promise.resolve([]),
      ])
      setData({ slots, teachers, admins, studentDirectory, sections, sessions, codes, absences, settings, schedules, substitutions, holidays, audit, enrollments })
    } catch (err) {
      pushToast({ tone: 'error', title: 'Could not read school data', message: err.message })
    } finally {
      setLoading(false)
    }
    // `profile` is read whole by `db.mySlots`, so the fields that decide what it
    // returns are the dependencies: a new object with the same identity must not
    // start another load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pushToast, withStudents, demoOn, profile?.id, profile?.role, profile?.full_name, todayKey])

  useEffect(() => {
    reload()
  }, [reload, demoOn])

  useEffect(() => {
    if (!demoOn) return
    return pitchStore.subscribe(() => reload())
  }, [demoOn, reload])

  const subjects = useMemo(() => {
    const fromStaff = teachers2Subjects(data.teachers)
    const fromBoard = data.slots.map((s) => s.subject)
    return [...new Set([...fromStaff, ...fromBoard])].filter(Boolean).sort()
  }, [data.teachers, data.slots])

  const conflicts = useMemo(() => auditConflicts(data.slots), [data.slots])

  const activeSession = data.sessions.find((s) => s.is_active) || null

  return {
    ...data,
    subjects,
    conflicts,
    activeSession,
    loading,
    reload,
    todayKey,
    auditLimit: AUDIT_PREVIEW_LIMIT,
    weekCapacity: DAYS.length * PERIODS.length,
  }
}

const teachers2Subjects = (teachers = []) => teachers.flatMap((t) => [t.subject, ...(t.extra || [])])

/** The student's own timetable, scoped to their verified section. */
export function useMyClass() {
  const { profile, demoOn } = useApp()
  const [slots, setSlots] = useState([])
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    if (!profile?.class_section) {
      setSlots([])
      setLoading(false)
      return
    }
    setSlots(await db.listSlots({ class_section: profile.class_section }))
    setLoading(false)
  }, [profile?.class_section])

  useEffect(() => {
    reload()
  }, [reload, demoOn])

  useEffect(() => {
    if (!demoOn) return
    return pitchStore.subscribe(() => reload())
  }, [demoOn, reload])

  return { slots, loading, reload }
}
