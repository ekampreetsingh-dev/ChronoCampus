import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { db, ENABLE_PITCH_MODE, isSupabaseConfigured } from '../lib/supabase'
import { DAYS, dayIndex, isSchoolDay, nowInTimezone, periodsFor, toMinutes } from '../lib/bellSchedule'
import { WEEKDAY_NAMES, dateKeyOf, schoolDayFrom } from '../lib/schoolTime'
import { holidayOn } from '../lib/calendar'
import { applyTheme, storedTheme, THEME_KEY } from '../lib/theme'
import { nextSchoolDayKey } from '../lib/schoolClock'

const AppContext = createContext(null)

const SIM_MINUTES_PER_SECOND = 0.5 // a full school day plays out in ~15 real minutes
const REVALIDATE_EVERY_MS = 5 * 60 * 1000

const DEMO_EMAILS = {
  admin: 'principal@chronocampus.edu.in',
  teacher: 'neelam.kaur@chronocampus.edu.in',
  student: 'gurpreet.sandhu@student.chronocampus.edu.in',
}

/**
 * The first day the school actually runs on or after `at` — a configured weekday
 * that is not a holiday. Both the demo clock and the demo register start from
 * this, so a demo opened on a Sunday or on Christmas does not present a day on
 * which no period can possibly run.
 */
export function firstSchoolDay(at = nowInTimezone(), { days = DAYS, holidays = [] } = {}) {
  const base = schoolDayFrom(at, days).date
  if (!holidayOn(holidays, dateKeyOf(base))) return base
  const next = nextSchoolDayKey(dateKeyOf(base), { days, holidays })
  if (!next) return base
  const [y, m, d] = next.split('-').map(Number)
  const out = new Date(base)
  out.setFullYear(y, m - 1, d)
  return out
}

const startOfBell = (date, bell) => {
  const [h, m] = String(bell.start).split(':').map(Number)
  const out = new Date(date)
  out.setHours(h || 0, m || 0, 0, 0)
  return out
}

/**
 * The school's clock — the single time source every dashboard, rail and status
 * label reads. Inside configured hours on a working day that is not a holiday it
 * is the real time in the school's timezone; in the demo environment outside
 * those hours it plays a school day so a live rail is always demonstrable, and it
 * is labelled as simulated wherever it is shown.
 */
