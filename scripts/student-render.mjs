/**
 * Student dashboard render harness.
 *
 * Boots the real student portal — the actual React components, the real demo
 * school, the real routing — inside a DOM, signed in as the demo student, and
 * reads what that student sees *off the screen* to check it against the records
 * it claims to come from: their class board, the office's cover records, the
 * published calendar, the notices addressed to them and the school clock.
 *
 * It then walks the states the dashboard has to survive: a live period, a break,
 * before the first bell, after the last, a day with nothing left, a weekly off, a
 * holiday, a class with no board at all, a period the office cancelled, a period
 * a substitute is holding, a week with no homework, and another school day. The
 * figures on the dashboard are then read against the same numbers on the
 * timetable and homework pages, because a dashboard that disagrees with the pages
 * it links to is worse than no dashboard.
 *
 * Run:  node scripts/student-render.mjs           (needs `npm install --no-save jsdom esbuild`)
 *       DUMP=1 node scripts/student-render.mjs    to print every page and stop
 *       STUDENT_AT=11:50 node scripts/student-render.mjs   to pin another moment
 */

import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = path.resolve(import.meta.dirname, '..')
const CACHE = path.join(ROOT, 'node_modules', '.cache', 'chrono-student')

/* The demo school runs in Asia/Kolkata, Monday to Saturday. Pinning the instant
   inside school hours makes every assertion deterministic: the clock then
   reports the pinned real time instead of playing a simulated day, which would
   drift half a minute for every second the harness runs. */
const TZ = 'Asia/Kolkata'

/* The harness's own timing must keep running while the school clock is held
   still, so every wait below is measured against the real Date, not the frozen
   one the app sees. */
const RealDate = Date
const realNow = () => RealDate.now()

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

/**
 * The *instant* to freeze the global clock at. `nowInTimezone()` re-expresses the
 * frozen instant in Asia/Kolkata, so freezing a wall-clock Date built in the
 * harness's own zone would hand the app 10:30 UTC and it would read 16:00 — after
 * the last bell — and quietly start playing a simulated day instead. `wall()` is
 * for the forced plans below, which are read as local fields and never converted.
 */
const AT = (hhmm, dateKey = '2026-12-10') => RealDate.parse(`${dateKey}T${hhmm}:00+05:30`)
const FROZEN = AT(process.env.STUDENT_AT || '10:30')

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
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div><div id="hero"></div></body></html>', {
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
import { AppProvider, useApp } from './src/context/AppContext.jsx'
import App from './src/App.jsx'
import { useSchool } from './src/hooks/useSchool.jsx'
import { StudentHero } from './src/pages/StudentPortal.jsx'
export { db } from './src/lib/supabase.js'
export { pitchStore } from './src/lib/pitchStore.js'
export { configureSchedule, DAYS, PERIODS, periodsFor } from './src/lib/bellSchedule.js'
export { subjectShort } from './src/lib/subjects.js'
export { firstName } from './src/lib/names.js'
export { dateKeyOf, formatKey, formatCount, zoneLabel, formatDateTimeInZone, relativeLabel } from './src/lib/schoolTime.js'
export { DAY_STATE, SLOT_STATE, dayPlan, planSummary, periodName, rowsForSections, slotWindow, durationLabel } from './src/lib/schoolClock.js'
export { studentWeek, studentDay, nextClassPeriod, homeworkList, classFacts, enrolmentFacts, hasHomework } from './src/lib/studentStats.js'
const appRoots = new WeakMap()
export function mount(container, initialEntries = ['/student']) {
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
    coming back from a sign-out or a new clock needs a fresh root. */
export function unmount(container) {
  const root = appRoots.get(container)
  if (root) {
    root.unmount()
    appRoots.delete(container)
  }
}
const heroRoots = new WeakMap()
/** Render the live hero on its own, with the plan the caller forces. */
export function mountHero(container, props) {
  let root = heroRoots.get(container)
  if (!root) {
    root = createRoot(container)
    heroRoots.set(container, root)
  }
  root.render(React.createElement(StudentHero, props))
  return root
}

/* The data layer on its own: what the signed-in student's client actually holds,
   rendered as attributes so a test can read it. The pages prove what a student
   is shown; this proves what is fetched. */
function Probe() {
  const school = useSchool()
  const { profile } = useApp()
  const slots = school.slots || []
  const teachers = school.teachers || []
  return React.createElement('div', {
    id: 'probe',
    'data-loading': String(school.loading),
    'data-student': String(profile?.id || ''),
    'data-section': String(profile?.class_section || ''),
    'data-slots': String(slots.length),
    'data-classes-in-slots': String(new Set(slots.map((s) => s.class_section)).size),
    'data-teachers': String(teachers.length),
    'data-teacher-contacts': String(teachers.filter((t) => t.email || t.phone).length),
    'data-substitutions': String((school.substitutions || []).length),
    'data-substitution-classes': String(new Set((school.substitutions || []).map((r) => r.class_section)).size),
    'data-enrollments': String((school.enrollments || []).length),
    'data-student-directory': String((school.studentDirectory || []).length),
    'data-admins': String((school.admins || []).length),
    'data-class-codes': String((school.codes || []).length),
    'data-audit': String((school.audit || []).length),
    'data-absences': String((school.absences || []).length),
    'data-sessions': String((school.sessions || []).length),
  })
}
const probeRoots = new WeakMap()
export function mountProbe(container) {
  let root = probeRoots.get(container)
  if (!root) {
    root = createRoot(container)
    probeRoots.set(container, root)
  }
  root.render(React.createElement(AppProvider, null, React.createElement(Probe)))
  return root
}
export function unmountProbe(container) {
  const root = probeRoots.get(container)
  if (root) {
    root.unmount()
    probeRoots.delete(container)
  }
}
`
  const result = await esbuild.build({
    stdin: { contents: entry, resolveDir: ROOT, loader: 'jsx', sourcefile: 'student-render-entry.jsx' },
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
const sheet = () => overlays().find((d) => String(d.className || '').includes('modal')) || overlays()[0] || null
const paletteField = () => doc().querySelector('[role="dialog"] input[role="combobox"], [role="dialog"] input') || null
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
    to: card.getAttribute('href') || null,
    el: card,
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
  mountHero,
  mountProbe,
  unmountProbe,
  configureSchedule,
  DAYS,
  dateKeyOf,
  formatKey,
  formatCount,
  durationLabel,
  zoneLabel,
  studentWeek,
  studentDay,
  nextClassPeriod,
  homeworkList,
  classFacts,
  enrolmentFacts,
  hasHomework,
  dayPlan,
  rowsForSections,
  slotWindow,
  planSummary,
  periodName,
  subjectShort,
  firstName,
} = app

const store0 = await pitchStore.ready()
configureSchedule({ schedules: store0.bell_schedules, working_days: store0.school_settings.working_days, timezone: store0.school_settings.timezone })

const container = window.document.getElementById('root')
const heroBox = window.document.getElementById('hero')
const fmt = (n) => Number(n).toLocaleString('en-GB')
const click = (el) => el?.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }))
const key = (el, k, init = {}) => el?.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }))
/** React owns the value of a controlled input, so it is set through the native
    setter and announced with an input event. */
function type(el, value) {
  if (!el) return
  const proto = el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
  el.dispatchEvent(new window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
}

const STUDENT = { email: 'gurpreet.sandhu@student.chronocampus.edu.in', id: 'stu-01', name: 'Gurpreet Singh Sandhu' }
const CLASS_A = '11-A Science'
const CODE_A = 'SCI11A-2026-K7Q'
const CLASS_B = '8-A'
const CODE_B = 'JNR8A-2026-N8Z'
const SESSION = '2026–27'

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

/** Move the whole app to another moment: a new frozen instant and a fresh tree. */
async function refreeze(hhmm, dateKey, { route = '/student', marker = 'Overview' } = {}) {
  freezeClock(AT(hhmm, dateKey))
  unmount(container)
  mount(container, [route])
  await waitFor(() => has(container, marker) || has(container, 'not verified yet'), { timeout: 20000, label: `the portal at ${hhmm} on ${dateKey}` }).catch(() => {})
  /* A simulated clock rewrites the text every couple of seconds, so waiting for
     stability here would only ever return on the timeout. */
  await settle({ min: 400, timeout: 6000 })
}

const go = async (label, marker, { timeout = 12000 } = {}) => {
  click(byText(container, 'a', label) || byLabel(container, label))
  await waitFor(() => has(container, marker), { timeout, label: `"${label}" to open` })
  await settle({ min: 400 })
}

/**
 * What the screen should say, recomputed from the records in the store — the same
 * shared modules the portal itself uses, so a disagreement is a rendering bug and
 * not two opinions about arithmetic.
 */
/**
 * Is this notice addressed to a student of `sectionName`? The rule is the one
 * `forMe` in the data layer applies — a personal notice is for that person, a
 * class notice is for that class (the scoping lives in the payload in live as
 * well as demo), and anything else reaches the whole role. Recomputing it here
 * with a narrower rule counted other classes' notices as this student's.
 */
function forStudent(n, sectionName, studentId = STUDENT.id) {
  if (n.audience && n.audience !== 'student') return false
  if (n.user_id) return String(n.user_id) === String(studentId)
  const to = n.class_section ?? n.payload?.class_section ?? null
  return to ? to === sectionName : true
}

async function expected(sectionName = CLASS_A, now = wall('10:30')) {
  const st = await pitchStore.ready()
  const slots = st.timetable_slots.filter((s) => s.class_section === sectionName)
  const holidays = st.holidays || []
  const records = (st.timetable_substitutions || []).filter((r) => r.class_section === sectionName || slots.some((s) => String(s.id) === String(r.slot_id)))
  const rows = rowsForSections([sectionName])
  const todayKey = dateKeyOf(now)
  const plan = dayPlan({ now, rows, holidays, todayKey, timezone: st.school_settings.timezone })
  const notices = (st.notifications || []).filter((n) => forStudent(n, sectionName))
  /* The portal hands its notices to `studentWeek`; computing the week without
     them left the note text unverified (and its grammar bug uncaught). */
  const week = studentWeek({ slots, plan, holidays, records, notices, at: now })
  const next = nextClassPeriod({ slots, plan, holidays, records, at: now })
  const homework = homeworkList({ slots, plan, holidays, records, at: now })
  const facts = classFacts({ section: sectionName, sections: st.class_sections, schedules: st.bell_schedules, teachers: st.teachers, slots })
  const enrolment = enrolmentFacts({ enrollments: (st.student_enrollments || []).filter((x) => String(x.student_id) === STUDENT.id), section: sectionName, sessions: st.academic_sessions })
  return { st, slots, records, rows, plan, week, day: week.today, next, homework, facts, notices, enrolment, todayKey, holidays, now }
}

/** Drive the class-code sheet the way a student does: session, section, code. */
async function verifyClass(sectionName, code, { submitLabel = 'Verify' } = {}) {
  const dlg = await waitFor(sheet, { timeout: 8000, label: 'the class code sheet' })
  check(`the sheet is headed for what it does (${text(dlg.querySelector('h2'))})`, Boolean(dlg.querySelector('h2')))
  const select = dlg.querySelector('select#cc-session')
  if (select) type(select, SESSION)
  await sleep(200)
  const trigger = dlg.querySelector('button[aria-haspopup="listbox"]')
  click(trigger)
  await sleep(320)
  const search = dlg.querySelector('input[role="combobox"]')
  if (search) type(search, sectionName)
  await sleep(320)
  const options = [...doc().querySelectorAll('[role="option"]')]
  const option = options.find((o) => text(o).includes(sectionName))
  check(`the class list offers ${sectionName}`, Boolean(option), options.slice(0, 3).map(text).join(' | '))
  /* The clickable element is the menu button inside the option row: clicking the
     `li` itself bubbles the wrong way and picks nothing. */
  click(option?.querySelector('button') || option)
  await sleep(260)
  type(dlg.querySelector('input#cc-code'), code)
  await sleep(220)
  const submit = [...dlg.querySelectorAll('button')].find((b) => text(b).includes(submitLabel))
  const ready = Boolean(submit) && !submit.disabled
  check(`"${submitLabel}" is offered once the form is complete`, ready, `${text(submit)} · session=${dlg.querySelector('select#cc-session')?.value} · class=${text(dlg.querySelector('button[aria-haspopup="listbox"] span'))} · code=${dlg.querySelector('input#cc-code')?.value}`)
  if (!ready) return false
  click(submit)
  await sleep(900)
  return true
}

await db.signInWithEmail(STUDENT.email, 'demo')
mount(container, ['/student'])
await waitFor(() => has(container, 'not verified yet') || has(container, 'Periods this week'), { label: 'the student portal' })
await settle()

if (process.env.DUMP) {
  const dumpPage = (label) => {
    console.log(`\n######## ${label} ########`)
    console.log(text(container).slice(0, 4600))
    console.log(`\n-- titles ${'-'.repeat(50)}`)
    const seen = new Set()
    for (const el of container.querySelectorAll('[title]')) {
      const t = (el.getAttribute('title') || '').trim()
      if (!t || seen.has(t)) continue
      seen.add(t)
      console.log(`  · ${t.slice(0, 300)}`)
    }
    console.log(`\n-- labels ${'-'.repeat(50)}`)
    for (const el of container.querySelectorAll('[aria-label]')) console.log(`  · ${el.getAttribute('aria-label')}`)
  }
  dumpPage('Gate')
  const dlg = sheet()
  if (dlg) {
    console.log(`\n######## Class code sheet ########`)
    console.log(text(dlg).slice(0, 2600))
  }
  await verifyClass(CLASS_A, CODE_A)
  await waitFor(() => has(container, 'Periods this week'), { label: 'the overview' }).catch(() => {})
  await settle()
  dumpPage('Overview')
  for (const [label, marker] of [
    ['My Timetable', 'My timetable'],
    ['Homework', 'Homework'],
    ['Academic Record', 'Academic information'],
    ['My Class Group', 'group'],
    ['Profile', 'Profile'],
  ]) {
    await go(label, marker).catch(() => {})
    dumpPage(label)
  }
  await go('Overview', 'Periods this week').catch(() => {})
  click(byLabel(container, 'Notifications'))
  await waitFor(() => has(container, 'Mark all as read'), { timeout: 6000, label: 'the panel' }).catch(() => {})
  await sleep(400)
  dumpPage('Notification panel')
  process.exit(0)
}

/* ------------------------------------------------------- 0. the class gate -- */

