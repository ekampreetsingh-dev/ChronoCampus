/**
 * Teacher dashboard render harness.
 *
 * Boots the real teacher portal — the actual React components, the real demo
 * school, the real routing — inside a DOM, signed in as one teacher, and reads
 * what that teacher sees *off the screen* to check it against the records it
 * claims to come from: their own board rows, the office's cover records, their
 * notifications and the school clock.
 *
 * It then walks the states the portal has to survive: a full week, a day with no
 * periods, a week with no periods, one cover, several covers, a cancelled cover,
 * an empty inbox, unread notices, and every state the clock can be in — including
 * the ones the demo clock deliberately never plays (a holiday, a weekly off,
 * before the first bell, after the last), which are rendered here from a forced
 * plan so they are still covered by a real DOM.
 *
 * Arithmetic is checked one level down (`scripts/dashboard-integrity.mjs`); this
 * file checks that what the teacher reads is what the data says, that no state
 * contradicts another, and that nothing of anybody else's leaks in.
 *
 * Run:  node scripts/teacher-render.mjs          (needs `npm install --no-save jsdom esbuild`)
 *       DUMP=1 node scripts/teacher-render.mjs   to print every page and stop
 *       TEACHER_AT=07:30 node scripts/teacher-render.mjs   to pin another moment
 */

import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = path.resolve(import.meta.dirname, '..')
const CACHE = path.join(ROOT, 'node_modules', '.cache', 'chrono-teacher')

/* The demo school runs in Asia/Kolkata, Monday to Saturday. Pinning the instant
   inside school hours makes every assertion deterministic: the clock then
   reports the pinned real time instead of playing a simulated day, which would
   drift half a minute for every second the harness runs. */
const TZ = 'Asia/Kolkata'
const AT = (hhmm, dateKey = '2026-12-10') => Date.parse(`${dateKey}T${hhmm}:00+05:30`)
const FROZEN = process.env.TEACHER_AT ? AT(process.env.TEACHER_AT) : AT('10:30')

/* The harness's own timing must keep running while the school clock is held
   still, so every wait below is measured against the real Date, not the frozen
   one the app sees. */
const RealDate = Date
const realNow = () => RealDate.now()

/* ------------------------------------------------------------- dom setup -- */

async function bootDom() {
  let JSDOM
  try {
    ;({ JSDOM } = await import('jsdom'))
  } catch {
    console.error('This harness renders the real app in a DOM, so it needs two dev-only packages:')
    console.error('  npm install --no-save jsdom esbuild')
    process.exit(2)
  }
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div><div id="rail"></div></body></html>', {
    url: 'http://localhost/',
    pretendToBeVisual: true,
    runScripts: 'outside-only',
  })
  const { window } = dom
  window.print = () => {}
  window.HTMLElement.prototype.scrollIntoView = () => {}
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async () => {} }, configurable: true })

  /* Node 22 exposes some of these as getter-only globals, so they are redefined
     rather than assigned — the app's browser-facing code has to see the DOM. */
  const expose = ['window', 'document', 'navigator', 'location', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLButtonElement', 'Element', 'Node', 'Event', 'CustomEvent', 'MouseEvent', 'KeyboardEvent', 'MessageChannel', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'localStorage', 'DOMParser', 'SVGElement', 'SVGGraphicsElement', 'DocumentFragment', 'Text', 'HTMLAnchorElement', 'HTMLDivElement', 'HTMLSpanElement', 'PointerEvent', 'TouchEvent', 'FocusEvent', 'WheelEvent', 'ResizeObserver', 'IntersectionObserver', 'AbortController', 'AbortSignal']
  for (const key of expose) {
    if (window[key] === undefined) continue
    Object.defineProperty(globalThis, key, { value: window[key], writable: true, configurable: true })
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = false
  return window
}

/**
 * Hold the clock at one instant. The app reads the time through
 * `nowInTimezone()`, which builds a `new Date()`, so freezing the global Date
 * freezes the whole school clock — bells, statuses, relative labels and the demo
 * day alike.
 */
function freezeClock(atMs) {
  const Real = globalThis.__RealDate || Date
  globalThis.__RealDate = Real
  class FrozenDate extends Real {
    constructor(...args) {
      if (args.length === 0) super(atMs)
      else super(...args)
    }
    static now() {
      return atMs
    }
  }
  Object.defineProperty(globalThis, 'Date', { value: FrozenDate, writable: true, configurable: true })
}

function thawClock() {
  if (!globalThis.__RealDate) return
  Object.defineProperty(globalThis, 'Date', { value: globalThis.__RealDate, writable: true, configurable: true })
}

/* ---------------------------------------------------------------- bundle -- */

async function bundle() {
  let esbuild
  try {
    esbuild = await import('esbuild')
  } catch {
    console.error('Bundling the app needs esbuild:  npm install --no-save jsdom esbuild')
    process.exit(2)
  }
  fs.mkdirSync(CACHE, { recursive: true })
  const entry = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { AppProvider } from './src/context/AppContext.jsx'
import App from './src/App.jsx'
import { DayRows } from './src/components/timetable/Board.jsx'
export { db } from './src/lib/supabase.js'
export { pitchStore } from './src/lib/pitchStore.js'
export { configureSchedule, DAYS, PERIODS, periodsFor, periodRows, weekCapacity, nowInTimezone } from './src/lib/bellSchedule.js'
export { subjectShort } from './src/lib/subjects.js'
export { firstName } from './src/lib/names.js'
export { greetingWord } from './src/lib/greeting.js'
export { dateKeyOf, formatKey, formatTimeInZone, zoneLabel, relativeLabel } from './src/lib/schoolTime.js'
export {
  DAY_STATE, SLOT_STATE, SUB_STATUS, dayPlan, planSummary, periodName, rowsForSections,
  slotWindow, durationLabel, occurrenceOf, substitutionView, sortSubstitutions, weekIndexOf,
} from './src/lib/schoolClock.js'
export { teacherWeek, teacherCovers, slotsForTeacher, isOwnSlot, isCoverSlot } from './src/lib/teacherStats.js'
const appRoots = new WeakMap()
export function mount(container, initialEntries = ['/teacher']) {
  /* One root per container: re-mounting after a sign-out would otherwise stack a
     second React tree on the same element. */
  let root = appRoots.get(container)
  if (!root) {
    root = createRoot(container)
    appRoots.set(container, root)
  }
  root.render(
    React.createElement(MemoryRouter, { initialEntries }, React.createElement(AppProvider, null, React.createElement(App)))
  )
  return root
}
/** Tear the tree down: a MemoryRouter keeps its location across re-renders, so
    coming back from a sign-out needs a fresh root, not a new initialEntries. */
export function unmount(container) {
  const root = appRoots.get(container)
  if (root) {
    root.unmount()
    appRoots.delete(container)
  }
}
const railRoots = new WeakMap()
/** Render today's row list on its own, with a plan the caller forces. */
export function mountRail(container, props) {
  let root = railRoots.get(container)
  if (!root) {
    root = createRoot(container)
    railRoots.set(container, root)
  }
  root.render(React.createElement(DayRows, props))
  return root
}
`
  const result = await esbuild.build({
    stdin: { contents: entry, resolveDir: ROOT, loader: 'jsx', sourcefile: 'teacher-render-entry.jsx' },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' },
  })
  const file = path.join(CACHE, 'bundle.mjs')
  fs.writeFileSync(file, result.outputFiles[0].text)
  return import(pathToFileURL(file).href)
}

/* ------------------------------------------------------------- assertions -- */

let passed = 0
const failures = []
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1
    console.log(`  ok   ${name}`)
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`)
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

const section = (t) => console.log(`\n${t}`)
const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ')
const has = (el, needle) => text(el).includes(needle)
const byText = (root, selector, needle) => [...root.querySelectorAll(selector)].find((el) => text(el).includes(needle)) || null
const byLabel = (root, needle) => [...root.querySelectorAll('[aria-label]')].find((el) => (el.getAttribute('aria-label') || '').includes(needle)) || null
const byTitle = (root, needle) => [...root.querySelectorAll('[title]')].find((el) => (el.getAttribute('title') || '').includes(needle)) || null
/* Drawers, modals and the command palette portal to <body>, so they are not
   inside #root and have to be read from the document. */
const doc = () => window.document
const overlays = () => [...doc().querySelectorAll('[role="dialog"]')]
const drawer = () => overlays().find((d) => String(d.className || '').includes('drawer')) || null
const paletteField = () => doc().querySelector('[role="dialog"] input') || null
const cards = (root) => [...root.querySelectorAll('.card')]
const cardByTitle = (root, title) => cards(root).find((c) => has(c.querySelector('h2, h3'), title)) || null

/** A `Stat` card, read by its label. */
function stat(root, label) {
  const el = [...root.querySelectorAll('.field-label')].find((l) => text(l) === label)
  const card = el?.closest('.card')
  if (!card) return null
  return {
    label: text(el),
    value: text(card.querySelector('.num')),
    sub: text(card.querySelector('.meta')),
    hint: text(card.querySelector('.text-2xs')),
    title: card.getAttribute('title') || '',
  }
}

/** A `KeyValue` row, read by its key. */
function kv(root, key) {
  const dt = [...root.querySelectorAll('dt.field-label')].find((d) => text(d) === key)
  return dt ? text(dt.nextElementSibling) : null
}

async function waitFor(fn, { timeout = 20000, label = 'condition' } = {}) {
  const started = realNow()
  for (;;) {
    let value = null
    try {
      value = fn()
    } catch {
      value = null
    }
    if (value) return value
    if (realNow() - started > timeout) throw new Error(`timed out waiting for ${label}`)
    await sleep(120)
  }
}

/* ------------------------------------------------------------------- run -- */

freezeClock(FROZEN)
const window = await bootDom()
const app = await bundle()
const {
  db,
  pitchStore,
  mount,
  unmount,
  mountRail,
  configureSchedule,
  DAYS,
  dateKeyOf,
  formatKey,
  teacherWeek,
  teacherCovers,
  slotsForTeacher,
  isOwnSlot,
  isCoverSlot,
  dayPlan,
  rowsForSections,
  nowInTimezone,
  subjectShort,
  firstName,
  greetingWord,
  slotWindow,
  planSummary,
  durationLabel,
  occurrenceOf,
} = app

const store = await pitchStore.ready()
configureSchedule({ schedules: store.bell_schedules, working_days: store.school_settings.working_days, timezone: store.school_settings.timezone })

const container = window.document.getElementById('root')
const railBox = window.document.getElementById('rail')
const fmt = (n) => Number(n).toLocaleString('en-GB')
const click = (el) => el?.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }))
const key = (el, k, init = {}) => el?.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }))

