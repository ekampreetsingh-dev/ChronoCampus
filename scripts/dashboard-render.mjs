/**
 * Dashboard render harness.
 *
 * Boots the real admin dashboard — the actual React components, the real demo
 * school, the real routing — inside a DOM, and reads the numbers *off the screen*
 * to check them against the records they claim to come from. It then walks the
 * scenarios the dashboard has to survive: an empty register, a full register,
 * approved leave, a completed timetable, an empty audit log and a big day.
 *
 * This is not a unit test of the arithmetic (`scripts/dashboard-integrity.mjs`
 * does that); it is a test that what the school sees is what the data says.
 *
 * Run: node scripts/dashboard-render.mjs   (needs `npm install --no-save jsdom esbuild`)
 */

import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = path.resolve(import.meta.dirname, '..')
const CACHE = path.join(ROOT, 'node_modules', '.cache', 'chrono-render')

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
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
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
  const expose = ['window', 'document', 'navigator', 'location', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'Element', 'Node', 'Event', 'CustomEvent', 'MouseEvent', 'KeyboardEvent', 'MessageChannel', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'localStorage', 'DOMParser', 'SVGElement', 'SVGGraphicsElement', 'DocumentFragment', 'Text', 'HTMLAnchorElement', 'HTMLDivElement', 'HTMLSpanElement', 'PointerEvent', 'TouchEvent', 'FocusEvent', 'WheelEvent', 'ResizeObserver', 'IntersectionObserver', 'AbortController', 'AbortSignal']
  for (const key of expose) {
    if (window[key] === undefined) continue
    Object.defineProperty(globalThis, key, { value: window[key], writable: true, configurable: true })
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = false
  return window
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
export { db } from './src/lib/supabase.js'
export { pitchStore } from './src/lib/pitchStore.js'
export { weeklyTimetable, dailyCoverage, boardStaff } from './src/lib/timetableStats.js'
export { buildRegister, outTeacherIds, ATTENDANCE } from './src/lib/attendance.js'
export { configureSchedule, DAYS } from './src/lib/bellSchedule.js'
export function mount(container, initialEntries = ['/admin']) {
  const root = createRoot(container)
  root.render(
    React.createElement(MemoryRouter, { initialEntries }, React.createElement(AppProvider, null, React.createElement(App)))
  )
  return root
}
`
  const result = await esbuild.build({
    stdin: { contents: entry, resolveDir: ROOT, loader: 'jsx', sourcefile: 'render-entry.jsx' },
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
const cards = (root) => [...root.querySelectorAll('.card')]
const cardByTitle = (root, title) => cards(root).find((c) => text(c.querySelector('h2, h3')) === title || has(c.querySelector('h2, h3') || {}, title)) || null
const stats = (root) =>
  [...root.querySelectorAll('.field-label')].map((label) => {
    const card = label.closest('.card')
    return { label: text(label), value: text(card?.querySelector('.num')), sub: text(card?.querySelectorAll('.meta')[0] || card?.querySelectorAll('span')[1] || {}) }
  })
const statValue = (root, label) => stats(root).find((s) => s.label === label)?.value || null

async function waitFor(fn, { timeout = 20000, label = 'condition' } = {}) {
  const started = Date.now()
  for (;;) {
    let value = null
    try {
      value = fn()
    } catch {
      value = null
    }
    if (value) return value
    if (Date.now() - started > timeout) throw new Error(`timed out waiting for ${label}`)
    await sleep(120)
  }
}

/* ------------------------------------------------------------------- run -- */

const window = await bootDom()
const app = await bundle()
const { db, pitchStore, mount, weeklyTimetable, dailyCoverage, buildRegister, outTeacherIds, configureSchedule, DAYS } = app

const store = await pitchStore.ready()
configureSchedule({ schedules: store.bell_schedules, working_days: store.school_settings.working_days, timezone: store.school_settings.timezone })

const container = window.document.getElementById('root')
const fmt = (n) => Number(n).toLocaleString('en-GB')
const click = (el) => el?.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }))

/** Wait until the rendered text stops changing — the school data has landed. */
async function settle({ min = 700, timeout = 30000 } = {}) {
  const started = Date.now()
  let last = null
  let stableSince = Date.now()
  for (;;) {
    const current = text(container)
    if (current !== last) {
      last = current
      stableSince = Date.now()
    } else if (current.length > 400 && Date.now() - stableSince >= min) {
      return current
    }
    if (Date.now() - started > timeout) return current
    await sleep(120)
  }
}

/** The four small counters inside today's card. */
function miniStat(label) {
  const box = [...container.querySelectorAll('.card-flat')].find((el) => text(el.querySelector('.meta')) === label)
  if (!box) return null
  const metas = box.querySelectorAll('.meta')
  return { value: text(box.querySelector('.num')), hint: text(metas[metas.length - 1]) }
}

/** The alerts card, and the open items inside it. */
const alertsCard = () => cardByTitle(container, 'Alerts')
const openAlerts = () => [...(alertsCard()?.querySelectorAll('.alert') || [])].map((el) => text(el))
/* Titles only: an alert's explanation may mention the timetable without being a
   timetable problem, and the check must not be fooled by its own prose. */
const openAlertTitles = () => [...(alertsCard()?.querySelectorAll('.alert') || [])].map((el) => text(el.querySelector('p')))

/** A row of the weekly completion list, read by its label. */
function coverageRow(label) {
  const row = [...container.querySelectorAll('li')].find((li) => text(li.querySelector('span')) === label)
  return row ? text(row.querySelector('.chip')) : null
}

/** Rows of the day list: each starts with the bell's own time. */
const dayRows = () => [...container.querySelectorAll('li')].filter((li) => /^\d{2}:\d{2}/.test(text(li)))

/** Recompute what the screen should say, from the records in the store. */
async function expected() {
  const st = await pitchStore.ready()
  const sections = st.class_sections
  const slots = st.timetable_slots
  const weekly = weeklyTimetable({ slots, sections })
  const day = st.demo_day
  /* The same per-teacher load the dashboard feeds the register, so the screen and
     the expectation are built from identical inputs. */
  const periodsToday = new Map()
  for (const s of slots) {
    if (s.day !== day.day || !s.teacher_id) continue
    periodsToday.set(String(s.teacher_id), (periodsToday.get(String(s.teacher_id)) || 0) + 1)
  }
  const register = buildRegister({ teachers: st.teachers, absences: st.teacher_absences, dateKey: day.date, dayName: day.day, periodsToday })
  const out = outTeacherIds(register)
  const recorded = new Set(register.rows.filter((r) => r.source !== 'none').map((r) => r.id))
  const coverage = dailyCoverage({ slots, sections, dayName: day.day, outIds: out, recordedIds: recorded })
  return { st, weekly, register, coverage, day, out }
}

await db.signInWithEmail('principal@chronocampus.edu.in', 'demo')
mount(container, ['/admin'])

section('0 · The dashboard renders for the signed-in principal')
await waitFor(() => has(container, 'Quick actions'), { label: 'the dashboard to render' })
await settle()

/* DUMP=1 prints what the school would read, card by card, and stops. */
if (process.env.DUMP) {
  for (const card of cards(container)) {
    const head = text(card.querySelector('h2, h3, .field-label'))
    console.log('\n-- ' + (head || '(card)') + ' ' + '-'.repeat(Math.max(0, 60 - (head || '').length)))
    console.log(text(card).slice(0, 1600))
  }
  process.exit(0)
}

check('the principal reaches /admin and the overview renders', has(container, 'Quick actions') && has(container, 'Weekly timetable completion'))
/* The reference header carries the session as the chip beside the title and the
   weekday with its date in the meta line under it — two facts, two places. */
check('the header chip names the active session', /2026–27/.test(text(container.querySelector('header .chip, header [class*="chip"]') || container)), text(container.querySelector('header'))?.slice(0, 120))
check('the header line names the real weekday and its date', /(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday) \d{2} [A-Z][a-z]{2}/.test(text(container)), text(container).slice(0, 160))
check('the navigation and the school identity are still there', has(container, 'Master Timetable') && has(container, 'Col. S. S. Gill'))

/* ------------------------------------------------------- 1. demo data ------ */

section('1 · Existing demo data: every KPI against its source records')
{
  const e = await expected()
  check(
    `weekly completion reads ${fmt(e.weekly.assigned)} of ${fmt(e.weekly.expected)} (${e.weekly.pct}%)`,
    statValue(container, 'Weekly timetable') === `${e.weekly.pct}%` && has(container, `${fmt(e.weekly.assigned)} of ${fmt(e.weekly.expected)} periods assigned`),
    statValue(container, 'Weekly timetable'),
  )
  check('the weekly card states its denominator in words', has(container, `periods = ${DAYS.length} working days × each active section's bell schedule`))
  check('assigned + open reconciles on screen', has(container, `${fmt(e.weekly.assigned)} assigned + ${fmt(e.weekly.unassigned)} open = ${fmt(e.weekly.expected)}`))
  check('no reconciliation warning is raised', !has(container, 'do not reconcile'))
  check('the completion list reconciles with the board', coverageRow('Active sections') === fmt(e.weekly.sections.active) && coverageRow('Sections with open periods') === fmt(e.weekly.sections.incomplete))
  check(
    `today's cover reads ${e.coverage.needsCover} needing cover of ${e.coverage.scheduled} scheduled`,
    statValue(container, 'Needs cover today') === fmt(e.coverage.needsCover) && has(container, `of ${fmt(e.coverage.scheduled)} periods scheduled on ${e.day.day}`),
    statValue(container, 'Needs cover today'),
  )
  check("today's card separates its measure from the weekly one", has(container, 'Weekly completion above counts every period of the whole working week'))
  check(
    'the day counters add up on screen',
    miniStat('Periods scheduled')?.value === fmt(e.coverage.scheduled) &&
      miniStat('Covered')?.value === fmt(e.coverage.covered) &&
      miniStat('Needing cover')?.value === fmt(e.coverage.needsCover) &&
      miniStat('Classes running')?.value === fmt(e.coverage.classesRunning),
    JSON.stringify([miniStat('Periods scheduled'), miniStat('Covered'), miniStat('Needing cover'), miniStat('Classes running')]),
  )
  check('classes running counts sections, and says how many grades that is', miniStat('Classes running')?.hint === `${e.coverage.gradesRunning} grades · ${e.coverage.teachersTeaching} staff teaching`, miniStat('Classes running')?.hint)
  check(
    `the register reads ${e.register.out} recorded out of ${e.register.registered}`,
    statValue(container, 'Recorded out today') === fmt(e.register.out) && has(container, `of ${e.register.registered} registered · ${e.register.notMarked} not marked`),
    statValue(container, 'Recorded out today'),
  )
  check('no unmarked teacher is ever called present', !has(container, 'Everyone on staff is present') && has(container, 'Not marked') && !has(container, 'Present'))
  check('the attendance card states what the model cannot record', has(container, 'no present or late marker') && has(container, 'never as present') && has(container, 'lateness cannot be reported'))
  check('leave and plain absence are told apart', has(container, 'On leave') && has(container, 'Absent'))
  check('the register is dated, not assumed to be today', has(container, `Counted from ${e.register.sources.absenceRecords} absence records filed for`))
  check('staff and administrators are counted apart', has(container, `plus ${e.st.allowed_admins.length} administrators, counted apart`))
  const seated = new Set(e.st.student_enrollments.filter((x) => x.enrollment_status === 'active').map((x) => String(x.student_id)))
  const unverified = e.st.allowed_students.filter((x) => !seated.has(String(x.id))).length
  check('student verification is named for what it counts', statValue(container, 'Students without a class') === fmt(unverified) && has(container, 'signed in, no class code verified'), `${statValue(container, 'Students without a class')} vs ${unverified}`)
  check('the unverified alert names the same students', unverified === 0 || has(container, `${unverified} student account${unverified === 1 ? ' has' : 's have'} no class`))
  check('the audit feed says how many rows it holds', has(container, 'newest 30 rows of the audit log'))
  check('no activity is invented for the change window', has(container, 'No privileged change was recorded in these 7 days'))
  check('the bells chart is the board, weekday by weekday', e.weekly.byDay.every((d) => has(container, `${d.day}: ${d.assigned} of ${d.expected} periods placed`)))
  check('the alerts card lists the open cover', openAlerts().some((a) => a.includes(`period${e.coverage.needsCover === 1 ? '' : 's'} need cover on ${e.day.day}`)))
  check('every open alert is backed by a count from the records', openAlerts().length === 3 && openAlerts().every((a) => /\d/.test(a)), openAlerts().map((a) => a.slice(0, 40)).join(' | '))
  check('a clash-free board reports no timetable clash', !has(container, 'timetable clash'))
  check('the calendar entry shows a title, a kind and how far away it is', has(container, 'Christmas') && has(container, 'Holiday ·'))

  /* The preview must account for every period of the day, exactly once. */
  const showing = text(container).match(/Showing ([\d,]+) of ([\d,]+) periods/)
  check('the preview states how much of the day it shows', showing?.[1] === '6' && showing?.[2] === fmt(e.coverage.scheduled), showing?.[0])
  check('six rows are on screen before widening', dayRows().length === 6, `${dayRows().length} rows`)
  const showAll = byText(container, 'button', `Show all ${fmt(e.coverage.scheduled)}`)
  check(`"Show all" carries the real total (${fmt(e.coverage.scheduled)})`, Boolean(showAll))
  const started = Date.now()
  click(showAll)
  await waitFor(() => has(container, 'Show less'), { label: 'the list to widen' })
  const rows = dayRows()
  const labels = rows.map((li) => text(li))
  check(`widening lists all ${fmt(e.coverage.scheduled)} scheduled periods`, rows.length === e.coverage.scheduled, `${rows.length} rows`)
  check('no period is listed twice', new Set(labels).size === labels.length, `${labels.length - new Set(labels).size} duplicates`)
  check('"Showing" agrees with the widened list', text(container).match(/Showing ([\d,]+) of/)?.[1] === fmt(e.coverage.scheduled))
  check('a large day widens quickly', Date.now() - started < 5000, `${Date.now() - started}ms`)
  check(
    'every uncovered period is flagged, and only those',
    labels.filter((t) => t.includes('uncovered')).length === e.coverage.uncovered && labels.filter((t) => t.includes('covered') && !t.includes('uncovered')).length === e.coverage.coveredBySubstitute,
  )
  click(byText(container, 'button', 'Show less'))
  await waitFor(() => dayRows().length === 6, { label: 'the list to collapse' })
  check('collapsing returns to the six-row preview', dayRows().length === 6)
  check('"View full timetable" is a real control', Boolean(byText(container, 'button', 'View full timetable')))
}