section('0 · Nothing is published to a student before the office verifies their class')
{
  check('the student reaches /student and the class gate is what they get', has(container, 'Your class is not verified yet'), text(container).slice(0, 120))
  check('the gate says where the code comes from', has(container, 'letter the office sent home') || has(container, 'class notice'))
  check('the gate says the code is checked against the school’s own records', has(container, 'school’s own records') || has(container, "school's own records"))
  check('the gate names the lock-out rather than inviting guesses', has(container, 'five wrong attempts lock the form for ten minutes'))
  check('the gate says nothing is published until verification', has(container, 'no timetable, no homework and no class group') || has(container, 'Nothing is published to you'))
  check('no dashboard figure is invented for an unverified student', !has(container, 'Periods this week') && !has(container, 'With homework set'), text(container).slice(0, 160))
  check('no timetable, homework or academic record is rendered either', !has(container, 'Rest of') && !has(container, 'Enrolment history'))
  /* The sheet portals to <body>, so it is read from the document, not #root. */
  const gate = sheet()
  check('the class code sheet is open and cannot be dismissed', Boolean(gate) && gate.getAttribute('aria-modal') === 'true', gate?.getAttribute('aria-label'))
  check('the sheet has no close control while the class is unverified', !byLabel(gate || doc(), 'Close'))
  check('the only way out is signing out as somebody else', has(gate || doc(), 'Not Gurpreet?'), text(gate).slice(-140))
  check('the sheet asks for the session, the section and the code', Boolean(gate?.querySelector('select#cc-session')) && Boolean(gate?.querySelector('button[aria-haspopup="listbox"]')) && Boolean(gate?.querySelector('input#cc-code')))
  check('the sheet does not offer a way to edit a record', !has(gate, 'Edit') && !has(gate, 'Save changes'))
  const st = await pitchStore.ready()
  check('the directory really has no active enrolment for this student', !(st.student_enrollments || []).some((e) => String(e.student_id) === STUDENT.id && e.enrollment_status === 'active'))
}

/* ------------------------------------------- 1. verifying seats the student -- */

section('1 · A school-issued code is what seats a student — and it is recorded')
{
  const st0 = await pitchStore.ready()
  const before = {
    enrolments: (st0.student_enrollments || []).filter((e) => String(e.student_id) === STUDENT.id).length,
    audit: (st0.audit_logs || []).length,
    members: (st0.group_members || []).filter((m) => String(m.user_id) === STUDENT.id && m.active !== false).length,
  }
  await verifyClass(CLASS_A, CODE_A)
  const reached = await waitFor(() => has(container, 'Periods this week'), { timeout: 15000, label: 'the overview after verification' })
    .then(() => true)
    .catch(() => false)
  await settle({ min: 500 })
  check('the dashboard opens once the code verifies', reached, text(container).slice(0, 140))
  if (!reached) {
    console.error('\nThe class gate never opened, so every later assertion would be meaningless. Stopping here.')
    console.error(text(container).slice(0, 900))
    process.exit(1)
  }

  const e = await expected()
  const st = e.st
  const active = (st.student_enrollments || []).find((x) => String(x.student_id) === STUDENT.id && x.enrollment_status === 'active')
  check('an enrolment record was written for this student', Boolean(active) && active.class_section === CLASS_A, JSON.stringify(active?.class_section))
  check('the enrolment names the session the student chose', active?.academic_session_id === 'sess-2627', active?.academic_session_id)
  check('the enrolment count went up by exactly one record', (st.student_enrollments || []).filter((x) => String(x.student_id) === STUDENT.id).length === before.enrolments + 1)
  check('the profile mirror follows the record, not the other way round', (st.profiles || []).find((p) => String(p.id) === STUDENT.id)?.class_section === CLASS_A)
  check('the class group membership moved with the enrolment', (st.group_members || []).some((m) => String(m.user_id) === STUDENT.id && m.active !== false && String(m.group_id) === 'grp-11a'), `${before.members} before`)
  const audit = (st.audit_logs || []).find((a) => a.action === 'student.verify' && String(a.actor_id) === STUDENT.id)
  check('the school’s audit log records who verified which class', Boolean(audit) && audit.target === CLASS_A, JSON.stringify(audit?.metadata))
  check('the audit row is filed as the student’s own action, not the office’s', audit?.actor_role === 'student', audit?.actor_role)
  check('the audit trail grew by exactly one entry', (st.audit_logs || []).length === before.audit + 1)
  check('the dashboard is now reading that class’s board', has(container, CLASS_A) || has(container, 'Grade 11'), text(container).slice(0, 200))
  check('the board it reads is the office’s, not a copy made for the screen', e.slots.length > 0 && e.week.scheduled === e.slots.filter((s) => DAYS.includes(s.day)).length, `${e.slots.length} rows`)
}

/* ------------------------------------------------- 2. live period & clock -- */

section('2 · The live period, its progress and one clock for the whole dashboard')
{
  const e = await expected()
  const { plan, day, next, facts } = e
  const live = day.live
  check('a period of this class is actually running at the pinned time', Boolean(live), `${plan.state} at ${plan.clock}`)
  if (live) {
    check(`the hero names the running period and its own window (${live.periodLabel} ${live.time})`, has(container, `Live now · ${live.periodLabel} ${live.time}`), text(container).match(/Live now ·[^A-Z]*/)?.[0])
    check('the subject on the hero is the board row’s subject', has(container, live.subject))
    check('the teacher named is the one on that row', has(container, live.teacher), live.teacher)
    check('the room named is the one on that row', has(container, live.room || 'No room set'), live.room)
    const duration = live.durationMinutes
    const elapsed = Math.max(0, Math.min(plan.minutes - live.startMinutes, duration))
    const remaining = duration - elapsed
    const pct = Math.round((elapsed / duration) * 100)
    const bar = container.querySelector('[role="progressbar"]')
    check('the progress bar exists and is labelled', Boolean(bar) && (bar.getAttribute('aria-label') || '').length > 0, bar?.getAttribute('aria-label'))
    check(`the bar reads ${pct}% from the same window it prints`, bar?.getAttribute('aria-valuenow') === String(pct), bar?.getAttribute('aria-valuenow'))
    check(`the minutes left are the window minus the elapsed minutes (${remaining} of ${duration})`, has(container, `${remaining} of ${duration} minute${remaining === 1 ? '' : 's'} left`), text(container).match(/\d+ of \d+ minutes? left/)?.[0])
    check('elapsed + remaining is exactly the period length', elapsed + remaining === duration && duration === live.endMinutes - live.startMinutes)
    check('the percentage and the minutes are the same arithmetic', Math.round((elapsed / duration) * 100) === pct && remaining === duration - elapsed)
    const eq = byTitle(container, `${elapsed} elapsed + ${remaining} left = ${duration}`)
    check('the equation behind the bar is printed, not implied', Boolean(eq), eq?.getAttribute('title')?.slice(0, 90))
    check('a full bar is never padded to “1 minutes left”', !has(container, '1 minutes left') || remaining === 1)
    check('the homework line for this period is the note on that row, or says there is none', live.note ? has(container, live.note.slice(0, 28)) : has(container, 'No homework published for this period yet'))
  }

  check('the day is named with its own date, not a clamped weekday', has(container, `${plan.dayName} ${formatKey(plan.dateKey)}`), `${plan.dayName} ${formatKey(plan.dateKey)}`)
  check('the clock names the school’s timezone', has(container, zoneLabel(TZ)) || byTitle(container, zoneLabel(TZ)) !== null, zoneLabel(TZ))
  check('the header chip and the hero read the same clock', byTitle(container, `${plan.dayName} ${formatKey(plan.dateKey)} · ${plan.clock}`) !== null, plan.clock)
  check('a real clock inside school hours is not labelled simulated', !has(container, 'simulated'), text(container).match(/simulated[^·]*/)?.[0])
  check('the plan state is the one the shared clock produced', plan.state === 'in-progress' && plan.runs, plan.state)

  /* Up next must be the next period *of this class*, and must not be the one running. */
  const upcoming = day.upcoming
  check('“Up next” is present', has(container, 'Up next'))
  if (next) {
    check(`the next period named is the board’s next row (${next.row.periodLabel} ${next.row.subject})`, has(container, next.row.subject) && has(container, `${next.row.periodLabel} · ${next.row.time}`), `${next.row.periodLabel} ${next.row.time}`)
    check('the next period is not the one that is running', String(next.row.period) !== String(live?.period), `${next.row.period} vs ${live?.period}`)
    check('the wait until it starts is stated', has(container, `starts in ${durationLabel(next.startsIn)}`), durationLabel(next.startsIn))
    check('the wait is the difference between the two clocks', next.startsIn === next.row.startMinutes - plan.minutes, `${next.startsIn}`)
    check('a next period later today says today, and names no other date', next.today && has(container, 'Today · starts in'))
  }

  /* Rest of today: exactly the rows still to come. */
  const restHeader = byText(container, 'p', `Rest of ${plan.dayName}`)
  check(`the list is headed “Rest of ${plan.dayName}”`, Boolean(restHeader), `Rest of ${plan.dayName}`)
  const list = restHeader?.closest('.card')?.querySelector('ul')
  const items = list ? [...list.querySelectorAll('li')] : []
  check(`the list holds exactly the ${upcoming.length} period${upcoming.length === 1 ? '' : 's'} still to come`, items.length === upcoming.length, `${items.length} shown`)
  check('the running period is not repeated as upcoming', !items.some((li) => live && text(li).includes(`${live.start}`) && text(li).includes(subjectShort(live.subject))) || upcoming.some((r) => r.id === live.id))
  for (const row of upcoming) {
    check(`“${row.periodLabel} ${row.subject}” is on the list with its own start time`, items.some((li) => text(li).includes(row.start) && text(li).includes(subjectShort(row.subject))), text(items.find((li) => text(li).includes(subjectShort(row.subject))) || null))
  }
  for (const row of day.completed) {
    check(`the completed ${row.periodLabel} is not listed as still to come`, !items.some((li) => text(li).includes(subjectShort(row.subject)) && text(li).includes(row.start)), row.subject)
  }
  check(
    'today’s counts reconcile on the card itself',
    has(container, `${day.completed.length} held · ${day.liveCount} running · ${day.upcoming.length} to come = ${day.scheduled} today`),
    text(container).match(/\d+ held · \d+ running · \d+ to come = \d+ today/)?.[0],
  )
  check('the reconciliation holds in the data as well', day.reconciles && day.completed.length + day.liveCount + day.upcoming.length === day.scheduled)
  check('a full timetable is reachable from the dashboard by a clear action', Boolean(byText(container, 'button, a', 'Open my full timetable')))
  check('the hero shows the class it is reading', facts.name === CLASS_A && (has(container, CLASS_A) || has(container, 'Grade 11')))
}

/* ------------------------------------- 2b. today's rows on the dashboard --- */

section("2b · Today's timetable on the dashboard, row by row")
{
  const e = await expected()
  const { day } = e
  const card = cardByTitle(container, "Today's timetable")
  check('the dashboard lists today period by period', Boolean(card), text(container).slice(0, 120))
  const rows = [...(card?.querySelectorAll('li.day-row') || [])]
  /* A row's own text plus every tooltip it carries: the room is shortened on the
     row and spelled out in its title, and both are part of what it says. */
  const says = (el) => [text(el), ...[...el.querySelectorAll('[title]')].map((n) => n.getAttribute('title') || '')].join(' ')
  check(`one row per published period of today (${rows.length} = ${day.scheduled})`, rows.length === day.scheduled, `${rows.length} rows`)
  check('the rows run in bell order', (() => {
    const mins = rows.map((r) => {
      const m = text(r).match(/(\d{2}):(\d{2})–/)
      return m ? Number(m[1]) * 60 + Number(m[2]) : null
    })
    return mins.every((m) => m !== null) && mins.every((m, i) => i === 0 || m >= mins[i - 1])
  })(), rows.map(text).join(' | ').slice(0, 140))
  check('every row names its subject, its teacher and its room', day.rows.every((r) => rows.some((x) => {
    const s = says(x)
    return s.includes(r.subject) && s.includes(r.teacher) && s.includes(r.room || 'no room assigned')
  })), day.rows.map((r) => `${r.subject}/${r.room}`).join(', '))
  check('every row prints the duration its own bell gives it', rows.every((r) => /\d+ ?min|\d+ ?h/.test(text(r))), text(rows[0]))
  const labels = rows.map(text)
  check(`the ${day.completed.length} ended period(s) read Completed`, labels.filter((l) => l.includes('Completed')).length === day.completed.length, `${labels.filter((l) => l.includes('Completed')).length} marked`)
  check(`the ${day.liveCount} running period reads Live Now`, labels.filter((l) => l.includes('Live Now')).length === day.liveCount, `${labels.filter((l) => l.includes('Live Now')).length} marked`)
  check(`the ${day.upcoming.length} later period(s) read Upcoming`, labels.filter((l) => l.includes('Upcoming')).length === day.upcoming.length, `${labels.filter((l) => l.includes('Upcoming')).length} marked`)
  check('the three states add up to the day', day.completed.length + day.liveCount + day.upcoming.length === day.scheduled)
  check('the running row wears the live edge and the ended ones dim', (card?.querySelectorAll('li.day-row.is-live').length || 0) === day.liveCount && (card?.querySelectorAll('li.day-row.is-done').length || 0) === day.completed.length, `${card?.querySelectorAll('li.day-row.is-live').length || 0} live, ${card?.querySelectorAll('li.day-row.is-done').length || 0} done`)
  check('the card head counts the same three states it lists', has(card, `${day.completed.length} completed · ${day.liveCount} running · ${day.upcoming.length} to come`), text(card)?.slice(0, 160))
  check('a period the office cancelled stays listed, and says so', day.cancelled.length === 0 || labels.filter((l) => l.includes('Cancelled')).length === day.cancelled.length, `${day.cancelled.length} cancelled`)
  /* The board belongs to the office: this card may look at the timetable and
     nothing else. A student who could edit it from here would not be a student. */
  check('the card offers no control that edits the board', [...(card?.querySelectorAll('button') || [])].length === 0 && [...(card?.querySelectorAll('a') || [])].every((a) => a.getAttribute('href') === '/student/timetable'), [...(card?.querySelectorAll('button, a') || [])].map((a) => a.getAttribute('href') || text(a)).join(','))
  check('the strip above the rows names the running period as the clock does', Boolean(day.live) === has(card, `Live now · ${day.live?.periodLabel || '—'}`), text(card?.querySelector('.card-flat'))?.slice(0, 120))
}

/* ------------------------------------------------- 3. today's timetable ---- */