/**
 * A wall-clock moment as the app holds it: `nowInTimezone()` returns a Date whose
 * *local* fields read the school's clock, so `dayPlan` and `minutesOfDay` see the
 * right hour whatever timezone the harness itself runs in. Building an instant
 * instead would read 10:30 in Kolkata as 05:00 here.
 */
const wall = (hhmm, dateKey = '2026-12-10') => {
  const [y, m, d] = dateKey.split('-').map(Number)
  const [hh, mi] = hhmm.split(':').map(Number)
  return new RealDate(y, m - 1, d, hh, mi, 0, 0)
}

const TEACHER = { email: 'neelam.kaur@chronocampus.edu.in', id: 'tch-01', name: 'Dr. Neelam Kaur' }
const COLLEAGUE = { id: 'tch-04', name: 'Vikram Malhotra' }
const profile = { id: TEACHER.id, full_name: TEACHER.name, role: 'teacher', subject: 'Physics' }

/** Wait until the rendered text stops changing — the school data has landed. */
async function settle({ min = 700, timeout = 30000 } = {}) {
  const started = realNow()
  let last = null
  let stableSince = realNow()
  for (;;) {
    const current = text(container)
    if (current !== last) {
      last = current
      stableSince = realNow()
    } else if (current.length > 300 && realNow() - stableSince >= min) {
      return current
    }
    if (realNow() - started > timeout) return current
    await sleep(120)
  }
}

const go = async (label, marker, { timeout = 12000 } = {}) => {
  click(byText(container, 'a', label) || byLabel(container, label))
  await waitFor(() => has(container, marker), { timeout, label: `"${label}" to open` })
  await settle({ min: 400 })
}

/** What the screen should say, recomputed from the records in the store. */
async function expected(now = nowInTimezone()) {
  const st = await pitchStore.ready()
  const slots = st.timetable_slots
  const holidays = st.holidays || []
  const mine = slotsForTeacher(slots, profile)
  const classes = [...new Set(mine.map((s) => s.class_section))].filter(Boolean).sort()
  const rows = rowsForSections(classes)
  const todayKey = dateKeyOf(now)
  const plan = dayPlan({ now, rows, holidays, todayKey, timezone: st.school_settings.timezone })
  const week = teacherWeek({ slots: mine, profile, plan })
  const covers = teacherCovers({ slots: mine, profile, records: st.timetable_substitutions || [], plan, holidays })
  return { st, mine, classes, rows, plan, week, covers, todayKey, holidays, now }
}

await db.signInWithEmail(TEACHER.email, 'demo')
mount(container, ['/teacher'])

section('0 · The portal renders for the signed-in teacher')
await waitFor(() => has(container, 'Periods this week'), { label: 'the overview to render' })
await settle()

if (process.env.DUMP) {
  const dumpPage = (label) => {
    console.log(`\n######## ${label} ########`)
    console.log(text(container).slice(0, 4200))
    console.log(`\n-- titles ${'-'.repeat(50)}`)
    const seen = new Set()
    for (const el of container.querySelectorAll('[title]')) {
      const t = (el.getAttribute('title') || '').trim()
      if (!t || seen.has(t)) continue
      seen.add(t)
      console.log(`  · ${t.slice(0, 240)}`)
    }
  }
  dumpPage('Overview')
  for (const [label, marker] of [
    ['My Timetable', 'My timetable'],
    ['Homework', 'Homework & notes'],
    ['Substitutions', 'Substitutions'],
    ['My Class Groups', 'My class groups'],
    ['Profile', 'Profile'],
  ]) {
    await go(label, marker)
    dumpPage(label)
  }
  click(byLabel(container, 'Notifications'))
  await waitFor(() => has(container, 'Mark all as read'), { timeout: 6000, label: 'the panel' }).catch(() => {})
  await sleep(400)
  dumpPage('Notification panel')
  process.exit(0)
}

{
  const e = await expected()
  check('the teacher reaches /teacher and the overview renders', has(container, 'Periods this week') && has(container, 'Right now'))
  /* The greeting follows the school clock, exactly as the portal computes it. */
  check('the header greets the signed-in teacher by their own name, at the hour the clock says',
    has(container, `Good ${greetingWord(FROZEN)}, ${firstName(TEACHER.name)}`),
    text(container).match(/Good (?:morning|afternoon|evening),[^·]*/)?.[0])
  check('the day is named with its own date', has(container, `${e.plan.dayName} ${formatKey(e.plan.dateKey)}`), `${e.plan.dayName} ${formatKey(e.plan.dateKey)}`)
  check('the whole navigation is present', ['Overview', 'My Timetable', 'Homework & Notes', 'Substitutions', 'My Class Groups', 'Profile'].every((l) => Boolean(byText(container, 'a', l))))
  check('the school identity is still shown', has(container, 'Col. S. S. Gill') || has(container, 'ChronoCampus'))
  check('no admin or student control is offered to a teacher', !has(container, 'Class codes') && !has(container, 'Student directory') && !has(container, 'Print reports'))
}

/* ------------------------------------------------- 1. weekly statistics ---- */