/* ---------------------------------------------------- 2. quick actions ----- */

section('2 · Every quick action reaches the desk behind it')
{
  /* A marker unique to the destination page, so a click that does nothing fails. */
  const targets = [
    ['Build timetable', 'Click any cell to assign or edit'],
    ['Substitute desk', 'Staff register'],
    ['Workload analytics', 'Period load per teacher'],
    ['Class codes', 'Codes are stored as bcrypt hashes'],
    ['Student directory', 'Students authenticate with these addresses'],
    ['Print reports', 'One class per A4 landscape sheet'],
    ['Sections', 'A section is the join between a grade'],
    ['School settings', "Working days, bell gaps and the school's identity"],
  ]
  for (const [label, marker] of targets) {
    if (!has(container, 'Quick actions')) {
      click(byText(container, 'a', 'Overview'))
      await waitFor(() => has(container, 'Quick actions'), { label: 'the dashboard again' })
      await settle({ min: 400 })
    }
    const button = [...container.querySelectorAll('button')].find((el) => text(el).startsWith(label))
    check(`"${label}" is a working control`, Boolean(button) && !button.disabled)
    click(button)
    const reached = await waitFor(() => has(container, marker), { timeout: 9000, label: `"${label}" to open its page` })
      .then(() => true)
      .catch(() => false)
    check(`"${label}" opens the page behind it`, reached, text(container).slice(0, 100))
  }
  click(byText(container, 'a', 'Overview'))
  await waitFor(() => has(container, 'Quick actions'), { label: 'the dashboard again' })
  await settle({ min: 400 })
  check('the sidebar returns to the overview', has(container, 'Weekly timetable completion'))
}