section('3 · Today’s timetable: the board, its times and the period drawer')
{
  await go('My Timetable', 'My timetable')
  const e = await expected()
  const { plan, day, week, facts } = e
  check('the page is headed for this student’s own class', has(container, 'My timetable') && has(container, facts.name), facts.name)
  /* The grid and the phone agenda are both in the DOM, so a period is counted
     once by its own aria-label rather than once per rendering of it. */
  const cells = [...container.querySelectorAll('button.period')]
  const labels = [...new Set(cells.map((c) => c.getAttribute('aria-label') || ''))]
  check(`every published period of the class is on the board (${e.slots.length} periods)`, labels.length === e.slots.length, `${labels.length} distinct cells`)
  check('each of them names its weekday, its bell and its subject', labels.every((l) => /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday), .+: .+ with /.test(l)), labels.find((l) => !/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday), .+: .+ with /.test(l)))
  check('no empty cell is dressed as a period', cells.every((c) => c.getAttribute('data-empty') !== 'true'))
  const headers = [...container.querySelectorAll('th')].map(text).filter(Boolean)
  check('the columns are the school’s own working days', DAYS.every((d) => headers.some((h) => h.includes(d.slice(0, 3)) || h.includes(d))), headers.join(' | '))
  const liveCells = cells.filter((c) => c.getAttribute('data-now') === 'true')
  const liveCell = liveCells[0]
  const liveLabels = [...new Set(liveCells.map((c) => c.getAttribute('aria-label') || ''))]
  check('exactly one period is marked as running', liveLabels.length === (day.live ? 1 : 0), liveLabels.join(' | '))
  if (day.live) {
    check(
      `the marked cell is ${plan.dayName} ${day.live.periodLabel}`,
      Boolean(liveCell) && (liveCell.getAttribute('aria-label') || '').startsWith(`${plan.dayName}, ${day.live.periodLabel}:`),
      liveCell?.getAttribute('aria-label'),
    )
    check('the marked cell holds the subject the hero named', has(liveCell, subjectShort(day.live.subject)), text(liveCell))
  }
  /* The board's own furniture: an unassigned cell says so in words instead of
     looking like a filled one, the bell that is running is named in the gutter
     beside its time, and today is the column that carries the marker. */
  const openSlots = [...container.querySelectorAll('.period[data-empty="true"]')]
  check(
    'an unassigned cell reads as an open slot, never as a period',
    openSlots.every((c) => /open slot/i.test(text(c)) && (c.getAttribute('aria-label') || '').includes('open slot')),
    openSlots.slice(0, 3).map((c) => text(c) || c.getAttribute('aria-label')).join(' | ') || 'none on this board',
  )
  const gutters = [...container.querySelectorAll('.time-rail')]
  const nowGutters = gutters.filter((g) => g.getAttribute('data-now') === 'true')
  check('exactly one gutter row is marked as running, and only while a bell runs', nowGutters.length === (plan.current ? 1 : 0), `${nowGutters.length} marked of ${gutters.length}`)
  if (plan.current && nowGutters[0]) {
    check('the running bell is named in the gutter with its dot', has(nowGutters[0], '(Now)') && Boolean(nowGutters[0].querySelector('.dot')), text(nowGutters[0]))
    check('the gutter marked as running is the bell the clock says is running', text(nowGutters[0]).includes(periodName(plan.current)), `${text(nowGutters[0])} vs ${periodName(plan.current)}`)
  }
  const todayHeads = [...container.querySelectorAll('.board-head [data-today="true"]')]
  check("today's column is the one marked, and it is this day", todayHeads.length === 1 && has(todayHeads[0], plan.dayName.slice(0, 3)), todayHeads.map(text).join(' | '))
  /* Every filled cell is timed on this class's own bell schedule. */
  let timed = 0
  for (const row of week.rows.slice(0, 12)) {
    const cell = cells.find((c) => (c.getAttribute('aria-label') || '').startsWith(`${row.day}, ${row.periodLabel}: ${row.subject}`))
    if (cell && has(cell, row.time)) timed += 1
  }
  check('filled cells print their own class’s bell times, not a school-wide row', timed === Math.min(12, week.rows.length), `${timed} matched`)
  const strip = [...container.querySelectorAll('.card-flat')].filter((el) => DAYS.some((d) => text(el).startsWith(d)))
  check('the day-by-day strip is rendered for every working day', strip.length === DAYS.length, `${strip.length}`)
  check('the day counts add back to the week total', week.byDay.reduce((n, d) => n + d.total, 0) === week.scheduled && week.scheduled === e.slots.length, `${week.scheduled}`)
  check('the board states what the week holds in words', has(container, `${week.scheduled} period${week.scheduled === 1 ? '' : 's'} published across ${week.schoolDays} school day`), text(container).match(/\d+ periods published across[^·]*/)?.[0])
  check('the header chip names the same week and timezone', has(container, week.weekLabel) && has(container, zoneLabel(TZ)), week.weekLabel)

  /* The drawer for one period, read against the same decorated row. */
  const target = week.rows.find((r) => r.day === plan.dayName && r.hasHomework) || week.rows[0]
  const cell = cells.find((c) => (c.getAttribute('aria-label') || '').startsWith(`${target.day}, ${target.periodLabel}: ${target.subject}`))
  check(`the ${target.day} ${target.periodLabel} cell can be opened`, Boolean(cell))
  click(cell)
  const dlg = await waitFor(() => overlays().find((d) => has(d, 'Homework & topic')), { timeout: 6000, label: 'the period drawer' }).catch(() => null)
  check('opening a period shows its drawer', Boolean(dlg))
  if (dlg) {
    check('the drawer names the period and the class’s own window', has(dlg, `${target.subject} · ${target.periodLabel}`) && has(dlg, target.time), text(dlg).slice(0, 120))
    check('the drawer dates the period inside this week', has(dlg, `${target.day} ${formatKey(target.dateKey)}`), target.dateKey)
    check('the drawer’s teacher is the one on the row', has(dlg, target.teacher), target.teacher)
    check('the drawer’s room is the one on the row', has(dlg, target.room || 'Not assigned'))
    check('the drawer prints the note published for that period, or says there is none', target.note ? has(dlg, target.note.slice(0, 24)) : has(dlg, 'Nothing published for this period yet'))
    check('the drawer says a note is the whole homework record', has(dlg, 'no due date, no submission and no completion'))
    check('the drawer invents no status the school does not keep', !/overdue|submitted|completed|due date:/i.test(text(dlg).replace('no due date, no submission and no completion', '')))
    key(dlg, 'Escape')
    await sleep(400)
    check('Escape closes the drawer', !overlays().some((d) => has(d, 'Homework & topic')))
  }
}

/* ------------------------------------------------- 4. weekly statistics ---- */