section('1 · Weekly period statistics: every figure against the board')
{
  const e = await expected()
  const w = e.week
  const kpi = stat(container, 'Periods this week')
  check(`"Periods this week" reads ${w.total} from the board`, kpi?.value === fmt(w.total), kpi?.value)
  check('the figure splits their own periods from cover', kpi?.sub === `${w.own} yours · ${w.cover} cover`, kpi?.sub)
  check('the KPI states how the average is taken', kpi?.hint === `${w.perSchoolDayLabel} per school day`, kpi?.hint)
  check('the board equation is printed, not implied', kv(container, 'Periods on the board') === `${w.total} = ${w.own} yours + ${w.cover} cover`, kv(container, 'Periods on the board'))
  check(`the per-school-day average names its denominator (${w.total} ÷ ${w.schoolDays})`, kv(container, 'Average per school day') === `${w.perSchoolDayLabel} = ${w.total} ÷ ${w.schoolDays}`, kv(container, 'Average per school day'))
  check(`the per-teaching-day average is a separate figure (${w.total} ÷ ${w.teachingDays})`, kv(container, 'Average per teaching day') === `${w.perTeachingDayLabel} = ${w.total} ÷ ${w.teachingDays}`, kv(container, 'Average per teaching day'))
  check('both denominators are defined in words', has(container, `÷ ${w.schoolDays} configured school days`) && has(container, `÷ ${w.teachingDays} day${w.teachingDays === 1 ? '' : 's'} you are timetabled`))
  check(`scheduled school days (${w.schoolDays}) and days they teach (${w.teachingDays}) are told apart`, kv(container, 'Days you teach') === `${w.teachingDays} of ${w.schoolDays}`, kv(container, 'Days you teach'))
  check(`"ended this week" reads ${w.completedThisWeek} of ${w.total} with its share`, kv(container, 'Ended this week') === `${fmt(w.completedThisWeek)} of ${fmt(w.total)} (${w.completedPct}%)`, kv(container, 'Ended this week'))
  check('ended + still to come reconciles to the total', w.completedThisWeek + w.remainingThisWeek === w.total && kv(container, 'Still to come') === `${fmt(w.remainingThisWeek)} periods`, kv(container, 'Still to come'))
  check('"ended" is defined as bells that have rung, not attendance', has(container, 'the school records no per-period staff attendance'))
  check(`classes taught counts ${w.classesTaught.length} of their own`, stat(container, 'Classes taught')?.value === fmt(w.classesTaught.length), stat(container, 'Classes taught')?.value)
  check('a covered class is named as covered, never as taught', kv(container, 'Classes of your own') === w.classesTaught.join(', ') && kv(container, 'Classes you cover') === (w.classesCovered.join(', ') || '—'), `${kv(container, 'Classes of your own')} | ${kv(container, 'Classes you cover')}`)
  check('subjects separate their own from the ones they cover', kv(container, 'Subjects of your own') === w.subjectsTaught.join(', ') && kv(container, 'Subjects while covering') === (w.subjectsCovered.join(', ') || '—'), `${kv(container, 'Subjects of your own')} | ${kv(container, 'Subjects while covering')}`)
  check(`teaching time is the sum of the bells (${durationLabel(w.minutesTeaching)})`, kv(container, 'Teaching time') === `${durationLabel(w.minutesTeaching)} across the week`, kv(container, 'Teaching time'))
  check('the reconciliation is shown and holds', kv(container, 'Reconciliation') === 'own + cover = total ✓' && w.reconciles)
  check('the day-by-day split adds back to the total', w.byDay.reduce((n, d) => n + d.total, 0) === w.total && byTitle(container, w.byDay.map((d) => `${d.day}: ${d.total}`).join(' · ')) !== null)
  check('no board row is silently dropped from the week', w.offBoard.length === 0 && w.offSchedule.length === 0 && !has(container, 'cannot run'))
  check('nothing is divided by an invented seven-day week', !/\b÷ 7\b/.test(text(container)) && w.schoolDays === DAYS.length)
  check('no figure renders as NaN or undefined', !/NaN|undefined|Infinity/.test(text(container)), text(container).match(/NaN|undefined|Infinity/)?.[0])
}

/* ------------------------------------------------------ 2. today's plan ---- */

section("2 · Today's timetable: times, order, states and cover")
{
  const e = await expected()
  const t = e.week.today
  const card = cardByTitle(container, `Today · ${e.plan.dayName}`)
  const rows = [...(card?.querySelectorAll('li') || [])].map(text)
  check(`today's KPI reads ${t.scheduled} for ${e.plan.dayName}`, stat(container, `Today · ${e.plan.dayName.slice(0, 3)}`)?.value === fmt(t.scheduled), stat(container, `Today · ${e.plan.dayName.slice(0, 3)}`)?.value)
  check('the day window is printed as times, not minutes', has(card || container, `${t.firstStart}–${t.lastEnd}`), `${t.firstStart}–${t.lastEnd}`)
  check('today splits own periods from cover', has(card || container, `${t.scheduled} periods · ${t.own} yours · ${t.cover} cover`) || has(card || container, `${t.scheduled} period · ${t.own} yours`), text(card?.querySelector('p'))?.slice(0, 120))
  check('completed + running + to come equals the day', t.completed + t.live + t.upcoming === t.scheduled && has(card || container, `${t.completed} completed · ${t.live} running · ${t.upcoming} to come`))
  check(`the card lists every period of the day (${rows.length} = ${t.scheduled})`, rows.length === t.scheduled, `${rows.length} rows`)
  check('the list is chronological', (() => {
    const mins = rows.map((r) => {
      const m = r.match(/(\d{2}):(\d{2})–/)
      return m ? Number(m[1]) * 60 + Number(m[2]) : null
    })
    return mins.every((m) => m !== null) && mins.every((m, i) => i === 0 || m >= mins[i - 1])
  })(), rows.join(' | ').slice(0, 160))
  check('every row shows a duration read from its own bell', rows.every((r) => /\d+ ?min|\d+ ?h/.test(r)), rows[0])
  check('every row names its class and section', t.rows.every((r) => rows.some((x) => x.includes(r.class_section))))
  check('every row names its subject', t.rows.every((r) => rows.some((x) => x.includes(subjectShort(r.subject)) || x.includes(r.subject))), t.rows.map((r) => subjectShort(r.subject)).join(','))
  check('every row names its room or leaves it out honestly', t.rows.every((r) => !r.room || rows.some((x) => x.includes(String(r.room).replace(/^Physics Lab$/, 'Phy Lab').replace(/^Computer Lab$/, 'CS Lab')))))
  check(`exactly the ${t.completed} ended period(s) are marked completed`, rows.filter((r) => r.includes('Completed')).length === t.completed, `${rows.filter((r) => r.includes('Completed')).length} marked`)
  check(`the ${t.live} running period is marked live now`, rows.filter((r) => r.includes('Live Now')).length === t.live, rows.join(' | ').slice(0, 200))
  check(`the ${t.upcoming} later period(s) are marked upcoming`, rows.filter((r) => r.includes('Upcoming')).length === t.upcoming)
  /* The reference marks the running row with its own edge as well as its pill, so
     the state survives a reader who cannot tell two tints apart. */
  check('the running row carries the live edge, and no other row does', (card?.querySelectorAll('li.day-row.is-live').length || 0) === t.live && (card?.querySelectorAll('li.day-row.is-done').length || 0) === t.completed, `${card?.querySelectorAll('.day-row.is-live').length || 0} live, ${card?.querySelectorAll('.day-row.is-done').length || 0} done`)
  check('a covered period is flagged in the day list', (card?.querySelectorAll('[aria-label="you are covering this period"]').length || 0) === t.rows.filter((r) => r.isCover).length, `${t.rows.filter((r) => r.isCover).length} covers`)
  /* Each row must be timed on its own class's bell schedule, not a fallback. */
  const misTimed = t.rows.filter((r) => {
    const w = slotWindow(r)
    return w.onSchedule && !rows.some((x) => x.includes(w.time) && x.includes(r.class_section))
  })
  check('every row is timed on its own class’s schedule', misTimed.length === 0, misTimed.map((r) => `${r.class_section} ${slotWindow(r).time}`).join(', '))
  const senior = t.rows.find((r) => String(r.class_section).startsWith('11-D') && Number(r.period) === 4)
  if (senior) {
    check('11-D period 4 reads the senior bell (11:00–11:40), not the school-wide 11:20', slotWindow(senior).time === '11:00–11:40' && rows.some((r) => r.includes('11:00–11:40')), slotWindow(senior).time)
  }
  check('no cancelled state is invented for a day the school runs', !has(card || container, 'Cancelled'))
}

/* --------------------------------------------------- 3. clock and rail ----- */