/* ------------------------------------------------------- 3. scenarios ------ */

async function scenario(name, mutate, marker, run) {
  section(name)
  await pitchStore.mutate(mutate)
  const reached = await waitFor(() => has(container, marker), { timeout: 20000, label: `${name} to reach the screen` })
    .then(() => true)
    .catch(() => false)
  await settle({ min: 500 })
  if (!reached) check(`${name}: the dashboard updated`, false, `expected "${marker}"`)
  await run()
}

await scenario(
  '3 · Zero attendance records',
  (st) => ({ ...st, teacher_absences: [], register_edited_on: st.demo_day.date }),
  'Attendance not recorded',
  async () => {
    const e = await expected()
    check('the card says attendance is not recorded', has(container, 'Attendance not recorded'))
    check('nobody is reported present or out', statValue(container, 'Recorded out today') === '0' && !has(container, 'Everyone on staff is present'))
    check('the whole staff is reported as not marked', has(container, `of ${e.register.registered} registered · ${e.register.registered} not marked`))
    check('no cover alert survives an empty register', !has(container, 'need cover on') && statValue(container, 'Needs cover today') === '0')
    check('today is fully covered because nobody is recorded out', miniStat('Covered')?.value === fmt(e.coverage.scheduled))
    check('the register headline is honest about the empty day', has(container, 'Attendance not recorded ·') || has(container, 'No teaching staff on record') || has(container, 'not recorded'))
  },
)