function useChronoClock(demoOn, section, holidays = []) {
  const sim = useRef(null)
  /** Set when the operator has jumped the clock, so the next tick does not
      immediately overwrite the jump with the real time. */
  const pinned = useRef(false)
  const [now, setNow] = useState(() => nowInTimezone())
  const [simulating, setSimulating] = useState(false)

  /* Holidays arrive with the school settings, so the seed is (re)built once they
     are known rather than guessed on the very first render. */
  const holidaysKey = holidays.map((h) => `${h.date}:${h.ends_on || ''}:${h.kind}`).join('|')
  useEffect(() => {
    const seeded = startOfBell(firstSchoolDay(nowInTimezone(), { holidays }), { start: '08:00' })
    if (!sim.current) sim.current = { date: seeded, offsetMinutes: 0 }
  }, [holidaysKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const tick = () => {
      const real = nowInTimezone()
      const mins = real.getHours() * 60 + real.getMinutes()
      const periods = periodsFor(section)
      const firstBell = periods[0]
      const lastBell = periods[periods.length - 1]
      /* A holiday is a closed day whatever the weekday says: opening the demo on
         Diwali and then showing a live period would contradict the calendar the
         office published. */
      const insideSchool =
        isSchoolDay(real) && !holidayOn(holidays, dateKeyOf(real)) && mins >= toMinutes(firstBell.start) && mins < toMinutes(lastBell.end)

      if (!demoOn || (insideSchool && !pinned.current)) {
        setSimulating(false)
        setNow(real)
        return
      }

      if (!sim.current) sim.current = { date: startOfBell(firstSchoolDay(real, { holidays }), firstBell), offsetMinutes: 0 }
      sim.current.offsetMinutes += SIM_MINUTES_PER_SECOND
      let d = new Date(sim.current.date.getTime() + sim.current.offsetMinutes * 60000)

      if (d.getHours() * 60 + d.getMinutes() >= toMinutes(lastBell.end)) {
        /* Rolling the offset back to zero replayed the same date, so the demo
           clock jumped from "day finished" straight back to 08:00 on a day it had
           already run — and the rail announced the next school day as today.
           Move on to the next day the school actually runs instead. */
        const rolled = startOfBell(firstSchoolDay(new Date(d.getTime() + 24 * 3600 * 1000), { holidays }), firstBell)
        sim.current = { date: rolled, offsetMinutes: 0 }
        pinned.current = false
        d = rolled
      }
      setSimulating(true)
      setNow(d)
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
    /* `periods` is derived inside the tick so the interval is not rebuilt every
       render; only the inputs that change what the tick computes are listed. */
  }, [demoOn, section, holidaysKey]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Move the demo clock to a moment inside a period, and hold it there. */
  const jumpTo = useCallback((day, periodNumber) => {
    const periods = periodsFor(section)
    const p = periods.find((x) => x.n === Number(periodNumber)) || periods[0]
    const target = nowInTimezone()
    const di = DAYS.indexOf(day)
    const currentDi = dayIndex(target)
    target.setDate(target.getDate() + ((di - currentDi + 7) % 7 || (di <= currentDi ? 7 : 0)))
    const [h, m] = p.start.split(':').map(Number)
    target.setHours(h, m + 3, 0, 0)
    /* Moving only the ref left the visible clock where it was until the next
       tick — and when the real time was inside school hours the tick overwrote
       the jump entirely, so the control did nothing. Pin it and show it now. */
    sim.current = { date: target, offsetMinutes: 0 }
    pinned.current = true
    setSimulating(true)
    setNow(target)
  }, [section])

  return { now, simulating, jumpTo }
}

export function AppProvider({ children }) {
  const [session, setSession] = useState({ user: null, profile: null, access: 'anonymous' })
  const [booting, setBooting] = useState(true)
  const [demoOn, setDemoOn] = useState(() => ENABLE_PITCH_MODE && !isSupabaseConfigured)
  const [settings, setSettings] = useState(null)
  /* The school calendar, so the clock knows a published holiday is a closed day.
     Loaded next to the settings it belongs to; a failure leaves the calendar
     empty and the clock falls back to the configured weekdays. */
  const [holidays, setHolidays] = useState([])
  const [toasts, setToasts] = useState([])

  const toastId = useRef(0)

  // Motion defaults to the OS preference; 'full' is an explicit opt-in.
  const [motion, setMotion] = useState(() => {
    try {
      return localStorage.getItem('chronocampus.motion') || 'auto'
    } catch {
      return 'auto'
    }
  })
  useEffect(() => {
    const root = document.documentElement
    if (motion === 'full') root.setAttribute('data-motion', 'full')
    else root.removeAttribute('data-motion')
    try {
      localStorage.setItem('chronocampus.motion', motion)
    } catch {
      /* storage disabled */
    }
  }, [motion])
  const toggleMotion = useCallback(() => setMotion((m) => (m === 'full' ? 'auto' : 'full')), [])

  /* Light, dark, or whatever the system says — remembered, and re-resolved when
     the system changes its mind, so "follow the system" is a live choice rather
     than a value copied once at sign-in. The root element's `data-theme` is the
     only thing this writes; the stylesheet answers it. */
  const [themePref, setThemePref] = useState(storedTheme)
  const [theme, setTheme] = useState(() => applyTheme(storedTheme()))
  useEffect(() => {
    const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null
    const sync = () => setTheme(applyTheme(themePref))
    sync()
    if (!mq) return undefined
    if (mq.addEventListener) mq.addEventListener('change', sync)
    else mq.addListener(sync)
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', sync)
      else mq.removeListener(sync)
    }
  }, [themePref])
  const chooseTheme = useCallback((next) => {
    try {
      localStorage.setItem(THEME_KEY, next)
    } catch {
      /* A private window may refuse; the choice still holds for the session. */
    }
    setThemePref(next)
  }, [])

  useEffect(() => {
    db.setDemoMode(demoOn)
  }, [demoOn])

  useEffect(() => {
    let alive = true
    db.listHolidays()
      .then((rows) => {
        if (alive) setHolidays(Array.isArray(rows) ? rows : [])
      })
      .catch(() => {
        if (alive) setHolidays([])
      })
    return () => {
      alive = false
    }
  }, [demoOn, session.user?.id])

  const load = useCallback(async () => {
    const [s] = await Promise.all([db.getSession(), db.applySchedule().then((x) => x && setSettings(x))])
    setSession(s)
    return s
  }, [])

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const s = await load()
        if (alive && s.access === 'granted') setSettings(await db.getSettings())
      } finally {
        if (alive) setBooting(false)
      }
    })()

    const off = db.onAuthChange(() => {
      load().catch(() => {})
    })
    return () => {
      alive = false
      off?.()
    }
  }, [demoOn, load])

  // Authorization can be withdrawn while someone is signed in, so it is re-checked.
  useEffect(() => {
    if (session.access !== 'granted') return
    const id = setInterval(() => db.revalidate().then((s) => s.access !== 'granted' && setSession(s)), REVALIDATE_EVERY_MS)
    const onFocus = () => db.revalidate().then((s) => s.access !== 'granted' && setSession(s))
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(id)
      window.removeEventListener('focus', onFocus)
    }
  }, [session.access])

  const { now, simulating, jumpTo } = useChronoClock(demoOn, session.profile?.class_section, holidays)

  const pushToast = useCallback((toast) => {
    const id = ++toastId.current
    setToasts((t) => [...t, { id, tone: 'brand', ...toast }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), toast.ttl ?? 5200)
  }, [])

  const dismissToast = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), [])

  const setProfile = useCallback(
    (patch) => setSession((s) => ({ ...s, profile: { ...(s.profile || {}), ...patch } })),
    [],
  )
  const updateSchoolSettings = useCallback((patch) => setSettings((current) => ({ ...(current || {}), ...patch })), [])

  const signInAs = useCallback(
    async (role) => {
      await db.signInWithEmail(DEMO_EMAILS[role], 'demo')
      const s = await load()
      return s
    },
    [load],
  )

  const signOut = useCallback(async () => {
    await db.signOut()
    setSession({ user: null, profile: null, access: 'anonymous' })
  }, [])

  const refreshSession = useCallback(
    async (next) => {
      const s = next || (await load())
      return s
    },
    [load],
  )

  const value = useMemo(
    () => ({
      session,
      user: session.user,
      profile: session.profile,
      role: session.profile?.role || null,
      access: session.access || 'anonymous',
      denial: session.access === 'granted' ? null : session,
      booting,
      settings,
      updateSchoolSettings,
      demoOn,
      setDemoOn,
      liveAvailable: isSupabaseConfigured,
      /** The published school calendar — a holiday closes the school whatever
          the configured weekdays say. */
      holidays,
      toasts,
      pushToast,
      dismissToast,
      setProfile,
      signInAs,
      signOut,
      refreshSession,
      motion,
      toggleMotion,
      theme,
      themePref,
      chooseTheme,
      now,
      simulating,
      jumpDemoTime: jumpTo,
      /** The weekday the school clock is really on, working day or not. */
      dayName: WEEKDAY_NAMES[now.getDay()],
      /**
       * True when the school is open on this day: the weekday is one of the
       * configured working days *and* the office has not published a holiday for
       * it. The weekday alone let Diwali or Christmas read as a teaching day.
       */
      isWorkingDay: DAYS.includes(WEEKDAY_NAMES[now.getDay()]) && !holidayOn(holidays, dateKeyOf(now)),
      /** `YYYY-MM-DD` for the school's current day — the key attendance is filed under. */
      todayKey: dateKeyOf(now),
      /* Kept for the screens that filter the board by day: it clamps a
         non-working day onto the last configured one. Dashboards that must not
         mislabel the day read `dayName` instead. */
      todayName: DAYS[Math.min(dayIndex(now), DAYS.length - 1)],
    }),
    [session, booting, settings, updateSchoolSettings, holidays, demoOn, toasts, pushToast, dismissToast, setProfile, signInAs, signOut, refreshSession, motion, toggleMotion, theme, themePref, chooseTheme, now, simulating, jumpTo],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export const useApp = () => {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>')
  return ctx
}