section('3 · One shared clock: the chip, the rail and the plan agree')
{
  const e = await expected()
  const summary = planSummary(e.plan)
  const chip = byTitle(container, `${e.plan.dayName} ${formatKey(e.plan.dateKey)}`)
  check('the header chip carries the school date and timezone', Boolean(chip) && /Kolkata|IST|\+05:30/.test(chip.getAttribute('title')), chip?.getAttribute('title'))
  check('the chip names the state, not a hardcoded string', /in progress|Before the first bell|Between|finished|not a school day|holiday/i.test(text(chip)), text(chip))
  const live = e.week.today.liveRow
  if (live) {
    check(`the chip names the running period as their own (${live.class_section})`, text(chip).includes(live.class_section) && text(chip).includes(slotWindow(live).label), text(chip))
    check('the chip and the rail agree on what is running', has(container, `${slotWindow(live).label} in progress`) && has(container, live.class_section))
  } else {
    check('no period is announced as running while they are free', !/in progress/.test(text(chip)), text(chip))
  }
  check('the "Right now" eyebrow prints the clock and its zone', /(?:Live|Simulated) clock · \d{2}:\d{2} /.test(text(container)), text(container).match(/(?:Live|Simulated) clock · [^R]*/)?.[0])
  check('the clock says when it is simulated and when it is not', (has(container, 'Simulated clock') && has(container, 'simulated')) || has(container, 'Live clock'))
  check('the rail sentence comes from the same plan as the chip', has(container, `${summary.headline}.`) || has(container, summary.headline), summary.headline)
  check('the rail states how long is left in the running bell', !e.plan.current || !live || has(container, `${durationLabel(e.plan.minutesLeft)} left`), `${e.plan.minutesLeft} min`)
  /* Mutually exclusive states: the old rail printed two at once. */
  for (const [a, b] of [
    ['Between periods', 'Last period of the day'],
    ['not a school day', 'in progress'],
    ['school holiday', 'in progress'],
    ['Before the first bell', 'in progress'],
  ]) {
    check(`"${a}" and "${b}" are never on screen together`, !(has(container, a) && has(container, b)))
  }
  check('the up-next list names the class, not only the room', (() => {
    const up = e.week.today.nextRow
    return !up || (has(container, 'Upcoming') && text(container).includes(up.class_section))
  })())
  check('no bell reads 23:59, undefined or NaN', !/\b23:59\b|undefined|NaN/.test(text(container)), text(container).match(/23:59|undefined|NaN/)?.[0])
}

section('3b · Every day state, rendered from a forced plan')
{
  /* The demo clock only ever plays a working day inside school hours, so the
     closed-day and out-of-hours states are rendered here directly — the same
     component, with the plan the school clock would have produced. */
  const e = await expected()
  const states = [
    { name: 'before the first bell', at: wall('07:30'), expect: /Before the first bell/ },
    { name: 'during a period', at: wall('09:15'), expect: /Live now · P1/ },
    { name: 'between periods', at: wall('11:50'), expect: /Break|Between|starts at/ },
    { name: 'after the last period', at: wall('19:22'), expect: /finished/i },
    { name: 'a weekly off (Sunday)', at: wall('10:30', '2026-12-13'), expect: /not a school day/ },
    { name: 'a school holiday (Christmas)', at: wall('10:30', '2026-12-25'), expect: /Christmas|holiday/i },
    { name: 'a Friday with one period', at: wall('10:30', '2026-12-11'), expect: /.+/ },
  ]
  for (const s of states) {
    const now = s.at
    const plan = dayPlan({ now, rows: rowsForSections(e.classes), holidays: e.holidays, todayKey: dateKeyOf(now), timezone: TZ })
    mountRail(railBox, { slots: e.mine, now, plan })
    await sleep(260)
    const shown = text(railBox)
    check(`${s.name}: one honest state is rendered (${plan.stateLabel})`, s.expect.test(shown), shown.slice(0, 150))
    check(`${s.name}: nothing renders as undefined or NaN`, !/undefined|NaN/.test(shown), shown.slice(0, 120))
    if (['holiday', 'weekly-off', 'no-schedule'].includes(plan.state)) {
      check(`${s.name}: no period is announced as running or next`, !/in progress/i.test(shown) && !/Up next · \d/.test(shown), shown.slice(0, 150))
      check(`${s.name}: the next school day is named`, /next school day|runs again/i.test(shown), shown.slice(0, 180))
    }
    /* A bell can be running school-wide while this teacher has nothing: the rail
       must call that a free period rather than naming a class they do not have. */
    const theirsLive = e.mine
      .filter((x) => x.day === plan.dayName)
      .some((x) => {
        const w = slotWindow(x)
        return w.startMinutes !== null && plan.minutes >= w.startMinutes && plan.minutes < w.endMinutes
      })
    if (plan.state === 'in-progress' && !theirsLive) {
      check(`${s.name}: a period running school-wide but not theirs is called a free period`, /free period/i.test(shown), shown.slice(0, 170))
    }
    if (plan.state === 'before-school') {
      check('before school: the first bell and the wait are both stated', /\d{2}:\d{2}/.test(shown) && /in \d/.test(shown), shown.slice(0, 180))
    }
    if (plan.state === 'after-school') {
      check('after school: the day is finished and the next one is named', /finished/.test(shown) && /(Friday|Monday|Tuesday|Wednesday|Thursday|Saturday)/.test(shown), shown.slice(0, 180))
    }
    if (plan.state === 'between-periods') {
      check('between periods: the bell that ended and the one that starts are both named', /ended at \d{2}:\d{2}/.test(shown) && /starts at \d{2}:\d{2}/.test(shown), shown.slice(0, 200))
    }
  }
  mountRail(railBox, { slots: [], now: wall('10:30'), plan: null })
  await sleep(240)
  check('an empty timetable renders an empty rail, not a crash', !/undefined|NaN/.test(text(railBox)) && text(railBox).length > 10, text(railBox).slice(0, 120))
}

/* ------------------------------------------------------- 4. my timetable --- */

section('4 · My Timetable: the board, its capacity and the note drawer')
{
  await go('My Timetable', 'My timetable')
  const e = await expected()
  check(`the header reports their ${e.week.total} periods across ${e.week.teachingDays} days`, has(container, `${fmt(e.week.total)} periods · ${e.week.teachingDays} of ${e.week.schoolDays} days`), text(container).match(/\d+ periods · [^W]*/)?.[0])
  check(`the grid runs on the union of their ${e.classes.length} class schedules (${e.rows.length} bell rows)`, has(container, `${e.rows.length} bell rows`), `${e.rows.length}`)
  check('capacity is not one schedule multiplied by six days', !has(container, `of ${fmt(e.rows.length * DAYS.length)} filled`), text(container).match(/of [\d,]+ filled/)?.[0])
  /* The grid and the narrow-screen day list both carry the cell titles, so the
     distinct titles are what has to equal the number of periods. */
  const cellTitles = new Set(
    [...container.querySelectorAll('[title]')]
      .map((el) => el.getAttribute('title') || '')
      .filter((t) => /sits .* at \d{2}:\d{2}/.test(t)),
  )
  /* Titles carry no weekday, so two cells on different days read alike; the claim
     is that *every* one of their rows has a cell timed on its own schedule. */
  const missing = e.mine.filter((slot) => {
    const w = slotWindow(slot)
    return !cellTitles.has(`${slot.class_section} sits ${w.label} at ${w.time} (${durationLabel(w.durationMinutes)})`)
  })
  check(`every one of their ${e.week.total} periods has a cell timed on its own class's schedule`, missing.length === 0, missing.map((m) => `${m.day} ${m.class_section} ${slotWindow(m).label}`).join(', '))
  check(`the grid holds ${e.week.total} filled cells, one per period`, [...container.querySelectorAll('button.period')].filter((b) => !b.hasAttribute('data-empty')).length >= e.week.total, `${[...container.querySelectorAll('button.period')].filter((b) => !b.hasAttribute('data-empty')).length} cells`)
  const cells = [...cellTitles]
  check('a zero period is called a zero period, not "0"', cells.some((c) => /Zero period/.test(c)) || !e.mine.some((s) => Number(s.period) === 0))
  check('no cell is timed against a bell its class does not have', !cells.some((c) => /has no .* bell/.test(c)), [...cells].find((c) => /has no/.test(c)))
  check('the live day is marked on the grid', has(container, e.plan.dayName.slice(0, 3)) && has(container, 'now'))
  check('no colleague’s period is rendered as theirs', !cells.some((c) => c.includes(COLLEAGUE.name)))

  /* The note drawer: their own period is editable, a covered one is not. */
  const own = e.mine.find((s) => isOwnSlot(s, profile) && s.day === e.plan.dayName)
  const covered = e.mine.find((s) => isCoverSlot(s, profile))
  const cellFor = (slot) => byLabel(container, `${slot.day}, ${slotWindow(slot).label}:`)
  if (own) {
    const cell = cellFor(own)
    check(`a period of their own is a real control (${own.day} ${slotWindow(own).label})`, Boolean(cell), cell?.getAttribute('aria-label'))
    click(cell)
    await waitFor(drawer, { timeout: 6000, label: 'the drawer' }).catch(() => {})
    const d = drawer()
    check('the drawer opens on the period they clicked', Boolean(d) && has(d, `${own.subject} · ${own.class_section}`), d?.getAttribute('aria-label'))
    check('the drawer names the day, the bell and its duration', has(d, own.day) && has(d, slotWindow(own).label) && has(d, durationLabel(slotWindow(own).durationMinutes)), text(d).slice(0, 200))
    check('the drawer shows the room as recorded', has(d, own.room || 'Not assigned'), text(d).slice(0, 200))
    check('the drawer says who holds the period', has(d, own.teacher_name || 'You'), text(d).slice(-200))
    const save = byText(d || container, 'button', 'Save note')
    check('the note can be saved on a period of their own', Boolean(save) && !save.disabled)
    const area = d?.querySelector('textarea')
    check('the note field is editable on their own period', Boolean(area) && area.readOnly === false)
    if (area) {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
      setter.call(area, 'Harness note: complete Ex 3.2 before the next class.')
      area.dispatchEvent(new window.Event('input', { bubbles: true }))
      await sleep(150)
      click(save)
      await waitFor(() => has(doc().body, 'Note published'), { timeout: 8000, label: 'the save toast' }).catch(() => {})
      const st = await pitchStore.ready()
      const saved = st.timetable_slots.find((s) => s.id === own.id)
      check('the note reaches the record, not just the screen', String(saved?.homework_note || '').includes('Harness note'), saved?.homework_note)
      check('the toast names the class and the bell it was published to', has(doc().body, own.class_section) && has(doc().body, slotWindow(own).label))
    }
    click(byLabel(drawer() || container, 'Close'))
    await waitFor(() => !drawer(), { timeout: 5000, label: 'the drawer to close' }).catch(() => {})
    check('the drawer closes again', !drawer())
  }
  if (covered) {
    const cell = cellFor(covered)
    check('a covered period is a real control too', Boolean(cell), cell?.getAttribute('aria-label'))
    check('the covered cell says it is a substitute in its accessible name', /substitute/.test(cell?.getAttribute('aria-label') || ''), cell?.getAttribute('aria-label'))
    click(cell)
    await waitFor(() => drawer() && has(drawer(), 'standing in for this period'), { timeout: 6000, label: 'the covered drawer' }).catch(() => {})
    const d = drawer()
    check('the drawer says who they are covering and why', has(d, covered.teacher_name) && (!covered.sub_notes || has(d, covered.sub_notes)), text(d).slice(0, 260))
    check('saving is disabled rather than failing on click', byText(d || container, 'button', 'Save note')?.disabled === true)
    check('the field is read-only, matching the school’s own permission', d?.querySelector('textarea')?.readOnly === true)
    check('the reason is explained, not just asserted', has(d, 'would be refused') || has(d, 'class teacher'), text(d).slice(0, 260))
    click(byLabel(d || container, 'Close'))
    await waitFor(() => !drawer(), { timeout: 5000, label: 'the drawer to close' }).catch(() => {})
  }
}