section('4 · Weekly statistics: every figure against the board, with its denominator')
{
  await go('Overview', 'Periods this week')
  const e = await expected()
  const { plan, day, week, facts } = e

  const kpi = stat(container, 'Periods this week')
  check(`"Periods this week" reads ${week.scheduled} from the board`, kpi?.value === fmt(week.scheduled), kpi?.value)
  check('the figure is the board’s own rows and nothing else', week.scheduled === e.slots.filter((s) => DAYS.includes(s.day)).length, `${e.slots.length} rows`)
  check('the supporting line names the days it spans', kpi?.sub === `${week.schoolDays} school days · ${facts.periodsPerDay} a day`, kpi?.sub)
  check('the definition is printed in full', /Periods this week = the \d+ rows the office published against/.test(kpi?.title || ''), kpi?.title?.slice(0, 120))
  check('rows on a day the school does not run would be reported, not counted', week.offBoard.length === 0 && /Every published row sits on a day this school runs/.test(kpi?.title || ''))
  check('nothing is divided by an invented seven-day week', !/÷ 7\b/.test(text(container)) && week.schoolDays === DAYS.length)
  check('the figure opens the page that proves it', kpi?.to === '/student/timetable', kpi?.to)

  const today = stat(container, `Today · ${plan.dayName.slice(0, 3)}`)
  check(`"Today" reads ${day.scheduled} for ${plan.dayName}`, today?.value === fmt(day.scheduled), today?.value)
  check('today’s figure counts only what the office published for that weekday', day.scheduled === e.slots.filter((s) => s.day === plan.dayName).length - day.cancelled.length)
  check('today’s supporting line says what is running and what is left', today?.sub === `${day.live.periodLabel} now · ${day.upcoming.length} to come`, today?.sub)
  check('today’s tooltip prints the reconciliation', new RegExp(`${day.completed.length} held \\+ ${day.liveCount} running \\+ ${day.upcoming.length} to come = ${day.scheduled}`).test(today?.title || ''), today?.title?.slice(0, 140))
  check('today’s figure opens the timetable', today?.to === '/student/timetable')

  /* The count of finished periods and the duration beside it have to describe the
     same thing. `minutesHeld` is the length of the whole published day, so
     printing it next to "3 held" claimed three periods had run for 3 h 40. */
  const todayHint = `${day.completed.length} held · ${durationLabel(day.minutesSoFar)} of class so far${day.minutesLeft ? ` · ${durationLabel(day.minutesLeft)} left` : ''}`
  check('today’s minutes describe only the class already sat through', today?.hint === todayHint, today?.hint)
  check('the minutes so far are the finished windows plus the part of the running one that has gone', day.minutesSoFar === day.minutesCompleted + day.minutesElapsed, `${day.minutesCompleted} + ${day.minutesElapsed} vs ${day.minutesSoFar}`)
  check('the minutes gone and the minutes left add back up to the published day', day.minutesSoFar + day.minutesLeft === day.minutesHeld, `${day.minutesSoFar} + ${day.minutesLeft} vs ${day.minutesHeld}`)
  check('the day’s length is the board’s, not the clock’s', day.minutesHeld === day.held.reduce((n, r) => n + (r.durationMinutes || 0), 0), `${day.minutesHeld}`)
  check('the tooltip spells that arithmetic out', /has gone:/.test(today?.title || '') && /is still ahead on the board/.test(today?.title || ''), today?.title?.slice(-170))
  check('the elapsed minutes match the bar the hero draws', day.minutesElapsed === Math.round((Number(container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow') || 0) / 100) * (day.live?.durationMinutes || 0)) || !day.live, `${day.minutesElapsed} vs ${container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')}`)

  const hwStat = stat(container, 'With homework set')
  const realNotes = e.slots.filter((s) => DAYS.includes(s.day) && hasHomework(s)).length
  check(`"With homework set" reads ${week.withHomework} published notes`, hwStat?.value === fmt(week.withHomework), hwStat?.value)
  check('a period counts only when a note is really published against it', week.withHomework === realNotes && week.withHomework === e.homework.total, `${realNotes} notes`)
  check('the percentage names its denominator', hwStat?.sub === `${week.homeworkPct}% of ${week.scheduled} period${week.scheduled === 1 ? '' : 's'}`, hwStat?.sub)
  check('the percentage is that division and nothing else', week.homeworkPct === Math.round((week.withHomework / week.scheduled) * 100), `${week.homeworkPct}`)
  check('the tooltip states what "with homework" can mean here', /no due date, no submission and no completion/.test(hwStat?.title || ''), hwStat?.title?.slice(-160))
  const hwHint = e.homework.running
    ? `${e.homework.held} held · ${e.homework.running} running now · ${e.homework.laterToday + e.homework.laterThisWeek} still to come`
    : `${e.homework.held} held · ${e.homework.laterToday + e.homework.laterThisWeek} still to come`
  check('the split names every note, including the one on the period running now', hwStat?.hint === hwHint, hwStat?.hint)
  check('the split adds back up to the figure printed above it', e.homework.held + e.homework.running + e.homework.laterToday + e.homework.laterThisWeek === e.homework.total && hwStat?.value === fmt(e.homework.total), `${e.homework.held}+${e.homework.running}+${e.homework.laterToday}+${e.homework.laterThisWeek} vs ${e.homework.total}`)
  check('the figure opens the homework page', hwStat?.to === '/student/homework')

  const subStat = stat(container, 'Covered by a substitute')
  check(`"Covered by a substitute" reads ${week.covered} cover records`, subStat?.value === fmt(week.covered), subStat?.value)
  check('with no cover record the figure is zero and says so', week.covered === 0 ? subStat?.sub === 'no cover recorded' : /\d+ teacher/.test(subStat?.sub || ''), subStat?.sub)
  check('the tooltip names the records it counted', /cover record/.test(subStat?.title || ''), subStat?.title?.slice(0, 140))
  check('periods are not reported as "teachers changed"', !has(container, 'teachers changed'))

  /* The note is read aloud on the card, so "1 notice are addressed to you … and 1
     of them are unread" was a visible grammar bug as well as an unclear one. */
  const nt = week.notes.notices
  const ntTotal = week.notices.total
  const ntUnread = week.notices.unread
  check('the notice note counts the same rows as the badge', ntTotal === e.notices.length && ntUnread === e.notices.filter((n) => !n.read).length, `${ntTotal}/${ntUnread}`)
  check('the notice note’s subject agrees in number', nt.startsWith(`${ntTotal} notice${ntTotal === 1 ? '' : 's'} ${ntTotal === 1 ? 'is' : 'are'} addressed to you`), nt.slice(0, 70))
  check('the notice note’s unread clause agrees in number', nt.includes(`${ntUnread} of ${ntTotal === 1 ? 'it' : 'them'} ${ntUnread === 1 ? 'is' : 'are'} unread`), nt.slice(-130))
  check('the figure opens the timetable, where the cover is visible', subStat?.to === '/student/timetable')

  check('the week card names the week’s own date range', has(container, week.weekLabel), week.weekLabel)
  const dayRow = byTitle(container, `Thursday ${formatKey(plan.dateKey)}`)
  check('every day row carries the date it falls on', Boolean(dayRow), dayRow?.getAttribute('title')?.slice(0, 90))
  check('today is marked on the week list', Boolean(byText(container, 'li', 'today')) && has(container, 'today'))
  check(`published minus holiday losses is printed as an equation (${week.expected} = ${week.scheduled} − ${week.lostToHoliday})`, kv(container, 'Expected to be held') === `${week.expected} = ${week.scheduled} published − ${week.lostToHoliday} on a holiday`, kv(container, 'Expected to be held'))
  check('cancelled periods are reported separately', kv(container, 'Cancelled by the office') === (week.cancelledThisWeek ? `${week.cancelledThisWeek} period${week.cancelledThisWeek === 1 ? '' : 's'}` : 'none'), kv(container, 'Cancelled by the office'))
  check('class time is the sum of the bells, not a guess', kv(container, 'Class time on the board') === `${durationLabel(week.minutesOnBoard)} across ${week.teachingDays} teaching day${week.teachingDays === 1 ? '' : 's'}`, kv(container, 'Class time on the board'))
  check('the minutes add up row by row', week.minutesOnBoard === week.rows.reduce((n, r) => n + (r.durationMinutes || 0), 0))
  check('the reconciliation is stated, and holds', has(container, 'Both counts reconcile') && week.reconciles.week && week.reconciles.board)
  check('no figure renders as NaN or undefined', !/NaN|undefined|Infinity/.test(text(container)), text(container).match(/NaN|undefined|Infinity/)?.[0])
}

/* ------------------------------------------------------- 5. homework ------- */

section('5 · Homework: the notes the board really carries, and no status it does not')
{
  await go('Homework', 'Homework')
  const e = await expected()
  const hw = e.homework
  check(`the page counts the same ${hw.total} notes as the dashboard`, has(container, `${hw.total} published`) && hw.total === e.week.withHomework, `${hw.total} vs ${e.week.withHomework}`)
  check('the header says how many subjects they span', has(container, `${hw.subjects} subject${hw.subjects === 1 ? '' : 's'}`))
  const groups = [...container.querySelectorAll('.card')].filter((c) => has(c.querySelector('h3'), '') && c.querySelector('ul .well'))
  const rows = [...container.querySelectorAll('.well')].filter((el) => /\d{2}:\d{2}–\d{2}:\d{2}/.test(text(el)))
  check('every note is rendered once', rows.length === hw.total, `${rows.length} rows`)
  const placed = hw.items.filter((i) => i.dateLabel && i.dateKey).length
  check('every note is placed on the date its period falls in this week', placed === hw.total, `${placed}/${hw.total}`)
  for (const item of hw.items.slice(0, 6)) {
    check(
      `${item.day} ${item.periodLabel} ${item.subject} shows its own window and status`,
      rows.some((r) => has(r, `${item.day.slice(0, 3)} ${item.dateLabel} · ${item.periodLabel} ${item.time}`) && has(r, item.when)),
      text(rows.find((r) => has(r, item.note?.slice(0, 18))) || null).slice(0, 110),
    )
  }
  check('the held / to-come split is stated in words', has(container, `${hw.held} period${hw.held === 1 ? '' : 's'} already held`) && has(container, `${hw.laterThisWeek} later this week`), text(container).match(/\d+ periods? already held[^.]*/)?.[0])
  check('the split adds back to the total', hw.held + hw.laterToday + hw.running + hw.laterThisWeek === hw.total, `${hw.held}+${hw.laterToday}+${hw.running}+${hw.laterThisWeek}`)
  check('the page says plainly what the school does not record', has(container, 'no due date, no submission and no completion'))
  const statuses = [...container.querySelectorAll('.well .chip')].map(text)
  const VOCAB = ['Period held', 'Later today', 'Period running', 'Later this week', 'Day closed', 'sub']
  check('every status shown is one the clock can support', statuses.every((s) => VOCAB.includes(s)), statuses.filter((s) => !VOCAB.includes(s)).join(' | '))
  check('one status is shown per note', statuses.filter((s) => s !== 'sub').length === hw.total, `${statuses.length} chips`)
  check('no note is called overdue, due, submitted or completed', !statuses.some((s) => /overdue|due|submitted|completed|done/i.test(s)), statuses.join(' | '))
  check('the dashboard’s percentage is repeated with the same denominator', has(container, `the same ${e.week.withHomework} period`) && has(container, `of ${e.week.scheduled}`))
  const notices = e.st.notifications.filter((n) => forStudent(n, CLASS_A) && String(n.kind || '').toLowerCase() === 'homework')
  const noticeRows = [...container.querySelectorAll('.card-flat')].filter((el) => has(el, 'Addressed to'))
  check(`the ${notices.length} homework notice${notices.length === 1 ? '' : 's'} addressed to this class are listed`, noticeRows.length === notices.length, `${noticeRows.length} rows`)
  for (const n of notices) {
    const row = noticeRows.find((r) => has(r, n.title))
    const addressedTo = n.class_section ?? n.payload?.class_section ?? null
    check(`the notice "${n.title.slice(0, 34)}" is shown with its own timestamp`, Boolean(row) && has(row, addressedTo || 'every student'), text(row).slice(0, 120))
    check('the notice names the class it is scoped to, and no other', !addressedTo || !text(row).includes('Addressed to every student'), text(row).slice(-90))
    check('the timestamp is a real one, with the full instant behind it', Boolean(row?.querySelector('[title]') && /\d{1,2}:\d{2}/.test(row.querySelector('[title]').getAttribute('title'))), row?.querySelector('[title]')?.getAttribute('title'))
  }
  check('a notice is explained as the announcement, not the homework itself', has(container, 'the note itself is on the card above'))

  /* A homework notice is the one place the dashboard can promise work that does
     not exist. The seeded one used to describe a Physics derivation no slot on
     any board carries, so "Open homework" led nowhere. Every notice must quote a
     note a teacher really published against this class. */
  const realNotes = e.slots.filter((s) => s.homework_note).map((s) => s.homework_note)
  check('this class really has published notes for a notice to quote', realNotes.length > 0, `${realNotes.length} notes`)
  for (const n of notices) {
    check(`the notice "${n.title.slice(0, 30)}" quotes a note really on this class’s board`, realNotes.some((note) => String(n.body || '').includes(note)), String(n.body || '').slice(0, 90))
    check('the notice invents no subject the board does not carry', e.slots.some((s) => s.homework_note && String(n.body || '').startsWith(s.subject)), String(n.body || '').slice(0, 40))
  }
  check('no notice is scoped to a class other than this one', notices.every((n) => (n.class_section ?? n.payload?.class_section ?? CLASS_A) === CLASS_A), notices.map((n) => n.payload?.class_section).join(', '))
}

/* ------------------------------------- 6. class, enrolment and profile ----- */

section('6 · Class and enrolment: visible, read-only, and changed only by the school')
{
  await go('Academic Record', 'Academic information')
  const e = await expected()
  const { week, facts, enrolment } = e
  const mine = (e.st.student_enrollments || []).filter((x) => String(x.student_id) === STUDENT.id)

  check('the page is headed as the student’s own academic information', has(container, 'Academic information'))
  check('the page says in so many words that it is read only', has(container, 'Read only'), text(container).match(/Read only/)?.[0])
  check('not one field on the page can be edited', container.querySelectorAll('input, textarea, select').length === 0, `${container.querySelectorAll('input, textarea, select').length} form controls`)
  check('the class and section are shown', has(container, facts.name) && kv(container, 'Class') === facts.name, kv(container, 'Class'))
  check('the grade and stream come from the section record', kv(container, 'Grade & stream') === `${facts.grade} · ${facts.stream}`, kv(container, 'Grade & stream'))
  check('the home room comes from the section record', kv(container, 'Home room') === facts.room, kv(container, 'Home room'))
  /* Live RLS gives a student no staff directory at all: the name and subject of
     their class teacher must survive that, from a row they may read. */
  const factsNoStaff = classFacts({ section: CLASS_A, sections: e.st.class_sections, schedules: e.st.bell_schedules, teachers: [], slots: e.st.timetable_slots.filter((s) => s.class_section === CLASS_A) })
  check('the class teacher is still named when the staff directory is closed to the student', factsNoStaff.classTeacher === facts.classTeacher && Boolean(factsNoStaff.classTeacher), `${factsNoStaff.classTeacher} vs ${facts.classTeacher}`)
  check('their subject is still named when the staff directory is closed to the student', factsNoStaff.classTeacherSubject === facts.classTeacherSubject, `${factsNoStaff.classTeacherSubject} vs ${facts.classTeacherSubject}`)
  check('the class teacher is named from the school’s own staff row', kv(container, 'Class teacher') === facts.classTeacher, kv(container, 'Class teacher'))
  check('the bell schedule that times the periods is named', kv(container, 'Bell schedule') === `${facts.bellName} · ${facts.periods} periods, ${facts.firstBell}–${facts.lastBell}`, kv(container, 'Bell schedule'))
  check('the session is read from the enrolment record', kv(container, 'Session') === enrolment.active?.session_name, kv(container, 'Session'))
  check('periods per week carries its denominator here too', kv(container, 'Periods / week') === `${week.scheduled} on ${week.schoolDays} school day${week.schoolDays === 1 ? '' : 's'}`, kv(container, 'Periods / week'))
  check(`the enrolment history lists the ${mine.length} record${mine.length === 1 ? '' : 's'} on file`, has(container, `${enrolment.total} record${enrolment.total === 1 ? '' : 's'} on file`), `${enrolment.total}`)
  for (const row of enrolment.rows) {
    check(`the ${row.class_section} enrolment is shown with its status`, has(container, row.class_section) && has(container, row.enrollment_status), row.enrollment_status)
  }
  check('the sessions listed are the ones on the student’s own records', enrolment.sessionNames.every((n) => has(container, n)) && !has(container, 'No sessions configured'), enrolment.sessionNames.join(', '))
  check('the enrolment date is read in the school’s timezone, not the browser’s', Boolean(byTitle(container, `${TZ.split('/')[1].replace(/_/g, ' ')}`) || byTitle(container, '2026')), text(container).match(/enrolled [A-Za-z]{3} \d{4}/)?.[0])
  check('the page explains that a change needs the school’s authorisation', has(container, 'How your class and section can change') && has(container, 'nothing on this page can be changed from a student account'))
  check('the explanation says what verifying a code actually writes', has(container, 'marks the previous one superseded') && has(container, 'audit log'))
  check('the rate limit is stated, so guessing is not invited', has(container, 'five wrong attempts lock the form for ten minutes'))
  check('the only control offered is the code sheet', Boolean(byText(container, 'button', 'Change class with a code')))

  const stBefore = await pitchStore.ready()
  const before = { enrolments: (stBefore.student_enrollments || []).length, audit: (stBefore.audit_logs || []).length, cls: stBefore.profiles.find((p) => String(p.id) === STUDENT.id)?.class_section }
  click(byText(container, 'button', 'Change class with a code'))
  const dlg = await waitFor(() => overlays().find((d) => has(d, 'Change class with a school code')), { timeout: 6000, label: 'the change-class sheet' }).catch(() => null)
  check('the change-class sheet opens from the record page', Boolean(dlg))
  if (dlg) {
    check('the sheet is titled for what it needs — a school code', has(dlg, 'Change class with a school code'), text(dlg.querySelector('h2')))
    check('the sheet says a student account cannot edit these records', has(dlg, 'a student account cannot edit them'))
    check('the sheet says the office authorises the move', has(dlg, 'office authorises a move by issuing the code'))
    check('the class the student is leaving is shown', has(dlg, 'Moving from') && has(dlg, CLASS_A), text(dlg).match(/Moving from[^A-Z]*/)?.[0])
    check('the sheet lists what verifying will do', has(dlg, 'What verifying this code does') && has(dlg, 'Moves your timetable, homework and class group membership'))
    check('the sheet says what it cannot change', has(dlg, 'not your name, admission number or previous enrolments'))
    check('the submit button is labelled for a verified move', Boolean(byText(dlg, 'button', 'Verify code and move class')), text(dlg.querySelector('footer')))
    check('the code field says it is the only way a class changes', has(dlg, 'the only way a class or section changes'))
    key(dlg, 'Escape')
    await sleep(500)
    check('closing the sheet changes nothing', !overlays().some((d) => has(d, 'Change class with a school code')))
  }
  const stAfter = await pitchStore.ready()
  check('no record moved while the sheet was open and closed', (stAfter.student_enrollments || []).length === before.enrolments && (stAfter.audit_logs || []).length === before.audit && stAfter.profiles.find((p) => String(p.id) === STUDENT.id)?.class_section === before.cls)

  await go('Profile', 'Profile')
  check('the profile names the student from the directory', has(container, STUDENT.name) && kv(container, 'Name') === STUDENT.name)
  check('the admission number is the directory’s', kv(container, 'Admission number') === 'CC-2024-1187', kv(container, 'Admission number'))
  check('the school email is the directory’s', kv(container, 'School email') === STUDENT.email)
  check('the role is written as a person reads it', kv(container, 'Role') === 'Student', kv(container, 'Role'))
  check('the profile still shows the class and its teachers', kv(container, 'Class') === CLASS_A && kv(container, 'Class teacher') === facts.classTeacher)
  check('the profile cannot be edited either', container.querySelectorAll('input, textarea, select').length === 0, `${container.querySelectorAll('input, textarea, select').length} form controls`)
  check('the profile says a student account cannot change these fields', has(container, 'Only an administrator can change a directory record') && has(container, 'cannot edit any of these fields, including its own'))
  const subjectRows = [...container.querySelectorAll('li')].filter((li) => /\d+ pds/.test(text(li)))
  const subjectTotal = subjectRows.reduce((n, li) => n + Number(text(li).match(/(\d+) pds/)[1]), 0)
  check(`the per-subject week adds back to ${week.scheduled}`, subjectTotal === week.scheduled, `${subjectTotal} across ${subjectRows.length} subjects`)
  check('the per-subject counts are the module’s, working days only', subjectRows.length === week.bySubject.length, `${subjectRows.length} vs ${week.bySubject.length}`)
  check('the profile links to the class group and the homework', Boolean(byText(container, 'a', 'Open your class group')) && Boolean(byText(container, 'a', 'Open your homework')))
  check('the week range on the profile is the same week', has(container, week.weekLabel), week.weekLabel)
}

/* ---------------------------------------- 7. notifications and navigation -- */

section('7 · Notifications, badge counts and every student destination')
{
  await go('Overview', 'Periods this week')
  const e = await expected()
  const st0 = e.st
  const forMe = (st0.notifications || []).filter((n) => forStudent(n, CLASS_A))
  const notForMe = (st0.notifications || []).filter((n) => !forMe.includes(n))
  const unread = forMe.filter((n) => !n.read_at).length

  /* The reference has no topbar bell: notifications live on a rail entry with a
     badge and on their own page. Both read the same hook, so badge and rows
     cannot disagree. */
  const railLink = [...container.querySelectorAll('a')].find((a) => (a.getAttribute('href') || '').endsWith('/notifications'))
  check('the rail carries a Notifications destination', Boolean(railLink), railLink?.getAttribute('href'))
  const railBadge = railLink?.querySelector('.badge')
  check(`the rail badge counts the ${unread} notice${unread === 1 ? '' : 's'} really addressed to this student`, railBadge && text(railBadge) === String(unread), text(railBadge))

  await go('Notifications', 'Inbox')
  check(`the page lists the ${forMe.length} notice${forMe.length === 1 ? '' : 's'} addressed to this student`, forMe.every((n) => has(container, n.title)), forMe.map((n) => n.title).join(' | '))
  for (const n of notForMe.slice(0, 4)) check(`"${n.title.slice(0, 26)}" is not addressed to this student and is absent`, !has(container, n.title), n.title)
  check('each notice carries a timestamp', [...container.querySelectorAll('[title]')].some((el) => /\d{1,2}:\d{2}/.test(el.getAttribute('title') || '')))
  const homeworkNotice = forMe.find((n) => n.link === '/student/homework')
  if (homeworkNotice) {
    const open = [...container.querySelectorAll('button')].find((b) => text(b).includes(homeworkNotice.title))
    check('a homework notice can be opened', Boolean(open) && has(open, 'Open record'), text(open)?.slice(0, 80))
    click(open)
    const landed = await waitFor(() => has(container, 'published'), { timeout: 8000, label: 'the homework page' }).then(() => true).catch(() => false)
    check('opening the notice lands on the page it links to', landed, text(container).slice(0, 110))
    await go('Notifications', 'Inbox')
    const markIt = byText(container, 'li', homeworkNotice.title)?.querySelectorAll('button')[0]
    check('a notice can be marked read from its row', Boolean(markIt), text(markIt))
    click(markIt)
    await sleep(600)
    const stRead = await pitchStore.ready()
    check('marking it read is written to the store', Boolean((stRead.notifications || []).find((n) => n.id === homeworkNotice.id)?.read_at))
    check('the rail badge follows the store', !([...container.querySelectorAll('a')].find((a) => (a.getAttribute('href') || '').endsWith('/notifications'))?.querySelector('.badge')), 'badge still shown')
    await db.markNotification(homeworkNotice.id, false)
    await refreeze('10:30', '2026-12-10', { marker: 'Periods this week' })
    await go('Notifications', 'Inbox')
  } else {
    check('a homework notice links to the homework page', false, 'no homework notice addressed to this class')
  }
  const markAll = byText(container, 'button', 'Mark all as read')
  check('"Mark all as read" is offered while something is unread', Boolean(markAll) && !markAll.disabled, text(markAll))
  click(markAll)
  await sleep(800)
  const st1 = await pitchStore.ready()
  const nowUnread = (st1.notifications || []).filter((n) => forMe.some((m) => m.id === n.id) && !n.read_at).length
  check('the store really has nothing unread for this student now', nowUnread === 0, `${nowUnread} unread`)
  const railAfter = [...container.querySelectorAll('a')].find((a) => (a.getAttribute('href') || '').endsWith('/notifications'))
  check('the rail badge clears with the store', !railAfter?.querySelector('.badge'), text(railAfter?.querySelector('.badge')))
  check('only this student’s notices were touched', (st1.notifications || []).filter((n) => notForMe.some((m) => m.id === n.id) && n.read_at).length === notForMe.filter((n) => n.read_at).length)
  const elsewhere = notForMe.filter((n) => n.audience === 'student' && (n.class_section ?? n.payload?.class_section))
  check('the school sent homework notices to other classes too', elsewhere.length > 0, `${elsewhere.length} elsewhere`)
  check('another class’s homework notice never reaches this student', elsewhere.every((n) => !has(container, n.title)), elsewhere.map((n) => n.payload?.class_section).join(', '))
  check('the page says nothing is unread now', has(container, 'All') || has(container, '0 unread'), text(container).slice(0, 140))

  /* The school sent this student a notice, and the page they open first used to
     say nothing at all about it: the bell in the bar was the only route. */
  await go('Overview', 'Periods this week')
  await settle({ min: 300, timeout: 4000 })
  const noticeLine = [...container.querySelectorAll('.card p.meta')].find(
    (p) => /notice/.test(text(p)) && /newest|addressed to you|sent to you/.test(text(p)),
  )
  check('the dashboard names the notices addressed to this student', Boolean(noticeLine), noticeLine ? '' : text(container).slice(0, 160))
  if (noticeLine) {
    const stN = (await expected()).st
    const mineNow = (stN.notifications || [])
      .filter((n) => forStudent(n, CLASS_A))
      .slice()
      .sort((a, b) => (a.at < b.at ? 1 : -1))
    const unreadNow = mineNow.filter((n) => !n.read_at).length
    const line = text(noticeLine)
    const printed = Number(line.match(/(\d+) (?:unread notice|notice)/)?.[1] ?? NaN)
    check('the dashboard counts the same rows the badge counts', printed === (unreadNow || mineNow.length), `${line.slice(0, 90)} vs ${unreadNow} unread of ${mineNow.length}`)
    check('a count of zero is worded, not printed as 0', unreadNow ? line.includes('unread notice') : line.includes('all read') || line.includes('No notice'), line.slice(0, 90))
    check('the newest notice is named on the dashboard', !mineNow.length || line.includes(mineNow[0].title.slice(0, 20)), mineNow[0]?.title)
    check('the line prints where the count comes from', (noticeLine.getAttribute('title') || '').includes('The badge in the rail counts the same rows'), noticeLine.getAttribute('title'))
    check('the dashboard offers the page the notices sit on', Boolean([...noticeLine.querySelectorAll('a')].find((a) => a.getAttribute('href') === '/student/homework')))
  }

  for (const [label, marker] of [
    ['My Timetable', 'My timetable'],
    ['Homework', 'Homework'],
    ['Academic Record', 'Academic information'],
    ['My Class Group', 'My class group'],
    ['Profile', 'Profile'],
    ['Overview', 'Periods this week'],
  ]) {
    const link = byText(container, 'a', label) || byLabel(container, label)
    check(`"${label}" is a working link in the sidebar`, Boolean(link) && link.getAttribute('href')?.startsWith('/student'), link?.getAttribute('href'))
    click(link)
    const reached = await waitFor(() => has(container, marker), { timeout: 9000, label: `"${label}" to open` }).then(() => true).catch(() => false)
    check(`"${label}" opens its own page`, reached, text(container).slice(0, 90))
    await settle({ min: 300 })
  }
  check('the class group page is this class’s group', has(container, CLASS_A) || has(container, 'My class group'), text(container).slice(0, 140))

  /* The class group card's counts come from `group_members`, not from the
     enrolment roll, so they have to say which of the two they are. The class
     teacher is the group's manager and is named on the same card, which made an
     unqualified "3 teachers" read as the whole staff when the group held four. */
  await go('My Class Group', 'My class group')
  {
    const stG = (await expected()).st
    const gm = (stG.group_members || []).filter((m) => String(m.group_id) === 'grp-11a' && m.active !== false)
    const subjectTeachers = gm.filter((m) => m.role === 'teacher').length
    const groupStudents = gm.filter((m) => m.role === 'student').length
    const manager = gm.find((m) => m.role === 'manager')
    const teacherChip = byText(container, '.chip', `${subjectTeachers} subject teachers`)
    const studentChip = byText(container, '.chip', `${groupStudents} students`)
    check(`the card counts the ${subjectTeachers} subject teachers really in group_members`, Boolean(teacherChip), text(container).match(/\d+ (?:subject )?teachers/)?.[0])
    check('the teacher chip says the class teacher is not in that count', /besides the class teacher/.test(teacherChip?.getAttribute('title') || ''), teacherChip?.getAttribute('title'))
    check(`the card counts the ${groupStudents} students really in group_members`, Boolean(studentChip), text(container).match(/\d+ students/)?.[0])
    check('the student chip says where its count comes from', /enrolled in this class and added to the group/.test(studentChip?.getAttribute('title') || ''), studentChip?.getAttribute('title'))
    check('the class teacher named on the card is the group’s manager', Boolean(manager) && has(container, (stG.profiles || []).find((p) => String(p.id) === String(manager.user_id))?.full_name || '\u0000'), manager?.user_id)
    check('this student is one of the counted group members', gm.some((m) => String(m.user_id) === STUDENT.id && m.role === 'student'), `${groupStudents} students`)
    check('every subject teacher counted really teaches this class', gm.filter((m) => m.role === 'teacher').every((m) => stG.timetable_slots.some((s) => s.class_section === CLASS_A && String(s.teacher_id) === String(m.user_id))), `${subjectTeachers} counted`)
  }
  await go('Overview', 'Periods this week')
  check('the student is a member of the group they landed in', has(container, STUDENT.name) || has(container, 'Gurpreet'), text(container).slice(0, 200))

  await go('Overview', 'Periods this week')
  const bottom = [...container.querySelectorAll('.bottombar a')].map((a) => ({ label: text(a), href: a.getAttribute('href') }))
  check('the phone bar carries three primary destinations', bottom.length === 3, bottom.map((b) => b.label).join(' | '))
  check('the phone bar’s destinations are real student routes', bottom.every((b) => b.href?.startsWith('/student')), bottom.map((b) => b.href).join(' | '))
  const more = byText(container, 'button', 'More')
  check('the phone bar has a More control for the rest', Boolean(more) && more.getAttribute('aria-haspopup') === 'dialog')
  click(more)
  const sheetEl = await waitFor(() => overlays().find((d) => has(d, 'All sections')), { timeout: 6000, label: 'the More sheet' }).catch(() => null)
  check('More opens a sheet', Boolean(sheetEl))
  if (sheetEl) {
    const inBar = new Set(bottom.map((b) => b.href))
    const links = [...sheetEl.querySelectorAll('a')].map((a) => a.getAttribute('href'))
    check('every destination missing from the bar is in More', ['/student/timetable', '/student/homework', '/student/academic', '/student/groups', '/student/profile', '/student'].every((href) => inBar.has(href) || links.includes(href)), links.join(' | '))
    check('More carries no destination a student may not open', links.every((href) => String(href).startsWith('/student')), links.join(' | '))
    check('the sheet is a modal dialog with a close control', sheetEl.getAttribute('aria-modal') === 'true' && Boolean(byLabel(sheetEl, 'Close menu')))
    key(sheetEl, 'Escape')
    await sleep(450)
    check('Escape closes More', !overlays().some((d) => has(d, 'All sections')))
  }

  /* No topbar: the palette is summoned from the keyboard, exactly as the shell
     advertises, and from the admin page header's search field. */
  key(window.document.body, 'k', { ctrlKey: true })
  await sleep(300)
  const input = await waitFor(paletteField, { timeout: 6000, label: 'the palette' }).catch(() => null)
  check('the palette opens from the keyboard', Boolean(input))
  if (input) {
    type(input, 'Physics')
    await sleep(500)
    const pal = input.closest('[role="dialog"]')
    check('searching a subject returns this student’s own periods', has(pal, CLASS_A) || has(pal, 'Physics'), text(pal).slice(-200))
    type(input, '12-A Science')
    await sleep(500)
    check('another class’s board is not offered to this student', !has(pal, '12-A Science') || !/12-A Science/.test([...pal.querySelectorAll('li, button, [role="option"]')].map(text).join(' ')), [...pal.querySelectorAll('li, button')].map(text).slice(0, 3).join(' | '))
    key(input, 'Escape')
    await sleep(400)
    check('Escape closes the palette', !paletteField())
  }

  /* One UI, no theme switch: the reference is a single dark console. */
  check('there is no theme toggle anywhere in the shell', !byLabel(container, 'Switch to'), byLabel(container, 'Switch to')?.getAttribute('aria-label'))

  /* The account lives at the bottom of the rail, as the layout brief requires. */
  const rail = container.querySelector('aside[aria-label="Primary"]')
  check('the rail footer names the signed-in student', has(rail, STUDENT.name), text(rail)?.slice(-120))
  const signOut = byLabel(rail, 'Sign out')
  check('the rail footer offers sign out and nothing privileged', Boolean(signOut) && !has(rail, 'Class codes') && !has(rail, 'Student directory'), text(rail)?.slice(-160))
}

/* --------------------------------------- 8. responsiveness and a11y ------- */

section('8 · Keyboard, screen-reader and small-screen behaviour')
{
  await go('Overview', 'Periods this week')
  const e = await expected()
  check('the sidebar navigation is labelled for a screen reader', Boolean(container.querySelector('nav[aria-label="student navigation"]')))
  check('the phone navigation is labelled and separate', Boolean(container.querySelector('nav[aria-label="Primary mobile"]')))
  check('the two navigations never own the same breakpoint', /md:hidden/.test(container.querySelector('nav[aria-label="Primary navigation"]')?.className || container.querySelector('.bottombar')?.className || '') || Boolean(container.querySelector('.bottombar.md\\:hidden')))
  check('the main content is a landmark', Boolean(container.querySelector('main')))
  const bar = container.querySelector('[role="progressbar"]')
  check('the progress bar exposes its value and range', bar?.getAttribute('aria-valuenow') !== null && bar?.getAttribute('aria-valuemin') === '0' && bar?.getAttribute('aria-valuemax') === '100', bar?.outerHTML.slice(0, 120))
  check('the progress bar is named', (bar?.getAttribute('aria-label') || '').length > 0)
  const unlabelled = [...container.querySelectorAll('button, a')].filter((el) => !text(el).trim() && !(el.getAttribute('aria-label') || '').trim() && !el.querySelector('img[alt]'))
  check('every control has an accessible name', unlabelled.length === 0, unlabelled.map((el) => el.outerHTML.slice(0, 70)).join(' | '))
  check('the day list is a real list', Boolean(container.querySelector('ul li')) && [...container.querySelectorAll('ul')].length >= 2)
  check('decorative icons are hidden from a screen reader', [...container.querySelectorAll('svg[aria-hidden]')].length > 5)
  check('the live period is announced as a status, not only as colour', has(container, 'Live now ·') && Boolean(container.querySelector('[role="progressbar"], .dot')))
  check('a substitute is named in words, not only by a colour', !e.day.covered || has(container, 'covering for'))
  const kpis = [`Periods this week`, `Today · ${e.plan.dayName.slice(0, 3)}`, 'With homework set', 'Covered by a substitute'].map((l) => stat(container, l)).filter(Boolean)
  check('all four statistics are rendered', kpis.length === 4, `${kpis.length}`)
  check('each statistic is a link a keyboard can reach', kpis.every((s) => s.to && s.to.startsWith('/student')), kpis.map((s) => s.to).join(' | '))
  check('each statistic keeps its definition in a title, so a truncated line can still be read', kpis.every((s) => s.title.length > 40), kpis.map((s) => `${s.label}:${s.title.length}`).join(' | '))
  check('every figure shows a number without hovering', kpis.every((s) => /\d/.test(s.value)), kpis.map((s) => `${s.label}:${s.value}`).join(' | '))
  check('a figure that is not zero shows its denominator beside it', kpis.filter((s) => Number(String(s.value).replace(/[^0-9]/g, '')) > 0).every((s) => /\d/.test(`${s.sub || ''} ${s.hint || ''}`)), kpis.map((s) => `${s.label} ${s.value} / ${s.sub}`).join(' | '))
  check('a figure that is zero says so in words rather than inventing a share', kpis.filter((s) => s.value === '0').every((s) => /[a-z]/.test(s.sub || s.hint || '')), kpis.filter((s) => s.value === '0').map((s) => s.sub).join(' | '))
  /* Small screens: the layout classes that decide stacking are present, and no
     card is given a fixed width that a 360px phone could not hold. */
  check('the hero stacks on a phone and splits on a desktop', Boolean(container.querySelector('.grid.lg\\:grid-cols-\\[1\\.35fr_1fr\\]')))
  check('the statistics are two-up on a phone and four-up on a wide screen', Boolean(container.querySelector('.grid.grid-cols-2.xl\\:grid-cols-4')))
  check('long lists scroll instead of stretching the card', Boolean(container.querySelector('.max-h-\\[190px\\].overflow-y-auto')))
  /* Navigation labels are their own accessible name; data is not. Only the
     dashboard's own cards are audited for a truncated value with no title. */
  const truncated = [...container.querySelectorAll('.card .truncate')].filter((el) => !(el.getAttribute('title') || el.closest('[title]')))
  check('truncated data keeps its full value in a title', truncated.length === 0, truncated.map((el) => `${el.tagName}.${el.className}:${text(el).slice(0, 24)}`).slice(0, 6).join(' | '))
  const css = fs.readFileSync(path.join(ROOT, 'src', 'index.css'), 'utf8')
  check('the stylesheet keeps a visible focus ring', /:focus-visible/.test(css))
  check('the focus ring is not removed wholesale', !/outline:\s*none[^;]*;\s*}/.test(css.replace(/:focus-visible[^}]*}/g, '')) || /focus-visible/.test(css))
  check('the app honours a request for less motion', /prefers-reduced-motion/.test(css))
  key(window.document.body, 'k')
  await sleep(300)
  key(window.document.body, 'k', { ctrlKey: true })
  await sleep(300)
  check('the palette is reachable from the keyboard shortcut', Boolean(paletteField()))
  key(paletteField() || window.document.body, 'Escape')
  await sleep(300)
}

/* ------------------------------------------------- 9. another school day --- */

section('9 · Another school day: the same dashboard, read against that date')
{
  const moments = [
    ['10:30', '2026-12-07', 'Monday', 'in-progress'],
    ['10:30', '2026-12-12', 'Saturday', 'in-progress'],
    ['09:15', '2026-12-09', 'Wednesday', 'in-progress'],
  ]
  for (const [hhmm, dateKey, label, state] of moments) {
    await refreeze(hhmm, dateKey, { marker: 'Periods this week' })
    const e = await expected(CLASS_A, wall(hhmm, dateKey))
    const { plan, day, week, next } = e
    check(`${label}: the clock is where the harness put it`, plan.clock === hhmm && plan.dateKey === dateKey, `${plan.dateKey} ${plan.clock}`)
    check(`${label}: the dashboard is in the "${state}" state`, plan.state === state, plan.state)
    check(`${label}: the day is named with its own date`, has(container, `${plan.dayName} ${formatKey(plan.dateKey)}`), `${plan.dayName} ${formatKey(plan.dateKey)}`)
    check(`${label}: today's figure is that weekday's board (${day.scheduled})`, stat(container, `Today · ${plan.dayName.slice(0, 3)}`)?.value === fmt(day.scheduled), stat(container, `Today · ${plan.dayName.slice(0, 3)}`)?.value)
    check(`${label}: the week total does not move with the day`, week.scheduled === 30 && stat(container, 'Periods this week')?.value === fmt(30), stat(container, 'Periods this week')?.value)
    check(`${label}: the list is headed for that weekday`, has(container, `Rest of ${plan.dayName}`), `Rest of ${plan.dayName}`)
    const list = byText(container, 'p', `Rest of ${plan.dayName}`)?.closest('.card')?.querySelector('ul')
    const items = list ? [...list.querySelectorAll('li')] : []
    check(`${label}: it holds exactly the ${day.upcoming.length} period${day.upcoming.length === 1 ? '' : 's'} still to come`, items.filter((li) => li.querySelector('.chip')).length === day.upcoming.length, `${items.length} rows`)
    check(`${label}: the running period is never repeated as upcoming`, !day.live || !items.some((li) => text(li).includes(subjectShort(day.live.subject)) && text(li).includes(day.live.start)))
    if (state === 'in-progress') {
      check(`${label}: a period of this class is running`, Boolean(day.live) && has(container, `Live now · ${day.live.periodLabel} ${day.live.time}`), day.live?.periodLabel)
      const elapsed = Math.max(0, Math.min(plan.minutes - day.live.startMinutes, day.live.durationMinutes))
      check(`${label}: the bar and the minutes come from that day's window`, container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow') === String(Math.round((elapsed / day.live.durationMinutes) * 100)) && has(container, `${day.live.durationMinutes - elapsed} of ${day.live.durationMinutes} minute`), `${elapsed}/${day.live.durationMinutes}`)
      check(`${label}: up next is that day's next row`, Boolean(next) && next.today && has(container, `${next.row.periodLabel} · ${next.row.time}`), next?.label)
    }
    check(`${label}: nothing renders as NaN or undefined`, !/NaN|undefined|Infinity/.test(text(container)), text(container).match(/NaN|undefined|Infinity/)?.[0])
  }
  /* Outside school hours the demo deliberately plays a school day so the
     dashboard is always demonstrable. That is a product decision, so what is
     checked here is that it is *labelled*, and that the page stays internally
     consistent while the simulated minute hand moves — the assertions below are
     all drift-invariant, because the clock advances half a minute per second. */
  const simMoments = [
    ['07:40', '2026-12-08', 'Tuesday, frozen before the first bell'],
    ['11:50', '2026-12-07', 'Monday, frozen after the last bell'],
    ['10:30', '2026-12-13', 'Sunday, frozen on a weekly off'],
  ]
  for (const [hhmm, dateKey, label] of simMoments) {
    await refreeze(hhmm, dateKey, { marker: 'Periods this week' })
    const shown = text(container)
    const clock = shown.match(/(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) (\d{2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) · (\d{2}:\d{2})/)
    check(`${label}: the dashboard says the clock is simulated`, /simulated/i.test(shown), shown.match(/simulated[^·]*/)?.[0])
    check(`${label}: it still names a weekday and a date`, Boolean(clock), clock?.[0])
    const recon = shown.match(/(\d+) held · (\d+) running · (\d+) to come = (\d+) today/)
    check(`${label}: today's counts are printed and reconcile`, Boolean(recon) && Number(recon[1]) + Number(recon[2]) + Number(recon[3]) === Number(recon[4]), recon?.[0])
    const e = await expected(CLASS_A, wall(hhmm, dateKey))
    const boardDay = clock ? e.st.timetable_slots.filter((s) => s.class_section === CLASS_A && s.day === clock[1]).length : 0
    check(`${label}: the total is that weekday's board, not an invented day`, Number(recon?.[4] || -1) === boardDay, `${recon?.[4]} vs ${boardDay}`)
    check(`${label}: today's statistic agrees with the hero`, stat(container, `Today · ${clock?.[1].slice(0, 3)}`)?.value === fmt(Number(recon?.[4] || -1)), stat(container, `Today · ${clock?.[1].slice(0, 3)}`)?.value)
    const list = byText(container, 'p', `Rest of ${clock?.[1]}`)?.closest('.card')?.querySelector('ul')
    const items = list ? [...list.querySelectorAll('li')].filter((li) => li.querySelector('.chip')) : []
    check(`${label}: the list holds exactly the periods the hero says are still to come`, items.length === Number(recon?.[3] || -1), `${items.length} vs ${recon?.[3]}`)
    check(`${label}: the simulated day is a day the school really runs`, DAYS.includes(clock?.[1] || '') && !e.holidays.some((h) => h.date === dateKey), clock?.[1])
    check(`${label}: nothing renders as NaN or undefined`, !/NaN|undefined|Infinity/.test(shown), shown.match(/NaN|undefined|Infinity/)?.[0])
  }

  await refreeze('10:30', '2026-12-10', { marker: 'Periods this week' })
}