await scenario(
  '4 · Some teachers absent, the rest not marked',
  (st) => ({
    ...st,
    register_edited_on: st.demo_day.date,
    teacher_absences: st.teachers.slice(0, 5).map((t, i) => ({
      teacher_id: t.id,
      on_date: st.demo_day.date,
      reason: i < 2 ? 'On casual leave' : 'Marked absent by the principal',
      marked_by: 'adm-01',
      seeded: true,
    })),
  }),
  '5 of 78 staff have a record today',
  async () => {
    const e = await expected()
    check('five recorded out, seventy-three not marked', statValue(container, 'Recorded out today') === '5' && has(container, 'of 78 registered · 73 not marked'))
    check('leave and absence are separated', has(container, 'On leave') && has(container, 'Absent'))
    check('the donut centre reports records, not presence', has(container, '5/78'))
    check('the headline counts staff with a record', has(container, '5 of 78 staff have a record today'))
    check('coverage follows the register exactly', statValue(container, 'Needs cover today') === fmt(e.coverage.needsCover) && miniStat('Covered')?.value === fmt(e.coverage.covered))
    check('the first four staff recorded out are named, and the rest counted', e.register.outRows.slice(0, 4).every((r) => has(container, r.name)) && has(container, `and ${e.register.outRows.length - 4} more on the register`))
    check('each named teacher carries their recorded reason and their periods', e.register.outRows.slice(0, 4).every((r) => has(container, `${r.periodsToday ?? 0} period`)))
  },
)