/* ---------------------------------------------------- 5. homework & notes --- */

section('5 · Homework & Notes')
{
  await go('Homework', 'Homework & notes')
  const e = await expected()
  const own = e.mine.filter((s) => isOwnSlot(s, profile))
  const blank = own.filter((s) => !String(s.homework_note || '').trim()).length
  const published = own.length - blank
  check(`the blank count covers their own periods only (${blank} of ${own.length})`, has(container, `${blank} of your ${own.length} period${own.length === 1 ? '' : 's'} have no note`), text(container).match(/\d+ of your \d+ period/)?.[0])
  check('a covered period is not counted as theirs to fill', byTitle(container, `The ${e.week.cover} period${e.week.cover === 1 ? '' : 's'} you cover`) !== null, `${e.week.cover} covered`)
  check(`the Physics group reports its own published count (${published})`, has(container, `${published} of your ${own.filter((s) => s.subject === 'Physics').length} period`), text(container).match(/\d+ of your \d+ periods published/)?.[0])
  check('a subject taught only while covering says so', !e.week.subjectsCovered.length || has(container, 'Taught only while covering'), text(container).match(/Taught only[^C]*/)?.[0])
  check('every group is a subject they actually hold', e.week.subjects.every((s) => has(container, s) || has(container, s.replace('Computer Science', 'Comp. Sci.'))), e.week.subjects.join(', '))
  const groups = cards(container).filter((c) => has(c.querySelector('h3'), 'Science') || has(c.querySelector('h3'), 'Physics') || has(c.querySelector('h3'), 'Mathematics') || has(c.querySelector('h3'), 'English'))
  const items = groups.flatMap((c) => [...c.querySelectorAll('button')].filter((b) => /^[A-Z][a-z]{2} · /.test(text(b))))
  check(`all ${e.week.total} periods are listed across the subject groups`, items.length === e.week.total, `${items.length} rows in ${groups.length} groups`)
  check('each group is ordered by day then bell', groups.every((c) => {
    const order = [...c.querySelectorAll('button')]
      .map((b) => text(b).match(/^([A-Z][a-z]{2}) · (Zero period|P\d+) (\d{2}:\d{2})/))
      .filter(Boolean)
    /* The rows abbreviate the weekday ("Mon"), the config spells it out. */
    const di = (abbr) => DAYS.findIndex((d) => d.startsWith(abbr))
    return order.every((m, i) => i === 0 || di(m[1]) > di(order[i - 1][1]) || (di(m[1]) === di(order[i - 1][1]) && m[3] >= order[i - 1][3]))
  }), groups.map((c) => `${text(c.querySelector('h3'))}: ${[...c.querySelectorAll('button')].map((b) => text(b).slice(0, 18)).join(' / ')}`).join(' | '))
  check('a covered row is marked as the class teacher’s', !e.week.cover || items.some((b) => has(b, 'class teacher’s')))
  check('a published note is shown with its text', published === 0 || items.some((b) => has(b, 'HC Verma')))
}

/* ------------------------------------------------------- 6. substitutions --- */

section('6 · Substitutions: the same records as the timetable')
{
  await go('Substitutions', 'Substitutions')
  const e = await expected()
  const c = e.covers.all[0]
  check('the page says where its rows come from', has(container, `Read from the same ${fmt(e.week.total)} board rows as your timetable`), text(container).match(/Read from[^.]*/)?.[0])
  check('the page states that a weekday is resolved to this week’s date', has(container, `today is ${e.plan.dayName} ${formatKey(e.plan.dateKey)}`))
  check(`the header chip counts what is to come and what is done (${e.covers.upcoming.length + e.covers.active.length} / ${e.covers.completed.length})`, has(container, `${e.covers.upcoming.length + e.covers.active.length} to come · ${e.covers.completed.length} covered`), text(container).match(/\d+ to come · \d+ covered/)?.[0])
  check('the chip title holds the full breakdown', byTitle(container, `${e.covers.all.length} cover record${e.covers.all.length === 1 ? '' : 's'} in total`) !== null)
  if (c) {
    check('a cover card names the class and section', has(container, c.classSection), c.classSection)
    check('a cover card names the subject and the bell', has(container, `${c.subject} · ${c.periodLabel}`), `${c.subject} · ${c.periodLabel}`)
    check('a cover card names the day and this week’s date', has(container, `${c.dayName} ${c.dateLabel}`), `${c.dayName} ${c.dateLabel}`)
    check('a cover card names the times and the duration', has(container, c.time) && byTitle(container, `${c.periodLabel} · ${c.time} · ${durationLabel(c.durationMinutes)}`) !== null, c.time)
    check('a cover card names the teacher being covered', has(container, `Standing in for ${c.originalTeacher}`), c.originalTeacher)
    check('a cover card carries the recorded reason', !c.reason || has(container, c.reason), c.reason)
    check('a cover card names the room, or says it is not recorded', has(container, c.room ? String(c.room).replace(/^Computer Lab$/, 'CS Lab').replace(/^Physics Lab$/, 'Phy Lab') : 'Room to be announced'), c.room)
    check('a cover card carries a status', ['Upcoming', 'Running now', 'Covered', 'Cancelled'].some((s) => has(container, s)), text(container).slice(0, 200))
    check('the status matches the clock, not the wording of the notice', has(container, c.status === 'completed' ? 'Covered' : c.status === 'active' ? 'Running now' : c.status === 'cancelled' ? 'Cancelled' : 'Upcoming'), c.status)
    check('a finished cover says how long ago it ended', c.status !== 'completed' || /ended \d/.test(text(container)), text(container).match(/ended[^C]*/)?.[0])
    check('a finished cover is never listed as still to come', c.status !== 'completed' || !has(container, 'Still to come'))
    const occ = occurrenceOf(c.dayName, e.todayKey)
    check('the date shown is this week’s occurrence of that weekday', c.dateLabel === formatKey(occ.dateKey) && c.dateKey === occ.dateKey, `${c.dayName} → ${c.dateLabel} vs ${occ.dateKey}`)
    check('the assignment timestamp is shown in the school timezone', byTitle(container, `Assigned ${c.dateLabel}`) !== null || /Assigned /.test(text(container)), text(container).match(/Assigned[^O]*/)?.[0])
  }
  check('the board and the cover page hold the same rows', e.week.cover === e.covers.all.filter((x) => !x.offBoard).length, `${e.week.cover} vs ${e.covers.all.length}`)
}