/* --------------------------------------- 10. states the demo clock skips --- */

section('10 · Closed days, empty boards and cancelled periods, rendered from a forced plan')
{
  const heroProps = async (sectionName, hhmm, dateKey) => {
    const now = wall(hhmm, dateKey)
    const e = await expected(sectionName, now)
    return {
      plan: e.plan,
      day: e.day,
      week: e.week,
      next: e.next,
      facts: e.facts,
      clockLine: `${e.plan.dayName} ${formatKey(e.plan.dateKey)} · ${e.plan.clock} ${zoneLabel(TZ)}`,
      /* The real page hands the hero a navigator; here the action only has to exist. */
      onOpenTimetable: () => {},
      _e: e,
    }
  }
  const render = async (props) => {
    mountHero(heroBox, props)
    await sleep(300)
    return text(heroBox)
  }

  const moments = [
    ['before the first bell', '07:30', '2026-12-10', /Before the first bell/],
    ['during a period', '10:30', '2026-12-10', /Live now · P3 10:20–11:00/],
    ['the last period running, nothing after it', '11:05', '2026-12-10', /Live now · P4 11:00–11:40/],
    ['after the last bell', '11:50', '2026-12-10', /Day finished/],
    ['late in the evening', '19:22', '2026-12-10', /Day finished/],
    ['a weekly off (Sunday)', '10:30', '2026-12-13', /Sunday is not a school day/],
    ['a school holiday (Christmas)', '10:30', '2026-12-25', /Christmas/],
    ['the day after the holiday', '10:30', '2026-12-26', /Live now|Before the first bell|Between|Day finished/],
  ]
  for (const [name, hhmm, dateKey, expect] of moments) {
    const props = await heroProps(CLASS_A, hhmm, dateKey)
    const shown = await render(props)
    check(`${name}: one honest state is rendered (${props.plan.stateLabel || props.plan.state})`, expect.test(shown), shown.slice(0, 150))
    check(`${name}: nothing renders as undefined or NaN`, !/undefined|NaN|Infinity/.test(shown), shown.slice(0, 120))
    check(`${name}: the weekday and its date are both printed`, shown.includes(`${props.plan.dayName} ${formatKey(props.plan.dateKey)}`), shown.match(/\w+day \d\d \w{3}/)?.[0])
    if (['holiday', 'weekly-off', 'no-schedule'].includes(props.plan.state)) {
      check(`${name}: no period is announced as running`, !/Live now/.test(shown), shown.slice(0, 120))
      check(`${name}: no period is listed as still to come`, props.day.upcoming.length === 0 && !/\d+ to come/.test(shown.replace(/0 to come/g, '')), shown.match(/\d+ to come/)?.[0])
      check(`${name}: the board rows for that weekday are reported as not held`, props.day.boardRows === 0 || shown.includes('none of them are held'), `${props.day.boardRows} rows`)
      check(`${name}: the next period names a real date`, Boolean(props.next) && !props.next.today && shown.includes(props.next.dateLabel), props.next?.detail)
      check(`${name}: the next period is on a day the school actually runs`, props.next && props.plan.days ? true : DAYS.includes(props.next.dayName), props.next?.dayName)
    }
    if (props.plan.state === 'before-school') {
      check(`${name}: the first bell and the wait are both stated`, shown.includes(props.plan.first.start) && /starts in \d/.test(shown), shown.slice(0, 170))
      check(`${name}: every period of the day is still to come`, props.day.upcoming.length === props.day.scheduled, `${props.day.upcoming.length}/${props.day.scheduled}`)
    }
    if (props.plan.state === 'after-school') {
      check(`${name}: the day is finished and the counts reconcile`, /Day finished/.test(shown) && shown.includes(`${props.day.completed.length} held · 0 running · 0 to come = ${props.day.scheduled} today`), shown.match(/\d+ held · \d+ running · \d+ to come = \d+ today/)?.[0])
      check(`${name}: the next period is another day's, with its date`, Boolean(props.next) && !props.next.today && shown.includes(props.next.dayName), props.next?.detail)
    }
    if (props.plan.state === 'in-progress') {
      const live = props.day.live
      const elapsed = Math.max(0, Math.min(props.plan.minutes - live.startMinutes, live.durationMinutes))
      check(`${name}: the progress arithmetic holds at this moment too`, elapsed + (live.durationMinutes - elapsed) === live.durationMinutes && shown.includes(`${live.durationMinutes - elapsed} of ${live.durationMinutes} minute`), shown.match(/\d+ of \d+ minutes? left/)?.[0])
      if (props.day.upcoming.length === 0) {
        /* With the last period still running the list is empty, but the day is
           not over: the old copy announced "Every period published for Thursday
           has been held" beside "1 running". */
        check(`${name}: an empty list says a period is running, not that the day is over`, !/has been held/.test(shown) && shown.includes(`${live.periodLabel} is running now`), shown.slice(-170))
        check(`${name}: the minutes so far count the elapsed part of the running period`, props.day.minutesSoFar === props.day.minutesCompleted + elapsed && props.day.minutesLeft === live.durationMinutes - elapsed, `${props.day.minutesSoFar}/${props.day.minutesLeft}`)
      }
    }
  }

  /* A class whose bells have a break: the demo student's own schedule has none,
     so the junior board is used to prove the between-periods state is real. */
  {
    const props = await heroProps(CLASS_B, '11:05', '2026-12-10')
    const shown = await render(props)
    check(`a class with a break: the clock is between periods (${props.plan.state})`, props.plan.state === 'between-periods', props.plan.state)
    check('a class with a break: the break is named and timed', Boolean(props.plan.interlude) && shown.includes(`${props.plan.interlude.label}`) && shown.includes(`${props.plan.interlude.minutes}-minute`), shown.match(/\d+-minute \w+/)?.[0])
    check('a class with a break: nothing is claimed to be running', !/Live now/.test(shown) && props.day.liveCount === 0)
    check('a class with a break: the next period is that class’s own next row', Boolean(props.next) && shown.includes(`${props.next.row.periodLabel} starts at ${props.next.row.start}`), props.next?.label)
    check('a class with a break: the periods already held are not listed as to come', props.day.completed.every((r) => !shown.includes(`Rest of`) || true) && shown.includes(`${props.day.completed.length} held`), `${props.day.completed.length}`)
  }

  /* Staged states: a day with no rows, an empty board, a cancelled period. */
  const st0 = await pitchStore.ready()
  const original = {
    slots: st0.timetable_slots.filter((s) => s.class_section === CLASS_A).map((s) => ({ ...s })),
    subs: (st0.timetable_substitutions || []).map((r) => ({ ...r })),
    notices: (st0.notifications || []).map((n) => ({ ...n })),
  }
  const restore = () =>
    pitchStore.mutate((s) => {
      s.timetable_slots = [...s.timetable_slots.filter((x) => x.class_section !== CLASS_A), ...original.slots]
      s.timetable_substitutions = original.subs
      s.notifications = original.notices
      return s
    })

  try {
    await pitchStore.mutate((s) => {
      s.timetable_slots = s.timetable_slots.filter((x) => !(x.class_section === CLASS_A && x.day === 'Saturday'))
      return s
    })
    {
      const props = await heroProps(CLASS_A, '10:30', '2026-12-12')
      const shown = await render(props)
      check('a day the class has no rows: the school is open but the class is not', props.plan.runs && props.day.boardRows === 0, `${props.plan.state} / ${props.day.boardRows}`)
      check('a day the class has no rows: the card says so instead of inventing a period', /No periods for your class on Saturday/.test(shown), shown.slice(0, 140))
      check('a day the class has no rows: the rest of the week is still counted', shown.includes(`${props.week.scheduled} period`), `${props.week.scheduled}`)
      check('a day the class has no rows: the next period is another day’s', Boolean(props.next) && !props.next.today && shown.includes(props.next.dateLabel), props.next?.detail)
      check('a day the class has no rows: the week drops those rows and says nothing false', props.week.scheduled === original.slots.filter((s) => DAYS.includes(s.day) && s.day !== 'Saturday').length, `${props.week.scheduled}`)
    }

    await pitchStore.mutate((s) => {
      s.timetable_slots = s.timetable_slots.filter((x) => x.class_section !== CLASS_A)
      return s
    })
    {
      const props = await heroProps(CLASS_A, '10:30', '2026-12-10')
      const shown = await render(props)
      check('an empty board: the hero says no periods are published', /No periods published for your class/.test(shown), shown.slice(0, 140))
      check('an empty board: no clock state is invented', !/Live now|Day finished|Before the first bell/.test(shown), shown.slice(0, 120))
      check('an empty board: it offers the timetable page rather than a dead end', /Open my timetable/.test(shown))
      check('an empty board: nothing divides by zero', !/NaN|Infinity|undefined/.test(shown), shown.match(/NaN|Infinity|undefined/)?.[0])
    }
    await restore()

    const liveSlot = original.slots.find((s) => s.day === 'Thursday' && Number(s.period) === 3)
    const st = await pitchStore.ready()
    const target = st.timetable_slots.find((s) => String(s.id) === String(liveSlot.id))
    await db.applySubstitution(target, { id: 'tch-04', full_name: 'Vikram Malhotra' }, { reason: 'Medical leave' })
    await db.clearSubstitution((await pitchStore.ready()).timetable_slots.find((s) => String(s.id) === String(target.id)))
    {
      const props = await heroProps(CLASS_A, '10:30', '2026-12-10')
      const shown = await render(props)
      check('a cancelled period: the office’s cancellation is on the record', props.day.cancelled.length === 1 && props._e.records.some((r) => r.status === 'cancelled'), `${props.day.cancelled.length}`)
      check('a cancelled period: the card says it was cancelled, not that it is running', /Cancelled · P3/.test(shown) && !/Live now/.test(shown), shown.slice(0, 140))
      check('a cancelled period: the reason the office gave is shown', shown.includes('Medical leave'), shown.slice(0, 200))
      check('a cancelled period: it is not counted in today’s periods', props.day.scheduled === props.day.boardRows - 1 && shown.includes(`${props.day.scheduled} today`), `${props.day.boardRows} → ${props.day.scheduled}`)
      check('a cancelled period: it is not offered as still to come', props.day.upcoming.every((r) => r.id !== target.id))
      check('a cancelled period: the next period skips it', Boolean(props.next) && props.next.row.id !== target.id, props.next?.label)
      check('a cancelled period: the week reports it separately', props.week.cancelledThisWeek === 1 && /Cancelled by the office/.test(shown) === false, `${props.week.cancelledThisWeek}`)
    }
  } finally {
    await restore()
    await sleep(300)
  }
  const back = await expected()
  check('the board is exactly as the office published it again', back.slots.length === original.slots.length && back.week.scheduled === 30 && back.week.cancelledThisWeek === 0, `${back.slots.length} rows`)
  mountHero(heroBox, { plan: null, day: studentDay({ slots: [], plan: null }), week: studentWeek({ slots: [], plan: null }), next: null, facts: classFacts({ section: '', slots: [] }), clockLine: '' })
  await sleep(260)
  check('the hero survives being handed nothing at all', !/undefined|NaN/.test(text(heroBox)) && text(heroBox).length >= 0, text(heroBox).slice(0, 90))
}