await scenario(
  '5 · Every teacher marked out',
  (st) => ({
    ...st,
    register_edited_on: st.demo_day.date,
    teacher_absences: st.teachers.map((t) => ({ teacher_id: t.id, on_date: st.demo_day.date, reason: 'Marked absent by the principal', marked_by: 'adm-01', seeded: true })),
  }),
  'All 78 staff have a record today',
  async () => {
    const e = await expected()
    check('the register is complete and says so', has(container, 'All 78 staff have a record today'))
    check('nobody is inferred present', statValue(container, 'Recorded out today') === '78' && has(container, 'of 78 registered · 0 not marked'))
    check('every period but the covered ones needs a decision', statValue(container, 'Needs cover today') === fmt(e.coverage.needsCover) && e.coverage.needsCover === e.coverage.scheduled - e.coverage.coveredBySubstitute)
    check('the cover alert names the day', has(container, `need cover on ${e.day.day}`))
  },
)

await scenario(
  '6 · Approved leave recorded',
  (st) => ({
    ...st,
    register_edited_on: st.demo_day.date,
    teacher_absences: [{ teacher_id: st.teachers[0].id, on_date: st.demo_day.date, reason: 'Approved maternity leave', marked_by: 'adm-01', seeded: true }],
  }),
  'Approved maternity leave',
  async () => {
    check('a leave reason reads as leave, not plain absence', has(container, 'On leave') && has(container, 'Approved maternity leave'))
    check('one record, seventy-seven not marked', statValue(container, 'Recorded out today') === '1' && has(container, 'of 78 registered · 77 not marked'))
    check('the recorded reason is shown, not a generic label', !has(container, 'Everyone on staff is present'))
  },
)

await scenario(
  '7 · Empty activity log',
  (st) => ({ ...st, audit_logs: [] }),
  'Nothing recorded yet',
  async () => {
    check('the recent-activity card shows an honest empty state', has(container, 'Nothing recorded yet'))
    check('the change chart reports an empty log, not invented bars', has(container, 'the audit log is empty'))
    check('the KPI reads zero rows', statValue(container, 'Recent changes') === '0')
    check('the way to the full log remains', has(container, 'Open the activity log'))
  },
)