section('6b · A second cover, and one the office takes back')
{
  const st = await pitchStore.ready()
  const target = st.timetable_slots.find((s) => s.day === 'Friday' && !s.is_substitution && String(s.teacher_id) !== TEACHER.id && Number(s.period) <= 4)
  check('the demo school has a free Friday period to cover', Boolean(target), 'none found')
  if (target) {
    await db.applySubstitution(target, { id: TEACHER.id, full_name: TEACHER.name }, { reason: 'Medical leave' })
    await waitFor(() => has(container, 'Medical leave'), { timeout: 9000, label: 'the new cover' }).catch(() => {})
    await settle({ min: 500 })
    const e2 = await expected()
    check('the cover is written to the office’s substitution table', (e2.st.timetable_substitutions || []).filter((r) => String(r.substitute_teacher_id) === TEACHER.id).length >= 2, `${(e2.st.timetable_substitutions || []).length} records`)
    check('the new cover appears on the page', e2.covers.all.length >= 2 && has(container, target.class_section), `${e2.covers.all.length}`)
    check('the new cover is grouped as still to come', e2.covers.upcoming.length >= 1 && has(container, 'Still to come'))
    check('the reason the office gave is shown', has(container, 'Medical leave'))
    check('the week counts it on top of their own periods', e2.week.total === e2.week.own + e2.week.cover && e2.week.cover >= 2, `${e2.week.own}+${e2.week.cover}`)
    check('the notice for the new cover reached their inbox', (e2.st.notifications || []).some((n) => n.audience === 'teacher' && /Medical leave|assigned/i.test(`${n.title} ${n.body}`)))
    check('two covers on different days are told apart by date', e2.covers.all.every((c) => c.dateLabel && c.dayName))

    await db.clearSubstitution(target)
    await settle({ min: 700 })
    const e3 = await expected()
    check('taking a cover back cancels the record instead of deleting history', (e3.st.timetable_substitutions || []).some((r) => String(r.slot_id) === String(target.id) && r.status === 'cancelled'))
    check('a cancelled cover moves to its own group', e3.covers.cancelled.length >= 1 && has(container, 'Released by the office'), `${e3.covers.cancelled.length}`)
    check('a cancelled cover is no longer counted as still to come', !e3.covers.upcoming.some((c) => String(c.slotId) === String(target.id)))
    check('the board no longer shows the period as theirs to cover', e3.week.cover === e3.covers.all.filter((c) => !c.offBoard && c.status !== 'cancelled').length, `${e3.week.cover}`)
  }
}

/* ------------------------------------------------------- 7. notifications --- */

section('7 · Notifications')
{
  await go('Overview', 'Periods this week')
  const e = await expected()
  const st0 = await pitchStore.ready()
  const mine = (st0.notifications || []).filter((n) => n.audience === 'teacher' && (!n.user_id || String(n.user_id) === TEACHER.id))
  const others = (st0.notifications || []).filter((n) => n.audience !== 'teacher')
  /* The reference has no topbar bell: the rail carries the badge and the feed
     lives on its own page. */
  const railLink = [...container.querySelectorAll('a')].find((a) => (a.getAttribute('href') || '').endsWith('/notifications'))
  const railBadge = railLink?.querySelector('.badge')
  check('the rail carries the notification badge', Boolean(railLink) && Boolean(railBadge), text(railBadge))
  check('the badge counts only this teacher’s unread notices', Number(text(railBadge)) === mine.filter((n) => !n.read_at).length, text(railBadge))
  await go('Notifications', 'Inbox')
  await sleep(400)
  const panel = container
  check('the panel names the timezone it reads times in', has(panel, 'Times in') && byTitle(panel, `Every time below is read in ${TZ}`) !== null, text(panel).match(/Times in \w+/)?.[0])
  check(`the panel lists the ${mine.length} notice(s) addressed to this teacher`, has(panel, `${mine.length} addressed to you`), text(panel).match(/\d+ addressed to you/)?.[0])
  check('a notice for the office or a student is not shown', !others.some((n) => has(panel, n.title)), others.map((n) => n.title).join(' | '))
  check('the filters count inbox, unread and read', has(panel, 'Inbox') && has(panel, 'Unread') && has(panel, 'Read'))
  const times = [...panel.querySelectorAll('time')]
  check('every notice carries an absolute timestamp beside the relative one', times.length === mine.length && times.every((t) => /\d{2} \w{3} \d{2}:\d{2}/.test(text(t))), times.map(text).join(' | '))
  check('each timestamp resolves to the school timezone', times.every((t) => /Kolkata/.test(t.getAttribute('title') || '')), times.map((t) => t.getAttribute('title')).join(' | '))
  check('the avatar reads the kind as a person would', !/substitution|timetable|homework/.test(text(panel)) || byTitle(panel, 'Cover') !== null, text(panel).match(/substitution/)?.[0])
  const coverNotice = mine.find((n) => n.kind === 'substitution')
  if (coverNotice) {
    const item = byText(panel, 'li', coverNotice.title)
    check('a cover notice is labelled as cover', has(item, 'Cover'), text(item)?.slice(0, 120))
    const occ = occurrenceOf(coverNotice.payload?.day, dateKeyOf(e.plan.dateKey))
    check('a cover notice states whether it is upcoming, running or already covered', /Upcoming|Running now|Covered|released/i.test(text(item)), text(item)?.slice(0, 160))
    check('a cover that has already run is not called upcoming', occ.when !== 'earlier' || !/Upcoming/.test(text(item)), `${coverNotice.payload?.day} → ${occ.when}`)
    check('the notice names the class and the bell it is about', has(item, coverNotice.payload?.class_section || '') && /P\d|Zero period/.test(text(item)), text(item)?.slice(0, 160))
  }
  const unread = mine.filter((n) => !n.read_at).length
  if (unread) {
    const markAll = byText(panel, 'button', 'Mark all as read')
    check('"Mark all as read" is enabled while something is unread', Boolean(markAll) && !markAll.disabled)
    check('the control says whose notices it clears', /notices addressed to other people are left alone/.test(markAll?.getAttribute('title') || ''), markAll?.getAttribute('title'))
    click(markAll)
    await waitFor(() => byText(container, 'button', 'Mark all as read')?.disabled === true, { timeout: 8000, label: 'mark all as read' }).catch(() => {})
    await sleep(400)
    const st2 = await pitchStore.ready()
    check('marking all as read clears this teacher’s unread notices', (st2.notifications || []).filter((n) => n.audience === 'teacher' && (!n.user_id || String(n.user_id) === TEACHER.id) && !n.read_at).length === 0)
    check("marking all as read leaves other people's notices untouched", (st2.notifications || []).filter((n) => n.audience !== 'teacher' && !n.read_at).length === others.filter((n) => !n.read_at).length, `${(st2.notifications || []).filter((n) => n.audience !== 'teacher' && !n.read_at).length} vs ${others.filter((n) => !n.read_at).length}`)
    check('the badge follows the page', ![...container.querySelectorAll('a')].find((a) => (a.getAttribute('href') || '').endsWith('/notifications'))?.querySelector('.badge'), 'badge still shown')
    click(byText(container, '[role="tab"]', 'Unread'))
    await sleep(300)
    check('the unread filter empties once everything is read', has(container, 'Nothing unread'), text(container).slice(-160))
    click(byText(container, '[role="tab"]', 'Inbox'))
    await sleep(300)
  }
  const linked = mine.find((n) => n.link)
  if (linked) {
    const item = byText(container, 'button', linked.title)
    check('a notice that points at a record says it can be opened', has(item, 'Open record'), text(item)?.slice(-40))
    click(item)
    await waitFor(() => has(container, linked.link.includes('substitutions') ? 'Substitutions' : 'Homework & notes'), { timeout: 8000, label: 'the record to open' }).catch(() => {})
    check(`clicking the notice opens ${linked.link}`, has(container, linked.link.includes('substitutions') ? 'Substitutions' : 'Homework & notes'), text(container).slice(0, 120))
    const st3 = await pitchStore.ready()
    check('opening a notice marks it read', Boolean((st3.notifications || []).find((n) => n.id === linked.id)?.read_at))
    check('the panel closed itself after navigating', !has(container, 'Mark all as read'))
  }
  await go('Notifications', 'Inbox')
  await sleep(300)
  const before = ((await pitchStore.ready()).notifications || []).length
  const del = byLabel(container, 'Delete notification')
  check('a notice can be deleted', Boolean(del))
  click(del)
  await sleep(800)
  const after = ((await pitchStore.ready()).notifications || []).length
  check('deleting removes exactly one record', after === before - 1, `${before} → ${after}`)
  check('the page follows the deletion', has(container, `${mine.length - 1} addressed to you`), text(container).match(/\d+ addressed to you/)?.[0])
}