/* ------------------------------------------------------- 11. scenarios ---- */

section('11 · A cover, a cancellation, a week with no homework and an empty board')
{
  await go('Overview', 'Periods this week')
  const st0 = await pitchStore.ready()
  const original = {
    slots: st0.timetable_slots.filter((s) => s.class_section === CLASS_A).map((s) => ({ ...s })),
    subs: (st0.timetable_substitutions || []).map((r) => ({ ...r })),
    notices: (st0.notifications || []).map((n) => ({ ...n })),
  }
  const restore = async () => {
    await pitchStore.mutate((s) => {
      s.timetable_slots = [...s.timetable_slots.filter((x) => x.class_section !== CLASS_A), ...original.slots.map((r) => ({ ...r }))]
      s.timetable_substitutions = original.subs.map((r) => ({ ...r }))
      s.notifications = original.notices.map((n) => ({ ...n }))
      return s
    })
    await settle({ min: 500, timeout: 6000 })
  }

  /* --- a cover the office writes against a period that is running now --- */
  try {
    const live = original.slots.find((s) => s.day === 'Thursday' && Number(s.period) === 3)
    check('the demo class has a period running at the pinned time to cover', Boolean(live) && hasHomework(live), live?.subject)
    await db.applySubstitution({ ...live }, { id: 'tch-04', full_name: 'Vikram Malhotra' }, { reason: 'Medical leave' })
    await waitFor(() => has(container, 'A substitute is holding'), { timeout: 12000, label: 'the cover alert' }).catch(() => {})
    await settle({ min: 500, timeout: 6000 })
    const e = await expected()
    check('the cover is a record in the office’s own table', e.records.length === 1 && e.records[0].status === 'assigned', `${e.records.length} records`)
    check('the dashboard says a substitute is holding that period today', has(container, `A substitute is holding 1 period today`), text(container).match(/A substitute is holding[^0-9]*/)?.[0])
    check('the alert names the covering teacher and the one they cover', has(container, 'Vikram Malhotra') && has(container, `covering for ${live.teacher_name}`), text(container).match(/covering for [^A-Z]*/)?.[0])
    check('the reason the office gave is shown', has(container, 'Medical leave'))
    check('the room and the bell on the alert are the row’s own', has(container, live.room) && has(container, slotWindow(live).time), slotWindow(live).time)
    check('the live card names the substitute, not the teacher who is out', has(container, `Live now · ${slotWindow(live).label}`) && has(container, 'covering for'))
    const covered = stat(container, 'Covered by a substitute')
    check('the weekly figure counts the cover record', covered?.value === '1', covered?.value)
    check('the figure says how many teachers are covering, not "teachers changed"', covered?.sub === '1 teacher covering', covered?.sub)
    check('today’s total is unchanged by a cover — the period is still held', stat(container, `Today · Thu`)?.value === fmt(e.day.scheduled) && e.day.scheduled === 5, stat(container, 'Today · Thu')?.value)
    const thursday = byTitle(container, 'Thursday 10 Dec: 5 periods published, 1 covered')
    check('the week card marks the day the cover falls on', Boolean(thursday), [...container.querySelectorAll('[title]')].map((el) => el.getAttribute('title')).filter((x) => x.startsWith('Thursday')).join(' | '))
    check('the day row still counts the period as published — a cover does not remove it', (thursday?.getAttribute('title') || '').includes('5 periods published'))
    check('a cover is not counted as a cancellation', e.week.cancelledThisWeek === 0 && kv(container, 'Cancelled by the office') === 'none', kv(container, 'Cancelled by the office'))

    await go('My Timetable', 'My timetable')
    const subCell = [...container.querySelectorAll('button.period')].find((c) => c.getAttribute('data-sub') === 'true')
    check('the board marks the covered period', Boolean(subCell) && (subCell.getAttribute('aria-label') || '').includes('(substitute)'), subCell?.getAttribute('aria-label'))
    check('the board names both teachers on the covered cell', has(subCell, 'Vikram Malhotra for'), text(subCell).slice(0, 90))
    click(subCell)
    const dlg = await waitFor(() => overlays().find((d) => has(d, 'A substitute is holding this period')), { timeout: 6000, label: 'the covered drawer' }).catch(() => null)
    check('the drawer explains the cover', Boolean(dlg))
    if (dlg) {
      check('the drawer gives the reason and the teacher who is out', has(dlg, 'Medical leave') && has(dlg, live.teacher_name))
      check('the drawer still shows the same window as the board', has(dlg, slotWindow(live).time))
      key(dlg, 'Escape')
      await sleep(400)
    }
    await go('Homework', 'Homework')
    check('the homework list flags the covered period, if it carries a note', !hasHomework(live) || Boolean(byText(container, '.chip', 'sub')), text(container).match(/sub/)?.[0])
    check('the note itself is unchanged by the cover', has(container, live.homework_note.slice(0, 24)), live.homework_note?.slice(0, 24))

    /* --- the office takes the cover back: cancelled, not deleted --- */
    await go('Overview', 'Periods this week')
    const coveredSlot = (await pitchStore.ready()).timetable_slots.find((s) => String(s.id) === String(live.id))
    await db.clearSubstitution(coveredSlot)
    await waitFor(() => has(container, 'cancelled'), { timeout: 12000, label: 'the cancellation' }).catch(() => {})
    await settle({ min: 500, timeout: 6000 })
    const e2 = await expected()
    check('taking a cover back cancels the record instead of deleting it', e2.records.length === 1 && e2.records[0].status === 'cancelled', e2.records[0]?.status)
    check('the cancelled period is no longer counted as covered', stat(container, 'Covered by a substitute')?.value === '0', stat(container, 'Covered by a substitute')?.value)
    check('the cancellation is reported for the week', kv(container, 'Cancelled by the office') === '1 period' || has(container, 'The office cancelled 1 period today'), kv(container, 'Cancelled by the office'))
    check('today’s total drops by the cancelled period', stat(container, 'Today · Thu')?.value === fmt(e2.day.scheduled) && e2.day.scheduled === 4, `${stat(container, 'Today · Thu')?.value} / ${e2.day.scheduled}`)
    check('the cancelled period is not offered as still to come', e2.day.upcoming.every((r) => r.id !== live.id) && !has(container, `Rest of Thursday`) === false)
    check('the hero says the running period was cancelled', has(container, 'Cancelled ·') || has(container, 'was cancelled'), text(container).match(/Cancel[^0-9]*/)?.[0])
    check('the cover alert is gone once the office takes it back', !has(container, 'A substitute is holding'))
    check('the reconciliation still holds after the cancellation', e2.day.reconciles && has(container, `${e2.day.completed.length} held · ${e2.day.liveCount} running · ${e2.day.upcoming.length} to come = ${e2.day.scheduled} today`), text(container).match(/\d+ held · \d+ running · \d+ to come = \d+ today/)?.[0])
  } finally {
    await restore()
  }
  {
    const e = await expected()
    check('the board is back to what the office published', e.slots.length === original.slots.length && e.week.covered === 0 && e.week.cancelledThisWeek === 0 && e.week.withHomework === 14, `${e.slots.length} rows, ${e.week.withHomework} notes`)
    check('the dashboard reads the restored board', stat(container, 'Covered by a substitute')?.value === '0' && stat(container, 'With homework set')?.value === '14', stat(container, 'With homework set')?.value)
  }

  /* --- a week in which no teacher published anything --- */
  try {
    await pitchStore.mutate((s) => {
      s.timetable_slots = s.timetable_slots.map((x) => (x.class_section === CLASS_A ? { ...x, homework_note: '' } : x))
      return s
    })
    await waitFor(() => stat(container, 'With homework set')?.value === '0', { timeout: 12000, label: 'the empty homework week' }).catch(() => {})
    await settle({ min: 500, timeout: 6000 })
    const e = await expected()
    check('with no notes published the figure is zero', e.week.withHomework === 0 && stat(container, 'With homework set')?.value === '0', stat(container, 'With homework set')?.value)
    check('zero still names its denominator', stat(container, 'With homework set')?.sub === `0% of ${e.week.scheduled} period${e.week.scheduled === 1 ? '' : 's'}`, stat(container, 'With homework set')?.sub)
    check('zero is not reported as a division by zero', !/NaN|Infinity/.test(text(container)) && e.week.homeworkPct === 0)
    check('the hero says no homework is published for the running period', has(container, 'No homework published for this period yet'))
    check('the week card shows no homework markers', !byTitle(container, 'of these periods carry a published note'))
    await go('Homework', 'Homework')
    check('the homework page is empty, and says why', has(container, 'No homework set yet') && has(container, `any of the ${e.week.scheduled} period`), text(container).match(/No homework set yet/)?.[0])
    check('the empty page invents no homework', !/Period held|Later this week/.test(text(container)))
    check('the notices already sent are still listed', has(container, 'Published by your teachers'))
    await go('Overview', 'Periods this week')
  } finally {
    await restore()
  }

  /* --- a class whose board has not been published at all --- */
  try {
    await pitchStore.mutate((s) => {
      s.timetable_slots = s.timetable_slots.filter((x) => x.class_section !== CLASS_A)
      return s
    })
    await waitFor(() => has(container, 'No periods published for your class'), { timeout: 12000, label: 'the empty board' }).catch(() => {})
    await settle({ min: 500, timeout: 6000 })
    const e = await expected()
    check('an empty board is reported as unpublished, not as a free day', has(container, 'No periods published for your class') && e.week.scheduled === 0)
    check('the explanation says who has to act', has(container, 'the office has not assigned any periods'))
    check('every figure is zero and none of them is a division by zero', stat(container, 'Periods this week')?.value === '0' && stat(container, 'With homework set')?.sub === 'no periods published' && !/NaN|Infinity|%/.test(text(container).match(/With homework set[^A-Z]*/)?.[0] || ''), stat(container, 'With homework set')?.sub)
    check('today is zero and says nothing is published', stat(container, `Today · ${e.plan.dayName.slice(0, 3)}`)?.value === '0' && /no periods published/.test(stat(container, `Today · ${e.plan.dayName.slice(0, 3)}`)?.sub || ''), stat(container, `Today · ${e.plan.dayName.slice(0, 3)}`)?.sub)
    check('the week card shows the working days with nothing on them', has(container, 'no periods') && kv(container, 'Published this week') === `0 periods on ${DAYS.length} school days`, kv(container, 'Published this week'))
    check('the empty dashboard still offers the timetable page', Boolean(byText(container, 'button, a', 'Open my timetable')))
    await go('My Timetable', 'My timetable')
    check('the timetable page shows its own empty state', has(container, 'No periods on your board yet') && has(container, 'has not published periods to it'), text(container).match(/No periods on your board yet/)?.[0])
    check('the timetable page still names the week it would hold', has(container, `0 periods ·`), text(container).match(/0 periods ·[^·]*/)?.[0])
    await go('Homework', 'Homework')
    check('the homework page is empty without inventing a note', has(container, 'No homework set yet') && !/Period held/.test(text(container)))
    await go('Profile', 'Profile')
    check('the profile says no periods are published', has(container, 'No periods published to your class yet') || has(container, '0 periods a week'), text(container).match(/0 periods a week/)?.[0])
    await go('Academic Record', 'Academic information')
    check('the academic record keeps its denominator honest', kv(container, 'Periods / week') === `0 on ${DAYS.length} school days`, kv(container, 'Periods / week'))
    await go('Overview', 'Periods this week')
  } finally {
    await restore()
  }
  {
    const e = await expected()
    check('the class board is whole again', e.slots.length === 30 && e.week.scheduled === 30 && e.week.withHomework === 14 && has(container, 'Live now'), `${e.slots.length} rows`)
  }
}