await scenario(
  '8 · Fully completed timetable',
  (st) => {
    const slots = []
    const active = st.class_sections.filter((x) => x.is_active)
    active.forEach((sec, si) => {
      const bell = st.bell_schedules.find((b) => b.id === sec.bell_schedule_id)
      for (const day of st.school_settings.working_days) {
        for (const [pi, p] of (bell?.periods || []).entries()) {
          const t = st.teachers[(si + pi) % st.teachers.length]
          slots.push({
            id: `${sec.name}-${day}-${p.n}`,
            day,
            period: p.n,
            class_section: sec.name,
            class_section_id: sec.id,
            academic_session_id: st.academic_sessions[0].id,
            subject: 'English',
            teacher_id: t.id,
            teacher_name: t.full_name,
            room: sec.default_room,
            homework_note: '',
            is_substitution: false,
            substitute_teacher_id: null,
            substitute_teacher_name: null,
            sub_notes: null,
          })
        }
      }
    })
    return { ...st, timetable_slots: slots, teacher_absences: [], register_edited_on: st.demo_day.date }
  },
  '100%',
  async () => {
    const e = await expected()
    check('a complete board reads 100%', statValue(container, 'Weekly timetable') === '100%' && e.weekly.pct === 100)
    check('nothing is reported as open', has(container, `0 of ${fmt(e.weekly.expected)} still open`) && e.weekly.unassigned === 0)
    check('every section is fully timetabled', coverageRow('Sections fully timetabled') === fmt(e.weekly.sections.complete) && coverageRow('Sections with open periods') === '0', `${coverageRow('Sections fully timetabled')}/${coverageRow('Sections with open periods')}`)
    check('the open-periods alert is gone', !has(container, 'still unassigned'))
    check('the whole day is scheduled and covered', miniStat('Periods scheduled')?.value === fmt(e.coverage.expectedToday) && statValue(container, 'Needs cover today') === '0')
    check('exactly one alert is open on a complete board', openAlerts().length === 1, openAlerts().join(' | ').slice(0, 160))
    check('the one genuine item left is the unverified student, not a timetable problem', openAlerts()[0]?.includes('student account has no class') && !openAlerts()[0]?.includes('cover'))
    check('no timetable alert survives a complete board', !openAlertTitles().some((t) => /need cover|still unassigned|no timetable|clash/.test(t)), openAlertTitles().join(' | '))
  },
)

await scenario(
  '9 · Partially completed timetable',
  (st) => ({ ...st, timetable_slots: st.timetable_slots.filter((_, i) => i % 3 !== 0) }),
  'weekly period',
  async () => {
    const e = await expected()
    check('the percentage follows the rows that are left', statValue(container, 'Weekly timetable') === `${e.weekly.pct}%` && e.weekly.pct < 100)
    check('the assigned and open counts follow too', has(container, `${fmt(e.weekly.assigned)} of ${fmt(e.weekly.expected)} periods assigned`) && has(container, `${fmt(e.weekly.unassigned)} of ${fmt(e.weekly.expected)} still open`))
    check('completion never passes 100%', e.weekly.pct <= 100 && e.weekly.assigned + e.weekly.unassigned === e.weekly.expected)
    check('the alert names the open periods', has(container, `${fmt(e.weekly.unassigned)} weekly period`))
    check("today's numbers shrink with the board", miniStat('Periods scheduled')?.value === fmt(e.coverage.scheduled))
  },
)

await scenario(
  '10 · Restored demo school',
  async () => {
    await pitchStore.reset()
    return pitchStore.get()
  },
  'Weekly timetable completion',
  async () => {
    const st = pitchStore.get()
    check('a reset restores the seeded register on the demonstrated day', st.teacher_absences.length >= 1 && st.teacher_absences.every((a) => a.on_date === st.demo_day.date))
    check('a reset restores the whole board', st.timetable_slots.length > 2000)
    check('the dashboard reads the restored school', has(container, 'Weekly timetable completion') && statValue(container, 'Teaching staff') === fmt(st.teachers.length))
    const e = await expected()
    await settle({ min: 500 })
    check('the restored KPIs reconcile', statValue(container, 'Weekly timetable') === `${e.weekly.pct}%` && statValue(container, 'Needs cover today') === fmt(e.coverage.needsCover))
  },
)

/* ---------------------------------------------------------- summary -------- */

console.log(`\n${failures.length ? 'FAILED' : 'PASSED'} · ${passed} checks${failures.length ? `, ${failures.length} failing` : ''}`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(failures.length ? 1 : 0)