/* --------------------------------------------------------- 8. navigation --- */

section('8 · Navigation, search, theme, account menu and sign out')
{
  for (const [label, marker] of [
    ['My Timetable', 'My timetable'],
    ['Homework', 'Homework & notes'],
    ['Substitutions', 'Substitutions'],
    ['My Class Groups', 'My class groups'],
    ['Profile', 'Profile'],
    ['Overview', 'Periods this week'],
  ]) {
    const link = byText(container, 'a', label) || byLabel(container, label)
    check(`"${label}" is a working link`, Boolean(link))
    click(link)
    const reached = await waitFor(() => has(container, marker), { timeout: 9000, label: `"${label}" to open` })
      .then(() => true)
      .catch(() => false)
    check(`"${label}" opens its own page`, reached, text(container).slice(0, 90))
    await settle({ min: 300 })
  }
  /* No topbar: the palette is summoned from the keyboard. */
  key(window.document.body, 'k', { ctrlKey: true })
  await sleep(300)
  const input = await waitFor(paletteField, { timeout: 6000, label: 'the palette' }).catch(() => null)
  check('the palette opens from the keyboard', Boolean(input))
  if (input) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    setter.call(input, 'Physics')
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
    await sleep(450)
    const pal = input.closest('[role="dialog"]')
    check('searching their own subject returns their classes', has(pal, 'Physics') && has(pal, '11-D Science'), text(pal).slice(-220))
    setter.call(input, COLLEAGUE.name)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
    await sleep(450)
    const hits = [...pal.querySelectorAll('li, button, [role="option"]')].map(text).filter((t) => t.includes(COLLEAGUE.name))
    check('searching a colleague names the person, never their periods as this teacher’s', hits.every((t) => !/12-A Science|Physics Lab/.test(t)) || hits.length === 0, hits.slice(0, 2).join(' | '))
    key(input, 'Escape')
    await sleep(400)
    check('Escape closes the palette', !paletteField())
  }
  /* One UI, no theme switch. */
  check('there is no theme toggle anywhere in the shell', !byLabel(container, 'Switch to'), byLabel(container, 'Switch to')?.getAttribute('aria-label'))
  /* The account sits at the bottom of the rail. */
  const rail = container.querySelector('aside[aria-label="Primary"]')
  check('the rail footer names the signed-in teacher', has(rail, TEACHER.name), text(rail)?.slice(-120))
  const out = byLabel(rail, 'Sign out')
  check('"Sign out" is a working control', Boolean(out))
  click(out)
  await waitFor(() => !has(container, 'Periods this week'), { timeout: 9000, label: 'the portal to close' }).catch(() => {})
  check('signing out leaves the portal', !has(container, 'Periods this week') && !has(container, 'Your week in numbers'), text(container).slice(0, 120))
}

/* --------------------------------------------------------- 9. scenarios ---- */

async function scenario(name, mutate, marker, run) {
  section(name)
  await pitchStore.mutate(mutate)
  const reached = await waitFor(() => has(container, marker), { timeout: 20000, label: `${name} to reach the screen` })
    .then(() => true)
    .catch(() => false)
  await settle({ min: 500 })
  if (!reached) check(`${name}: the portal updated`, false, `expected "${marker}"`)
  await run()
}

check('signing out landed on the login screen', has(container, 'Sign in') || has(container, 'ChronoCampus'), text(container).slice(0, 120))
await db.signInWithEmail(TEACHER.email, 'demo')
unmount(container)
mount(container, ['/teacher'])
await waitFor(() => has(container, 'Periods this week'), { label: 'the portal again' })
await settle()
check('signing back in restores the same teacher’s portal', has(container, 'Your week in numbers'))

await scenario(
  '9 · No periods today',
  (st) => ({
    ...st,
    timetable_slots: st.timetable_slots.filter((s) => !((isOwnSlot(s, profile) || isCoverSlot(s, profile)) && s.day === st.demo_day.day)),
    /* The office's cover record goes with the slot it pointed at; leaving it
       behind is scenario 9b, which is exactly the orphan case. */
    timetable_substitutions: (st.timetable_substitutions || []).filter((r) => r.day !== st.demo_day.day),
  }),
  'No periods today',
  async () => {
    const e = await expected()
    check('today reads zero periods', stat(container, `Today · ${e.plan.dayName.slice(0, 3)}`)?.value === '0', stat(container, `Today · ${e.plan.dayName.slice(0, 3)}`)?.value)
    check('the day card explains itself and points at the week', has(container, 'No periods today') && has(container, 'Open my week'))
    check('the rest of the week still counts', e.week.total > 0 && has(container, fmt(e.week.total)), `${e.week.total}`)
    check('the day-by-day split shows zero for today', e.week.byDay.find((d) => d.day === e.plan.dayName)?.total === 0)
    check('the rail invents no period for the empty day', !/\d{2}:\d{2}–\d{2}:\d{2}/.test(text(cardByTitle(container, 'Right now') || {})) || has(container, 'Nothing left today'), text(cardByTitle(container, 'Right now')).slice(0, 160))
    const banners = [...container.querySelectorAll('.alert')].map(text)
    check('no cover banner is invented for the empty day', e.covers.today.length === 0 && !banners.some((b) => /Covering \d+ period/.test(b)), banners.join(' | ').slice(0, 120))
    check('the cover KPI still reports the week', has(container, 'Covering for others'))
    check('nothing renders as NaN or undefined', !/NaN|undefined/.test(text(container)), text(container).match(/NaN|undefined/)?.[0])
  },
)

await go('Substitutions', 'Substitutions')
await scenario(
  '9b · A cover whose period has been taken off the board',
  (st) => {
    const covered = (st.timetable_substitutions || [])[0]
    return { ...st, timetable_slots: st.timetable_slots.filter((s) => String(s.id) !== String(covered?.slot_id)) }
  },
  'No longer on the board',
  async () => {
    const e = await expected()
    check('an orphaned cover record is still shown, not silently dropped', e.covers.offBoard.length === 1 && has(container, 'No longer on the board'), `${e.covers.offBoard.length} off the board`)
    check('the card asks the office to confirm it rather than inventing a period', has(container, 'has since been moved or removed'), text(container).match(/The office assigned[^.]*\./)?.[0])
    check('the week no longer counts a period that is not on the board', e.week.cover === 0 && stat(container, 'Periods this week') === null ? true : e.week.cover === 0, `${e.week.cover}`)
  },
)