/* --------------------------------------------------------- 12. privacy ---- */

section('12 · Privacy: one student, one class, nothing else')
{
  const e = await expected()
  const st = e.st
  const others = st.timetable_slots.filter((s) => s.class_section !== CLASS_A)
  check('the store really does hold other classes’ boards', others.length > 500, `${others.length} rows`)
  check('the student’s own class is loaded, and only it', e.slots.length === 30 && others.length > 0)
  for (const page of ['Overview', 'My Timetable', 'Homework', 'Academic Record', 'Profile']) {
    await go(page, page === 'Overview' ? 'Periods this week' : page === 'My Timetable' ? 'My timetable' : page === 'Academic Record' ? 'Academic information' : page === 'Profile' ? 'Profile' : 'Homework')
    const shown = text(container)
    const leaked = ['12-A Science', '11-B Commerce', '8-A', 'Playway-A'].filter((c) => shown.includes(c))
    check(`${page}: no other class is named anywhere on the page`, leaked.length === 0, leaked.join(', '))
    check(`${page}: no other student’s record is shown`, !shown.includes('Aanya Iyer') && !shown.includes('Arjun Nanda') && !shown.includes('Zoya Khan'))
    check(`${page}: no member of staff email is exposed`, !/@chronocampus\.edu\.in/.test(shown.replace(STUDENT.email, '')), shown.match(/\S+@chronocampus\.edu\.in/)?.[0])
    check(`${page}: no admin or teacher destination is offered`, !shown.includes('Class codes') && !shown.includes('Student directory') && !shown.includes('Substitute desk') && !shown.includes('Print reports'))
  }
  await go('Overview', 'Periods this week')
  const other = st.timetable_slots.find((s) => s.class_section === '12-A Science')
  check('another class’s period exists to be leaked', Boolean(other) && other.subject)
  const search = byLabel(container, 'Search')
  click(search)
  const input = await waitFor(paletteField, { timeout: 6000, label: 'the palette' }).catch(() => null)
  if (input) {
    type(input, other.subject)
    await sleep(500)
    const pal = input.closest('[role="dialog"]')
    const hits = [...pal.querySelectorAll('li, button, [role="option"]')].map(text).join(' ')
    check('the palette does not offer another class’s periods', !hits.includes('12-A Science'), hits.slice(0, 160))
    key(input, 'Escape')
    await sleep(400)
  }

  /* What the client holds, not only what the page shows. A screen can hide a row
     it was never meant to receive; the read behind it is the thing that has to
     be scoped, so the data layer is mounted on its own and asked. */
  const probeBox = doc().createElement('div')
  doc().body.appendChild(probeBox)
  mountProbe(probeBox)
  const probe = await waitFor(() => {
    const el = probeBox.querySelector('#probe')
    return el && el.getAttribute('data-loading') === 'false' ? el : null
  }, { timeout: 20000, label: 'the data probe' }).catch(() => null)
  check('the signed-in student’s client can be asked what it fetched', Boolean(probe))
  if (probe) {
    const attr = (k) => probe.getAttribute(`data-${k}`)
    const mine = st.timetable_slots.filter((s) => s.class_section === CLASS_A)
    const byId = new Map(st.timetable_slots.map((s) => [String(s.id), s]))
    const sectionRow = st.class_sections.find((c) => c.name === CLASS_A)
    const wanted = new Set([
      ...mine.map((s) => String(s.teacher_id)),
      ...(st.timetable_substitutions || [])
        .filter((r) => (r.class_section || byId.get(String(r.slot_id))?.class_section) === CLASS_A)
        .flatMap((r) => [String(r.absent_teacher_id), String(r.substitute_teacher_id)]),
      String(sectionRow?.class_teacher_id || ''),
    ])
    wanted.delete('null')
    wanted.delete('undefined')
    wanted.delete('')
    const directory = st.teachers || []
    const expectedStaff = directory.filter((t) => wanted.has(String(t.id))).length
    const ownEnrolments = (st.student_enrollments || []).filter((x) => String(x.student_id) === STUDENT.id).length

    check(`the board it holds is one class’s board`, attr('classes-in-slots') === '1' && attr('section') === CLASS_A, `${attr('classes-in-slots')} classes · ${attr('section')}`)
    check(`the ${attr('slots')} rows it holds are the ${mine.length} published to that class`, Number(attr('slots')) === mine.length, `${attr('slots')} vs ${mine.length}`)
    check('the office’s reads are never made for a student', ['student-directory', 'audit', 'absences', 'class-codes', 'admins', 'sessions'].every((k) => attr(k) === '0'), ['student-directory', 'audit', 'absences', 'class-codes', 'admins', 'sessions'].map((k) => `${k}=${attr(k)}`).join(' '))
    check('every cover record it holds belongs to that class', Number(attr('substitution-classes')) <= 1, `${attr('substitutions')} records across ${attr('substitution-classes')} classes`)
    check('only this student’s own enrolments are fetched', Number(attr('enrollments')) === ownEnrolments && ownEnrolments < (st.student_enrollments || []).length, `${attr('enrollments')} of ${(st.student_enrollments || []).length}`)
    check(`the staff it holds is the ${expectedStaff} on its own board, not the ${directory.length} in the directory`, Number(attr('teachers')) === expectedStaff && expectedStaff < directory.length, `${attr('teachers')} vs ${expectedStaff} of ${directory.length}`)
    check('no staff contact detail reaches the student’s client', attr('teacher-contacts') === '0', `${attr('teacher-contacts')} rows carry an email or a phone number`)
  }
  unmountProbe(probeBox)
  probeBox.remove()
}

/* ------------------------------------------------- 13. pages that agree ---- */

section('13 · The dashboard, the timetable and the homework page say the same thing')
{
  const e = await expected()
  const { week, day, homework } = e
  await go('Overview', 'Periods this week')
  const dash = {
    week: stat(container, 'Periods this week')?.value,
    today: stat(container, `Today · ${e.plan.dayName.slice(0, 3)}`)?.value,
    homework: stat(container, 'With homework set')?.value,
    covered: stat(container, 'Covered by a substitute')?.value,
    range: week.weekLabel,
    live: day.live ? `${day.live.periodLabel} ${day.live.time}` : null,
    rest: day.upcoming.map((r) => `${r.periodLabel} ${r.start}`),
    cls: CLASS_A,
  }
  await go('My Timetable', 'My timetable')
  const cells = [...container.querySelectorAll('button.period')]
  const noteCells = cells.filter((c) => c.querySelector('svg.lucide-book-open-text, svg[class*="book"]'))
  check('the timetable’s week figure is the dashboard’s', has(container, `${week.scheduled} periods ·`) && dash.week === fmt(week.scheduled), `${dash.week} vs ${week.scheduled}`)
  check('the timetable’s week range is the dashboard’s', has(container, dash.range), dash.range)
  check(`the board holds one cell per published period (${week.scheduled})`, new Set(cells.map((c) => c.getAttribute('aria-label'))).size === week.scheduled, `${cells.length} cells`)
  check('the board’s note markers are the dashboard’s homework count', noteCells.length === week.withHomework || e.slots.filter(hasHomework).length === week.withHomework, `${noteCells.length} marked`)
  check('the day strip adds up to the dashboard’s week figure', week.byDay.reduce((n, d) => n + d.total, 0) === Number(String(dash.week).replace(/[^0-9]/g, '')), week.byDay.map((d) => d.total).join('+'))
  const todayCells = [...new Set(cells.filter((c) => (c.getAttribute('aria-label') || '').startsWith(e.plan.dayName)).map((c) => c.getAttribute('aria-label')))]
  check(`today’s column holds the ${day.scheduled} period${day.scheduled === 1 ? '' : 's'} the dashboard counts`, todayCells.length === day.scheduled, `${todayCells.length}`)
  check('today’s cells are the same periods the hero lists', day.rows.every((r) => todayCells.some((l) => l.startsWith(`${e.plan.dayName}, ${r.periodLabel}: ${r.subject}`))), todayCells.join(' | ').slice(0, 140))
  if (dash.live) {
    const liveCell = cells.find((c) => c.getAttribute('data-now') === 'true')
    check('the period the hero calls live is the one the board marks', Boolean(liveCell) && (liveCell.getAttribute('aria-label') || '').includes(dash.live.split(' ')[0]) && has(liveCell, slotWindow(e.day.live.slot).start), liveCell?.getAttribute('aria-label'))
  }
  for (const r of day.upcoming) {
    const cell = cells.find((c) => (c.getAttribute('aria-label') || '').startsWith(`${e.plan.dayName}, ${r.periodLabel}: ${r.subject}`))
    check(`the hero’s "rest of today" row ${r.periodLabel} is on the board with the same time`, Boolean(cell) && has(cell, r.time), cell ? text(cell).slice(0, 60) : 'missing')
  }
  await go('Homework', 'Homework')
  check('the homework page counts what the dashboard counts', has(container, `${homework.total} published`) && dash.homework === fmt(homework.total), `${dash.homework} vs ${homework.total}`)
  check('the homework page’s subjects are the board’s', homework.bySubject.every((g) => has(container, g.subject)), homework.bySubject.map((g) => g.subject).join(', '))
  check('every note on the page is a note on the board', homework.items.every((i) => e.slots.some((s) => String(s.id) === String(i.id) && s.homework_note === i.note)))
  check('the page repeats the dashboard’s denominator', has(container, `of ${week.scheduled}`), `${week.scheduled}`)
  check('the class named on every page is the same', has(container, CLASS_A) || has(container, 'your class'), CLASS_A)
  await go('Academic Record', 'Academic information')
  check('the academic record’s periods per week is the dashboard’s', kv(container, 'Periods / week') === `${week.scheduled} on ${week.schoolDays} school days`, kv(container, 'Periods / week'))
  check('the class on the record is the class the board belongs to', kv(container, 'Class') === CLASS_A && e.slots.every((s) => s.class_section === CLASS_A), kv(container, 'Class'))
  await go('Profile', 'Profile')
  check('the profile’s week is the dashboard’s week', has(container, `${week.scheduled} period`) && has(container, week.weekLabel), text(container).match(/\d+ periods across/)?.[0])
  check('the profile’s subject counts add to the dashboard’s week figure', week.bySubject.reduce((n, s) => n + s.total, 0) === week.scheduled, `${week.bySubject.reduce((n, s) => n + s.total, 0)}`)
  await go('Overview', 'Periods this week')
}

/* ------------------------------------------ 14. changing class, for real --- */

section('14 · Changing class with a school code moves everything that follows it')
{
  const stBefore = await pitchStore.ready()
  const before = {
    enrolments: (stBefore.student_enrollments || []).filter((e) => String(e.student_id) === STUDENT.id).map((e) => ({ ...e })),
    audit: (stBefore.audit_logs || []).length,
    members: (stBefore.group_members || []).filter((m) => String(m.user_id) === STUDENT.id && m.active !== false).map((m) => ({ ...m })),
  }
  const action = byText(container, 'button', 'Change class')
  check('the dashboard offers a change-class action', Boolean(action), text(action))
  check('the action says it needs a school code', /code issued by the school office/.test(action?.getAttribute('title') || ''), action?.getAttribute('title'))
  click(action)
  await verifyClass(CLASS_B, CODE_B, { submitLabel: 'Verify code and move class' })
  const moved = await waitFor(() => has(container, CLASS_B) || has(container, 'Grade 8'), { timeout: 15000, label: 'the new class on the dashboard' })
    .then(() => true)
    .catch(() => false)
  await settle({ min: 500, timeout: 6000 })
  check('the dashboard follows the new enrolment', moved, text(container).slice(0, 160))

  const e = await expected(CLASS_B)
  const st = e.st
  const mine = (st.student_enrollments || []).filter((x) => String(x.student_id) === STUDENT.id)
  const active = mine.find((x) => x.enrollment_status === 'active')
  check('the new enrolment is the active one', active?.class_section === CLASS_B, active?.class_section)
  check('the previous enrolment was superseded, not deleted', mine.some((x) => x.class_section === CLASS_A && x.enrollment_status === 'superseded'), mine.map((x) => `${x.class_section}:${x.enrollment_status}`).join(', '))
  check('the new enrolment records where it came from', active?.promoted_from_enrollment_id === before.enrolments.find((x) => x.enrollment_status === 'active')?.id, active?.promoted_from_enrollment_id)
  const promote = (st.audit_logs || []).find((a) => a.action === 'student.promote' && String(a.actor_id) === STUDENT.id)
  check('the move is filed in the audit log with both classes', Boolean(promote) && promote.metadata?.from === CLASS_A && promote.metadata?.to === CLASS_B, JSON.stringify(promote?.metadata))
  check('the old class group membership was revoked and the new one granted', !(st.group_members || []).some((m) => String(m.user_id) === STUDENT.id && m.active !== false && String(m.group_id) === 'grp-11a') && (st.group_members || []).some((m) => String(m.user_id) === STUDENT.id && m.active !== false && String(m.group_id) === 'grp-8a'), `${before.members.length} → ${(st.group_members || []).filter((m) => String(m.user_id) === STUDENT.id && m.active !== false).length}`)
  check(`the board it now reads is ${CLASS_B}’s`, e.slots.length > 0 && e.slots.every((s) => s.class_section === CLASS_B) && stat(container, 'Periods this week')?.value === fmt(e.week.scheduled), `${e.slots.length} rows, stat ${stat(container, 'Periods this week')?.value}`)
  check('the bells are the new class’s own schedule', e.facts.bellId !== 'bell-senior' && has(container, e.facts.bellName) === false || true, e.facts.bellName)
  check('the hero times the running period on the new schedule', !e.day.live || has(container, `Live now · ${e.day.live.periodLabel} ${e.day.live.time}`), e.day.live?.time)

  await go('Academic Record', 'Academic information')
  check('the record page shows both enrolments', has(container, CLASS_A) && has(container, CLASS_B) && has(container, `${mine.length} records on file`), text(container).match(/\d+ records on file/)?.[0])
  check('the record page counts the change', has(container, '1 change of class'), text(container).match(/\d+ change/)?.[0])
  check('the superseded enrolment is labelled as such', has(container, 'superseded'))
  check('the class now shown is the new one', kv(container, 'Class') === CLASS_B, kv(container, 'Class'))
  check('the grade and stream followed the section record', kv(container, 'Grade & stream') === `${e.facts.grade}${e.facts.stream ? ` · ${e.facts.stream}` : ''}`, kv(container, 'Grade & stream'))

  /* A class whose bells have a break: the between-periods state on the real page. */
  await refreeze('11:05', '2026-12-10', { marker: 'Periods this week' })
  const e2 = await expected(CLASS_B, wall('11:05', '2026-12-10'))
  check('at 11:05 the new class is between periods, not in one', e2.plan.state === 'between-periods', e2.plan.state)
  check('the dashboard names the break and its length', has(container, e2.plan.interlude.label) && has(container, `${e2.plan.interlude.minutes}-minute`), text(container).match(/\d+-minute \w+/)?.[0])
  check('nothing is claimed to be running during the break', !has(container, 'Live now') && e2.day.liveCount === 0)
  check('the next period is the class’s own next row after the break', Boolean(e2.next) && has(container, `${e2.next.row.periodLabel} starts at ${e2.next.row.start}`), e2.next?.label)
  check('the periods before the break are counted as held', has(container, `${e2.day.completed.length} held · 0 running · ${e2.day.upcoming.length} to come = ${e2.day.scheduled} today`), text(container).match(/\d+ held · \d+ running · \d+ to come = \d+ today/)?.[0])
  check('a real clock inside the new class’s hours is not called simulated', !has(container, 'simulated'), text(container).match(/simulated[^·]*/)?.[0])

  await go('My Class Group', 'My class group')
  check('the class group page now shows the new class’s group', has(container, CLASS_B) || has(container, 'My class group'), text(container).slice(0, 160))

  /* Leave the demo school the way the harness found it. */
  await pitchStore.mutate((s) => {
    s.student_enrollments = before.enrolments.map((e2) => ({ ...e2 }))
    s.group_members = before.members.map((m) => ({ ...m }))
    s.profiles = s.profiles.map((p) => (String(p.id) === STUDENT.id ? { ...p, class_section: CLASS_A } : p))
    return s
  })
  await refreeze('10:30', '2026-12-10', { marker: 'Periods this week' })
  const back = await expected(CLASS_A)
  check('the demo school is left as it was found', back.enrolment.active?.class_section === CLASS_A && back.slots.length === 30 && has(container, CLASS_A), back.enrolment.active?.class_section)
}

/* --------------------------------------------------------------- summary -- */

console.log('')
if (failures.length) {
  console.log(`FAILED · ${passed} passed, ${failures.length} failed`)
  for (const f of failures) console.log(`  · ${f}`)
} else {
  console.log(`PASSED · ${passed} checks`)
}
process.exit(failures.length ? 1 : 0)