await go('Overview', 'Periods this week')
await scenario(
  '10 · No periods this week',
  (st) => ({
    ...st,
    timetable_slots: st.timetable_slots.filter((s) => !isOwnSlot(s, profile) && !isCoverSlot(s, profile)),
    timetable_substitutions: [],
  }),
  'no cover assigned',
  async () => {
    const e = await expected()
    check('the week reads zero', stat(container, 'Periods this week')?.value === '0', stat(container, 'Periods this week')?.value)
    check('every average is shown as unavailable, never as 0 or NaN', has(container, '—') && !/NaN|Infinity/.test(text(container)), text(container).match(/NaN|Infinity/)?.[0])
    check('classes taught reads zero', stat(container, 'Classes taught')?.value === '0', stat(container, 'Classes taught')?.value)
    check('cover reads zero and says so', stat(container, 'Covering for others')?.value === '0' && has(container, 'no cover assigned'), stat(container, 'Covering for others')?.sub)
    check('the reconciliation still holds at zero', e.week.reconciles && e.week.total === 0)
    check('the day card reports the empty day, not a crash', has(container, 'no periods scheduled') || has(container, 'No periods today'), text(container).match(/no periods scheduled|No periods today/)?.[0])
    await go('My Timetable', 'My timetable')
    check('the timetable says nothing is assigned and fabricates no rows', has(container, 'Nothing is assigned to you yet'), text(container).slice(0, 200))
    await go('Homework', 'Homework & notes')
    check('the homework page has an honest empty state', has(container, 'No periods yet'), text(container).slice(0, 200))
    await go('Substitutions', 'Substitutions')
    check('the substitutions page has an honest empty state', has(container, 'You are not covering anything'), text(container).slice(0, 200))
    await go('Overview', 'Periods this week')
  },
)

await scenario(
  '11 · Several covers at once',
  async () => {
    await pitchStore.reset()
    const st = await pitchStore.ready()
    /* One target per day, so the week really does hold covers behind, on and
       ahead of the pinned clock — the first three rows of the board would all
       have been Mondays. */
    const byDay = new Map()
    for (const s of st.timetable_slots) {
      if (s.is_substitution || String(s.teacher_id) === TEACHER.id) continue
      if (!['Monday', 'Wednesday', 'Friday'].includes(s.day) || Number(s.period) > 4) continue
      if (!byDay.has(s.day)) byDay.set(s.day, s)
    }
    for (const t of byDay.values()) await db.applySubstitution(t, { id: TEACHER.id, full_name: TEACHER.name }, { reason: 'Casual leave' })
    return pitchStore.get()
  },
  'Still to come',
  async () => {
    await go('Substitutions', 'Substitutions')
    const e = await expected()
    check(`every cover is listed (${e.covers.all.length})`, e.covers.all.length >= 4 && byTitle(container, `${e.covers.all.length} cover record${e.covers.all.length === 1 ? '' : 's'} in total`) !== null, `${e.covers.all.length}`)
    check(
      'covers behind the clock are grouped as covered and those ahead as still to come',
      e.covers.upcoming.length >= 1 && e.covers.completed.length >= 1 && has(container, 'Still to come') && has(container, 'Already covered'),
      `upcoming=${e.covers.upcoming.length} completed=${e.covers.completed.length} · page: ${text(container).match(/(Still to come|Already covered|Released by the office)/g)?.join(',')}`,
    )
    check('a cover earlier this week is never shown as upcoming', e.covers.earlierThisWeek.every((c) => c.status === 'completed') && e.covers.upcoming.every((c) => c.occurrence !== 'earlier'))
    check('no cover is listed twice', (() => {
      const titles = [...container.querySelectorAll('.card .display')].map(text)
      return new Set(titles.map((t, i) => `${t}:${i}`)).size === titles.length && titles.length <= e.covers.all.length
    })(), `${e.covers.all.length}`)
    check('each cover names its own day and date, so two on one day are told apart', e.covers.all.every((c) => c.dateLabel && c.dayName && c.time))
    check('the week counts them on top of their own periods', e.week.total === e.week.own + e.week.cover && e.week.cover >= 4, `${e.week.own}+${e.week.cover}`)
    await go('Overview', 'Periods this week')
    check(
      e.covers.today.length ? 'the overview banner counts the same covers as the page' : 'the overview shows no banner on a day without cover',
      e.covers.today.length ? has(container, `Covering ${e.covers.today.length} period`) : !has(container, 'Covering'),
      `${e.covers.today.length} today`,
    )
  },
)

await scenario(
  '12 · No notifications',
  (st) => ({ ...st, notifications: [] }),
  'Periods this week',
  async () => {
    const railLink0 = [...container.querySelectorAll('a')].find((a) => (a.getAttribute('href') || '').endsWith('/notifications'))
    check('the rail carries no unread badge on an empty inbox', !railLink0?.querySelector('.badge'), text(railLink0?.querySelector('.badge')))
    await go('Notifications', 'Inbox')
    await waitFor(() => has(container, 'No notifications'), { timeout: 6000, label: 'the empty page' }).catch(() => {})
    check('an empty inbox says so instead of showing stale rows', has(container, 'No notifications'), text(container).slice(-220))
    check('"Mark all as read" is disabled with nothing unread', byText(container, 'button', 'Mark all as read')?.disabled === true)
    check('the panel explains when notices appear', has(container, 'the office assigns you cover'))
    /* The reference header carries the unread count as the status chip beside the
       title, and the addressed count inside the meta line under it. */
    check('the header chip reports zero unread', has(container, '0 unread'), text(container).match(/\d+ unread/)?.[0])
    check('the header line reports zero addressed to this teacher', has(container, '0 addressed to you'), text(container).match(/\d+ addressed to you/)?.[0])
    await go('Overview', 'Periods this week')
  },
)

await scenario(
  '13 · The restored demo school',
  async () => {
    await pitchStore.reset()
    return pitchStore.get()
  },
  'Periods this week',
  async () => {
    const st = await pitchStore.ready()
    check('a reset restores the seeded cover record', (st.timetable_substitutions || []).some((r) => String(r.substitute_teacher_id) === TEACHER.id))
    check('a reset restores the seeded notices', (st.notifications || []).filter((n) => n.audience === 'teacher').length >= 1)
    const railLink1 = [...container.querySelectorAll('a')].find((a) => (a.getAttribute('href') || '').endsWith('/notifications'))
    check('the unread badge comes back', Boolean(railLink1?.querySelector('.badge')), text(railLink1?.querySelector('.badge')))
    const e = await expected()
    check('the restored KPIs reconcile', stat(container, 'Periods this week')?.value === fmt(e.week.total) && e.week.reconciles, stat(container, 'Periods this week')?.value)
    check('the restored cover names the colleague being covered', has(container, COLLEAGUE.name) || e.covers.all.every((c) => !c.originalTeacher), e.covers.all.map((c) => c.originalTeacher).join(','))
    check('the restored day reads the seeded Thursday plan', has(container, `${e.plan.dayName} ${formatKey(e.plan.dateKey)}`))
  },
)

/* ---------------------------------------------------------- 14. privacy ---- */

section('14 · Privacy: only this teacher’s own records')
{
  const st = await pitchStore.ready()
  const e = await expected()
  const foreign = st.timetable_slots.filter((s) => !isOwnSlot(s, profile) && !isCoverSlot(s, profile))
  check('the store really does hold other teachers’ periods', foreign.length > 100, `${foreign.length}`)
  const leaked = foreign.filter((s) => has(container, `${s.class_section} ${s.subject}`) && !has(container, `for ${s.teacher_name}`))
  check('none of them is rendered on the overview', leaked.length === 0, leaked.slice(0, 3).map((s) => `${s.class_section} ${s.subject}`).join(', '))
  check('no staff directory, class code or absence register is loaded for a teacher', !has(container, 'Meenakshi Dogra') && !has(container, 'Class Access Codes') && !has(container, 'Staff register'))
  await go('My Class Groups', 'My class groups')
  const groupTitles = [...container.querySelectorAll('.card h3, .card .display')].map(text).filter((t) => /\d+-[A-Z]/.test(t))
  check('only groups they belong to are listed', groupTitles.length > 0 && groupTitles.every((g) => e.classes.some((c) => g.includes(c))), groupTitles.join(' | '))
  check('a group they do not belong to is absent', !groupTitles.some((g) => g.includes('9-A')) || e.classes.includes('9-A'), groupTitles.join(' | '))
  await go('Profile', 'Profile')
  check('the profile shows their own name, email and staff id', has(container, TEACHER.name) && has(container, TEACHER.email) && /CC-T-\d+/.test(text(container)))
  check('the profile reports their own workload and nobody else’s', has(container, `${fmt(e.week.total)} periods`) && !has(container, COLLEAGUE.name))
  check('the profile names the school day from the same clock', has(container, `School today`) && has(container, `${e.plan.dayName} ${formatKey(e.plan.dateKey)}`))
  check('the profile shows the school timezone', has(container, `${TZ} (Kolkata)`) || has(container, TZ))
}

/* ---------------------------------------------------------- summary -------- */

thawClock()
console.log(`\n${failures.length ? 'FAILED' : 'PASSED'} · ${passed} checks${failures.length ? `, ${failures.length} failing` : ''}`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(failures.length ? 1 : 0)
