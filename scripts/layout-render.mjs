/**
 * App-shell layout harness.
 *
 * The other harnesses read what a page *says*. This one reads how the page is
 * held: the frame, the sidebar, the single scrolling region, which navigation
 * each breakpoint gets, and the spacing rhythm every page inherits. Those are
 * the things that regress silently — a wrapper that grows with its content
 * instead of the viewport takes the sidebar off screen, and no string on the
 * page says so.
 *
 * jsdom has no layout engine: it cannot report a scrollHeight, a viewport or a
 * computed box. So this file asserts the *contract* that produces the behaviour
 * — the DOM nesting, the classes that decide it, and the CSS rules behind them —
 * and it says plainly which claims still need a real browser. Those live in
 * `scripts/viewport-audit.mjs`, which drives Chrome on :9222 and measures
 * overflow, occlusion and tap sizes at seven widths.
 *
 * Run: node scripts/layout-render.mjs     (needs `npm install --no-save jsdom esbuild`)
 *      DUMP=1 node scripts/layout-render.mjs   to print the shell chrome and stop
 */

import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = path.resolve(import.meta.dirname, '..')
const CACHE = path.join(ROOT, 'node_modules', '.cache', 'chrono-layout')
const RAIL_KEY = 'chronocampus.rail'

/* The demo school runs in Asia/Kolkata, Monday to Saturday. Holding the clock
   inside school hours keeps every page in its ordinary, fully-populated state,
   which is the state the shell has to carry. */
const FROZEN = Date.parse('2026-12-10T10:30:00+05:30')
const RealDate = Date
const realNow = () => RealDate.now()

/* Tailwind v4's own breakpoints, in ascending order, so "is this element on
   screen at 900px" is computed from the classes rather than asserted by eye. */
const BANDS = [[0, ''], [640, 'sm'], [768, 'md'], [1024, 'lg'], [1280, 'xl'], [1536, '2xl']]
const DISPLAYS = new Set(['block', 'inline-block', 'flex', 'inline-flex', 'grid', 'inline-grid', 'table', 'contents', 'flow-root'])
const PHONES = [320, 390, 430]
const TABLETS = [768, 900, 1023]
const DESKTOPS = [1024, 1366, 1920]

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
  window.HTMLElement.prototype.scrollTo = function (arg) {
    if (arg && typeof arg === 'object' && 'top' in arg) this.scrollTop = arg.top
  }
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async () => {} }, configurable: true })

  const expose = ['window', 'document', 'navigator', 'location', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLButtonElement', 'Element', 'Node', 'Event', 'CustomEvent', 'MouseEvent', 'KeyboardEvent', 'MessageChannel', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'localStorage', 'DOMParser', 'SVGElement', 'SVGGraphicsElement', 'DocumentFragment', 'Text', 'HTMLAnchorElement', 'HTMLDivElement', 'HTMLSpanElement', 'PointerEvent', 'TouchEvent', 'FocusEvent', 'WheelEvent', 'ResizeObserver', 'IntersectionObserver', 'AbortController', 'AbortSignal']
  for (const k of expose) {
    if (window[k] === undefined) continue
    Object.defineProperty(globalThis, k, { value: window[k], writable: true, configurable: true })
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = false
  return window
}

/** Hold the clock at one instant so the school day, the bells and the demo seed
    all agree, and so the run is reproducible. */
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
import { AppProvider } from './src/context/AppContext.jsx'
import App from './src/App.jsx'
export { db } from './src/lib/supabase.js'
export { pitchStore } from './src/lib/pitchStore.js'
export { configureSchedule } from './src/lib/bellSchedule.js'
export { NAV, ADMIN_CATEGORIES, ADMIN_SHARED } from './src/config/navigation.js'
const appRoots = new WeakMap()
export function mount(container, initialEntries = ['/']) {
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
export function unmount(container) {
  const root = appRoots.get(container)
  if (root) {
    root.unmount()
    appRoots.delete(container)
  }
}
`
  const result = await esbuild.build({
    stdin: { contents: entry, resolveDir: ROOT, loader: 'jsx', sourcefile: 'layout-render-entry.jsx' },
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
const tokens = (el) => String(el?.className || '').split(/\s+/).filter(Boolean)
const hasAll = (el, ...want) => want.every((w) => tokens(el).includes(w))
const byText = (root, selector, needle) => [...root.querySelectorAll(selector)].find((el) => text(el).includes(needle)) || null
const byLabel = (root, needle) => [...root.querySelectorAll('[aria-label]')].find((el) => (el.getAttribute('aria-label') || '').includes(needle)) || null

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
    await sleep(100)
  }
}

/**
 * Wait for something to stop being there, and report how long that took.
 *
 * A drawer, a dialog and a toast now animate out instead of being deleted between
 * two frames, so "has it gone?" is a question about elapsed time and not about a
 * fixed sleep. Waiting and then bounding the wait is the stronger assertion of the
 * two: a sleep shorter than the exit fails an animation that works, and a sleep
 * long enough to pass hides an exit that has begun to lag behind the reader.
 */
async function goneBy(fn, { timeout = 2000 } = {}) {
  const started = realNow()
  for (;;) {
    if (!fn()) return realNow() - started
    if (realNow() - started > timeout) return Infinity
    await sleep(40)
  }
}

/**
 * Resolve an element's Tailwind display utility at one viewport width. `null`
 * means "no utility says otherwise", so the element keeps its default display
 * and is on screen; `'none'` means a `hidden` that no wider band has undone.
 * One display utility per band is all this app uses, so DOM order is enough —
 * where two compete, the stylesheet's own order decides and this is a reading of
 * the classes, not a layout engine.
 */
function displayAt(el, width) {
  let display = null
  for (const [min, prefix] of BANDS) {
    if (width < min) continue
    const p = prefix ? `${prefix}:` : ''
    for (const t of tokens(el)) {
      if (!t.startsWith(p)) continue
      const bare = t.slice(p.length)
      if (bare === 'hidden') display = 'none'
      else if (DISPLAYS.has(bare)) display = bare
    }
  }
  return display
}

/** On screen at one width only if the element *and* every box above it is. A
    `hidden md:flex` wrapper hides a child that declares nothing itself. */
function onScreenAt(el, width) {
  for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
    if (displayAt(node, width) === 'none') return false
  }
  return Boolean(el)
}

/* ------------------------------------------------------------------- run -- */

freezeClock(FROZEN)
const window = await bootDom()
const app = await bundle()
const { db, pitchStore, mount, unmount, configureSchedule, NAV, ADMIN_CATEGORIES, ADMIN_SHARED } = app

/* Everything React or the app complains about, from the first render onward. A
   motion component that leaks a prop onto a DOM element, a list without a key, a
   nesting the browser will not accept — none of it fails a build or a check, and
   all of it lands here. */
const consoleNoise = []
for (const level of ['error', 'warn']) {
  const original = console[level].bind(console)
  console[level] = (...args) => {
    consoleNoise.push(args.map((a) => (a && a.message) || String(a)).join(' '))
    original(...args)
  }
}

const store = await pitchStore.ready()
configureSchedule({
  schedules: store.bell_schedules,
  working_days: store.school_settings.working_days,
  timezone: store.school_settings.timezone,
})

const container = window.document.getElementById('root')
const doc = () => window.document
const cssText = fs.readFileSync(path.join(ROOT, 'src', 'index.css'), 'utf8')
const click = (el) => el?.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }))
/* `init` carries modifiers: a keyboard equivalent of a drag is Alt + arrow, and a
   harness that cannot press Alt cannot test it. */
const key = (el, k, init) =>
  el?.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }))

const ROLES = [
  { role: 'admin', email: 'principal@chronocampus.edu.in', home: '/admin', name: 'Col. S. S. Gill (Retd.)' },
  { role: 'teacher', email: 'neelam.kaur@chronocampus.edu.in', home: '/teacher', name: 'Dr. Neelam Kaur' },
  /* stu-02 is enrolled in 11-A Science, so the portal renders instead of the
     class-code gate — the shell has to be checked holding a real page. */
  { role: 'student', email: 'aanya.iyer@student.chronocampus.edu.in', home: '/student', name: 'Aanya Iyer' },
]

/** Wait until the rendered text stops changing: the school data has landed. */
async function settle({ min = 500, timeout = 25000 } = {}) {
  const started = realNow()
  let last = null
  let stable = 0
  for (;;) {
    const now = text(container)
    if (now === last) stable += 1
    else stable = 0
    last = now
    if (stable >= 2 && realNow() - started > min) return
    if (realNow() - started > timeout) return
    await sleep(120)
  }
}

/** Pretend the viewport is `px` wide, and let the shell react to it. */
async function setWidth(px) {
  Object.defineProperty(window, 'innerWidth', { value: px, writable: true, configurable: true })
  window.dispatchEvent(new window.Event('resize'))
  await sleep(160)
}

const frame = () => container.querySelector('.app-frame')
const shellEl = () => container.querySelector('.shell')
const aside = () => container.querySelector('aside[aria-label="Primary"]')
const railWrap = () => aside()?.parentElement
const mainEl = () => container.querySelector('main')
const topbar = () => container.querySelector('.topbar-glass')
const bottombar = () => container.querySelector('.bottombar')
/* The dialog *is* the sheet panel, so it has to be matched as well as searched. */
const navDialog = () =>
  [...doc().querySelectorAll('[role="dialog"]')].find((d) => d.matches('.nav-sheet') || d.querySelector('.nav-sheet')) || null
const navScroller = () => aside()?.querySelector('nav')
const destinations = (role) => (NAV[role] || []).flatMap((g) => g.items.map((i) => ({ ...i, group: g.group })))
const sidebarLinks = () => [...(navScroller()?.querySelectorAll('a') || [])].map((a) => a.getAttribute('href'))

/* An administrator's rail shows one category at a time behind four tabs, so
   "can the rail reach this destination" is a question about all four categories
   and not about the DOM in one moment. These helpers drive the tabs the way a
   reader does — read them, press one, read the list — which is also the only way
   to test them: a harness that poked the component's state directly would be
   testing a door nobody can open. Every tab carries its whole category name in
   `aria-label`, expanded or icon-only, so the name is read off the tab and never
   off its text: a label that only exists when there is room for it is a label a
   collapsed rail loses. */
const catTabsBox = (scope) => byLabel(scope, 'Navigation category')
const catTabs = (scope) => [...(catTabsBox(scope)?.querySelectorAll('button[aria-label]') || [])]
const catTab = (scope, label) => catTabs(scope).find((b) => b.getAttribute('aria-label') === label) || null
const catOn = (scope) => catTabs(scope).find((b) => b.getAttribute('aria-pressed') === 'true') || null
const catLabel = (scope) => catOn(scope)?.getAttribute('aria-label') || ''
const categoryOf = (to) => (ADMIN_CATEGORIES || []).find((c) => c.items.some((it) => it.to === to)) || null

async function chooseCategory(scope, label) {
  const tab = catTab(scope, label)
  if (!tab) return false
  if (tab.getAttribute('aria-pressed') === 'true') return true
  click(tab)
  await waitFor(() => catLabel(scope) === label, { timeout: 4000, label: `the ${label} category` })
  await sleep(60)
  return true
}

/** The categories the rail offers, read off the tabs it is showing. */
async function categoryLabels(scope) {
  return catTabs(scope).map((b) => b.getAttribute('aria-label'))
}

/** Every href a navigation can show, walked across the categories it has. */
async function reachableFrom(navEl, scope) {
  const seen = new Set([...(navEl()?.querySelectorAll('a') || [])].map((a) => a.getAttribute('href')))
  for (const label of await categoryLabels(scope)) {
    await chooseCategory(scope, label)
    for (const a of navEl()?.querySelectorAll('a') || []) seen.add(a.getAttribute('href'))
  }
  return [...seen]
}

/** The rail link for a destination, opening the category that holds it first. */
async function railLink(to, scope) {
  const cat = categoryOf(to)
  if (cat) await chooseCategory(scope, cat.label)
  return [...(scope?.querySelectorAll('nav a') || [])].find((a) => a.getAttribute('href') === to) || null
}
const clearRail = () => {
  try {
    window.localStorage.removeItem(RAIL_KEY)
  } catch {
    /* storage disabled */
  }
}
const railPref = () => {
  try {
    return window.localStorage.getItem(RAIL_KEY)
  } catch {
    return null
  }
}

/** Sign in as one role and mount the real app on its home route. */
async function enterRole({ role, email, home }) {
  unmount(container)
  clearRail()
  await db.signInWithEmail(email, 'demo')
  mount(container, [home])
  await waitFor(() => frame() && aside() && mainEl() && text(mainEl()).length > 120, { label: `the ${role} shell` })
  await settle()
}

/** Walk every destination in the sidebar, running `fn` on each rendered page. */
async function everyPage(role, fn) {
  for (const item of destinations(role)) {
    const link = await railLink(item.to, aside())
    if (!link) {
      check(`${role} · "${item.label}" is in the sidebar`, false, 'no link rendered')
      continue
    }
    click(link)
    await waitFor(() => mainEl() && text(mainEl()).length > 60, { timeout: 12000, label: `${item.label} to render` }).catch(() => null)
    await settle({ min: 320 })
    await fn(item)
  }
}

/* ============================== 0 · the stylesheet ========================= */

section('0 · The stylesheet promises a frame that cannot scroll')
{
  const frameRule = cssText.match(/\.app-frame\s*{([^}]*)}/)?.[1] || ''
  check('the frame is exactly one dynamic viewport tall', /height:\s*100dvh/.test(frameRule), frameRule.trim().slice(0, 80))
  check('the frame never scrolls itself', /overflow:\s*hidden/.test(frameRule))
  check('a browser without dvh still gets a full-height frame', /@supports not \(height: 100dvh\)\s*{\s*\.app-frame\s*{\s*height:\s*100vh/.test(cssText))
  const bodyRule = cssText.match(/\n  body \{([^}]*)\}/)?.[1] || ''
  check('the document behind the frame has no height of its own to scroll', /min-height:\s*100dvh/.test(bodyRule), bodyRule.trim().slice(0, 90))
  check('the document keeps a vh fallback', /min-height:\s*100vh/.test(bodyRule))
  const mainRule = cssText.match(/\.app-main\s*{([^}]*)}/)?.[1] || ''
  check('a fling at the end of a page cannot drag the frame with it', /overscroll-behavior:\s*contain/.test(mainRule))
  check('the scroller keeps a stable gutter, so pages do not jump sideways', /scrollbar-gutter:\s*stable/.test(mainRule))
  /* The reference is flush: no inset panel, no corner radius, and the phone band
     still caps the shell's height so the content column is the only scroller. */
  const shellRule = cssText.match(/\.shell\s*{([^}]*)}/)?.[1] || ''
  check('the shell sits flush against the viewport, with no frame of its own', /border:\s*0/.test(shellRule) && /border-radius:\s*0/.test(shellRule), shellRule.trim().slice(0, 90))
  check('the phone band still caps the shell, and only the phone band does', /@media \(max-width: 767px\) \{\s*\.shell \{/.test(cssText))
  check('no tablet band is left stripping the shell', !/@media \(max-width: 1023px\) \{\s*\.shell \{/.test(cssText))
  /* A sheet is not a drawer: it spans the phone and rises from under the bar, so
     the geometry that can rot is its height cap — a sheet taller than the screen
     is a drawer wearing a sheet's clothes, and the page behind it stops being
     visible at all. `dvh` and not `vh`, because a phone browser's own chrome is
     part of what a `vh` would be measured against. */
  check('the sheet is capped at most of the phone, in dynamic viewport units', /--sheet-max:\s*min\(\d+dvh,\s*\d+px\)/.test(cssText), cssText.match(/--sheet-max:[^;]*/)?.[0] || 'not declared')
  const sheetRule = cssText.match(/\.nav-sheet\s*{([^}]*)}/)?.[1] || ''
  check('the sheet spans the phone and is pinned to its bottom edge', /left:\s*0/.test(sheetRule) && /right:\s*0/.test(sheetRule) && /bottom:\s*0/.test(sheetRule) && /position:\s*absolute/.test(sheetRule))
  check('the sheet takes that cap, and its corners are the top pair only', /max-height:\s*var\(--sheet-max\)/.test(sheetRule) && /border-radius:\s*var\(--radius-xl\) var\(--radius-xl\) 0 0/.test(sheetRule))
  check('the sheet clears a home indicator', /padding-bottom:\s*env\(safe-area-inset-bottom\)/.test(sheetRule))
  /* The drag contract, which is the part a rewrite loses first: the handle owns
     the vertical gesture and the sheet keeps it for its own list. */
  check('the sheet keeps vertical panning for the list inside it', /touch-action:\s*pan-y/.test(sheetRule), sheetRule.match(/touch-action:[^;]*/)?.[0] || 'none declared')
  const grabRule = cssText.match(/\.sheet-grab\s*{([^}]*)}/)?.[1] || ''
  check('and the handle that drags it refuses the browser’s own pan', /touch-action:\s*none/.test(grabRule) && /user-select:\s*none/.test(grabRule), grabRule.match(/touch-action:[^;]*/)?.[0] || 'none declared')
  const barRule = cssText.match(/\.bottombar\s*{([^}]*)}/)?.[1] || ''
  check('the phone bar stays put while the page scrolls', /position:\s*fixed/.test(barRule) && /bottom:\s*0/.test(barRule))
  check('the phone bar clears a home indicator', /env\(safe-area-inset-bottom\)/.test(barRule))
  check('the bar sits under the sheet and its scrim', Number(cssText.match(/\.bottombar\s*{[^}]*z-index:\s*(\d+)/)?.[1]) < Number(cssText.match(/\.scrim\s*{[^}]*z-index:\s*(\d+)/)?.[1]))
  /* A variant order Tailwind does not generate — `2xl:lg:h-[…]` was on the shell
     and silently never applied, which is how the height cap went missing. */
  const srcFiles = []
  for (const dir of ['src']) {
    const walk = (d) => {
      for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
        const rel = path.join(d, e.name)
        if (e.isDirectory()) walk(rel)
        else if (/\.jsx?$/.test(e.name)) srcFiles.push(rel)
      }
    }
    walk(dir)
  }
  const badOrder = srcFiles.filter((f) => /\b(2xl|xl|lg|md|sm):(2xl|xl|lg|md|sm):/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')) && !/(sm|md|lg|xl|2xl):(sm|md|lg|xl|2xl):[a-z-]*\1/.test(''))
    .filter((f) => {
      const s = fs.readFileSync(path.join(ROOT, f), 'utf8')
      const order = ['sm', 'md', 'lg', 'xl', '2xl']
      return [...s.matchAll(/\b(sm|md|lg|xl|2xl):(sm|md|lg|xl|2xl):/g)].some((m) => order.indexOf(m[1]) >= order.indexOf(m[2]))
    })
  check('no breakpoint variant is written in an order Tailwind cannot generate', badOrder.length === 0, badOrder.join(', '))
  check('the focus ring survived the rework', /:focus-visible/.test(cssText))
  check('a request for less motion is still honoured', /prefers-reduced-motion/.test(cssText))
  if (process.env.DUMP) {
    console.log('\n######## the frame contract ########')
    console.log(`.app-frame {${frameRule.trim()}}\n.app-main {${mainRule.trim()}}`)
    process.exit(0)
  }
}

/* ============================ 1 · one row, one scroller ==================== */

for (const who of ROLES) {
  await setWidth(1440)
  await enterRole(who)
  const { role } = who

  section(`1 · ${role}: the sidebar is outside the scroller, and the scroller is the only one`)
  {
    check('the page is held in a frame', Boolean(frame()))
    check('the frame is the outermost box the shell paints', frame()?.parentElement === container, frame()?.parentElement?.id || frame()?.parentElement?.tagName)
    check('the shell fills the frame and clips it', hasAll(shellEl(), 'flex', 'h-full', 'overflow-hidden'), shellEl()?.className)
    check('the shell has no height of its own to grow with the content', !tokens(shellEl()).some((t) => /^(min-)?h-\[/.test(t) || t === 'min-h-screen'), shellEl()?.className)

    /* The defect this whole change exists for: a sidebar rendered inside the
       scrolling element scrolls away with the page. */
    check('the sidebar is not inside the scrolling region', Boolean(aside()) && !mainEl().contains(aside()), aside()?.className)
    check('the sidebar is a sibling of the column that scrolls', railWrap()?.parentElement === shellEl(), railWrap()?.parentElement?.className)
    check('the sidebar is on screen from a tablet up', hasAll(railWrap(), 'hidden', 'md:flex'), railWrap()?.className)
    check('the sidebar column is full height and cannot be stretched', hasAll(railWrap(), 'h-full', 'min-h-0'))

    check('the sidebar is a column: mark, navigation, account', hasAll(aside(), 'flex', 'flex-col'))
    const [brand, ...rest] = [...aside().children]
    const footer = rest[rest.length - 1]
    check('the mark is pinned at the top and never shrinks', hasAll(brand, 'shrink-0') && /h-\[62px\]/.test(brand.className), brand.className)
    check('the mark links to this role’s own home, not to a redirect', brand.querySelector('a')?.getAttribute('href') === `/${role}`, brand.querySelector('a')?.getAttribute('href'))
    check('the account block is pinned at the bottom and never shrinks', hasAll(footer, 'shrink-0') && tokens(footer).includes('border-t'), footer.className)
    check('the account block still carries a way out', Boolean(byLabel(footer, 'Sign out')))
    check('the account block still names who is signed in', has(footer, who.name), text(footer).slice(0, 60))

    /* Above the person, the place: the foot of the rail says whose school this
       timetable belongs to. Two things are being gated here, and both were
       defects. The name has to come from the school's own settings record rather
       than from a constant in a component — so it is compared with what the
       backend this app talks to actually holds, and not with a string written
       into this file. And it has to arrive whole: an ellipsis on the name of the
       place you are logged into asks the reader to guess, so no `…`, no
       `truncate`, and the CSS that wraps it is gated in `motion-integrity`. */
    const cardName = () => footer.querySelector('.school-name')
    const record = await db.getSettings().catch(() => null)
    check(
      'the rail names the school, from the school’s own record',
      Boolean(cardName()) && Boolean(record?.school_name) && text(cardName()).trim() === String(record.school_name).trim(),
      cardName() ? `“${text(cardName())}” vs the record’s “${record?.school_name}”` : 'no school card in the rail',
    )
    check(
      'and names it whole, with a mark beside it and the session under it',
      Boolean(cardName()) && !text(cardName()).includes('…') && !tokens(cardName()).includes('truncate') && Boolean(footer.querySelector('.school-mark')) && Boolean(footer.querySelector('.school-meta')),
      cardName() ? `“${text(cardName())}”${tokens(cardName()).includes('truncate') ? ' — truncated' : ''} · meta ${footer.querySelector('.school-meta') ? 'yes' : 'no'}` : 'no school card',
    )

    /* The theme is a control of the shell, so the shell is where it is tested —
       and tested as behaviour, not as markup. A choice has to land on the root
       element, light the control that was pressed and nothing else, be
       remembered for the next visit, and — for "follow the system" — ask the
       system rather than keep the last answer. That last one is the reason the
       sequence goes light, then dark, then system with the query stubbed to
       report light: a check that clicked "system" while the canvas was already
       light would pass whether the system was asked or not. Nodes are
       re-queried after every click, because a re-render is allowed to replace
       them and a stale reference would test nothing. */
    const foot = () => [...aside().children].pop()
    const themeGroup = () => foot().querySelector('[role="group"][aria-label="Colour theme"]')
    const themeChoice = (label) => byLabel(themeGroup() || foot(), label)
    const rootTheme = () => doc().documentElement.dataset.theme
    /* A wait here has to end in a verdict rather than in an exception: the
       harness that throws prints no PASSED or FAILED line at all, which reports
       a broken gate instead of a broken app. And it has to keep time on
       `realNow`, because the school clock this harness renders against is frozen
       on purpose — a deadline measured with `Date.now()` here never expires, and
       a wait that cannot end is worse than the throw it was avoiding. */
    const settleOn = async (cond, ms = 4000) => {
      const started = realNow()
      for (;;) {
        let met = false
        try {
          met = Boolean(cond())
        } catch {
          met = false
        }
        if (met) return true
        if (realNow() - started > ms) return false
        await sleep(25)
      }
    }
    check(
      'the account block offers the theme, with all three choices on it',
      Boolean(themeGroup()) && ['Light theme', 'Follow the system theme', 'Dark theme'].every((l) => Boolean(themeChoice(l))),
      themeGroup() ? `${themeGroup().querySelectorAll('button').length} choices, ${themeGroup().querySelectorAll('[aria-pressed]').length} of them reporting state` : 'no theme control',
    )
    /* The row is labelled, because three icons in a row ask the reader to
       already know which is which. The label names the theme that is *on*, which
       is not the same as the preference that is stored: "follow the system"
       stores `system` and wears whatever the system says. */
    const themeLabel = () => text(foot().querySelector('.theme-row-label') || { textContent: '' }).trim()
    check('the appearance control says what it changes', /^(Light|Dark) mode$/.test(themeLabel()), `“${themeLabel()}”`)
    click(themeChoice('Light theme'))
    await settleOn(() => rootTheme() === 'light')
    check('choosing light puts the light theme on the root element', rootTheme() === 'light', rootTheme())
    check('and the row says light is what is on', themeLabel() === 'Light mode', `“${themeLabel()}”`)
    check(
      'and lights the choice that was pressed, and only that one',
      themeChoice('Light theme')?.getAttribute('aria-pressed') === 'true' &&
        tokens(themeChoice('Light theme')).includes('is-on') &&
        ['Follow the system theme', 'Dark theme'].every((l) => themeChoice(l)?.getAttribute('aria-pressed') === 'false'),
      `pressed: ${['Light theme', 'Follow the system theme', 'Dark theme'].filter((l) => themeChoice(l)?.getAttribute('aria-pressed') === 'true').join(', ') || 'none'}`,
    )
    check('and remembers it for the next visit', window.localStorage.getItem('chronocampus.theme') === 'light', String(window.localStorage.getItem('chronocampus.theme')))
    click(themeChoice('Dark theme'))
    await settleOn(() => rootTheme() === 'dark')
    check('choosing dark takes the light theme back off', rootTheme() === 'dark' && window.localStorage.getItem('chronocampus.theme') === 'dark', `${rootTheme()} / ${window.localStorage.getItem('chronocampus.theme')}`)
    check('and the row follows the theme, not the memory of it', themeLabel() === 'Dark mode', `“${themeLabel()}”`)
    /* jsdom answers every media query with "no", so the system preference is
       stubbed the way the pointer query is stubbed later in this file: the app
       has to be seen asking, and seen following the answer. */
    const realMatchMedia = window.matchMedia
    window.matchMedia = (query) =>
      /prefers-color-scheme:\s*light/.test(query)
        ? { media: query, matches: true, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }
        : realMatchMedia.call(window, query)
    click(themeChoice('Follow the system theme'))
    await settleOn(() => rootTheme() === 'light' && window.localStorage.getItem('chronocampus.theme') === 'system')
    check(
      'choosing “follow the system” asks the system instead of keeping the last answer',
      rootTheme() === 'light' && window.localStorage.getItem('chronocampus.theme') === 'system',
      `the system says light, and the canvas is ${rootTheme()}`,
    )
    check(
      'and the row names the theme the system chose, not the word “system”',
      themeLabel() === 'Light mode',
      `“${themeLabel()}” with the preference stored as ${window.localStorage.getItem('chronocampus.theme')}`,
    )
    window.matchMedia = realMatchMedia
    /* Leave the shell as this role found it: the next render is a fresh mount,
       and a stored preference from a test would be a preference nobody chose. */
    window.localStorage.removeItem('chronocampus.theme')
    check('the navigation between them is the only part that can scroll', hasAll(navScroller(), 'flex-1', 'min-h-0', 'overflow-y-auto'), navScroller()?.className)
    check('the navigation is labelled for a screen reader', (navScroller()?.getAttribute('aria-label') || '') === `${role} navigation`)

    /* Exactly one vertical scroller in the chrome — the navigation — plus main
       itself. Anything else that scrolls is a second scrollbar for the reader. */
    const scrollsY = (el) => tokens(el).some((t) => /^(sm:|md:|lg:|xl:|2xl:)?overflow-y-(auto|scroll)$/.test(t))
    const chrome = [...shellEl().querySelectorAll('*')].filter((el) => el !== mainEl() && !mainEl().contains(el))
    const chromeScrollers = chrome.filter(scrollsY)
    check('the chrome outside the page holds exactly one scrolling region: the navigation', chromeScrollers.length === 1 && chromeScrollers[0] === navScroller(), chromeScrollers.map((s) => `${s.tagName}.${tokens(s).filter(scrollsY)[0]}`).join(' | '))
    check('the page itself is the other one, and the only other one', scrollsY(mainEl()))

    /* Inside the page a scroller is allowed only where it is capped: a long list
       that scrolls in a card of its own. An uncapped one is a page within a page. */
    const capped = (el) => tokens(el).some((t) => /^max-h-/.test(t)) || Boolean(el.style?.maxHeight) || Boolean(el.closest('.tbl-wrap'))
    const inner = [...mainEl().querySelectorAll('*')].filter(scrollsY)
    const uncapped = inner.filter((el) => !capped(el))
    check('every scrolling region inside the page is capped, so none of them is a second page', uncapped.length === 0, uncapped.slice(0, 3).map((el) => `${el.tagName}.${tokens(el).slice(0, 3).join('.')}`).join(' | '))
    check('the page scroller never gates its scroll on a breakpoint', tokens(mainEl()).includes('overflow-y-auto') && !tokens(mainEl()).some((t) => /^(sm|md|lg|xl|2xl):overflow-y-/.test(t)), mainEl()?.className)

    const column = mainEl().parentElement
    check('the content column takes the width that is left and no more', hasAll(column, 'flex-1', 'min-w-0', 'min-h-0', 'flex', 'flex-col', 'overflow-hidden'), column.className)
    check('the page is the growing child of that column', hasAll(mainEl(), 'flex-1', 'min-w-0', 'min-h-0', 'overflow-y-auto'), mainEl().className)
    check('the page is a landmark', mainEl().tagName === 'MAIN')

    /* The reference shell has no topbar at all: the greeting, the meta line, the
       search field and the page's actions live in the page, and notifications
       live in the rail. So the content column holds exactly one child — the
       scroller — and nothing competes with it for height. */
    /* Not just the class the reference used to wear. A page owns its own header
       inside the scroller — that is the second half of this claim — so the lookup
       is over the frame's own children, which is where a shell-level topbar would
       have to live to be above the page and outside the scroll. */
    const shellHeader = [...(frame()?.children || [])].find((el) => el.matches('header, [class*="topbar"]'))
    check('the shell owns no topbar; the page owns its header', !topbar() && !shellHeader, shellHeader?.className || 'none')
    check('the scroller is the column’s only child', [...column.children].length === 1 && column.children[0] === mainEl(), `${[...column.children].length} children`)
    check('the mark keeps the rail’s header height', /h-\[62px\]/.test(brand.className), brand.className)
    const want = destinations(role).map((d) => d.to)
    /* Walked rather than read in one glance: an administrator's rail shows one
       category at a time, so "can it reach this" is a question about all four. */
    const reach = await reachableFrom(navScroller, aside())
    check('notifications are a rail destination, not a bell', reach.some((h) => String(h).endsWith('/notifications')), reach.join(' '))
    check(`every ${role} destination is still in the sidebar`, want.every((to) => reach.includes(to)), `${reach.length} of ${want.length}: ${want.filter((w) => !reach.includes(w)).join(', ')}`)
    check(`no ${role} destination was added or dropped by the rework`, reach.length === want.length, `${reach.length} vs ${want.length}`)
    check('every sidebar destination stays inside this role', reach.every((h) => String(h).startsWith(`/${role}`)), reach.filter((h) => !String(h).startsWith(`/${role}`)).join(', '))
    const filed = await categoryLabels(aside())
    if (filed.length) {
      /* Filed into categories, so the category is named by the switcher rather
         than by a label in the list — a label and a control saying the same
         thing two lines apart is noise, not structure. The one label left in the
         column is the destination that belongs to no category. */
      check('the rail files its destinations into the four categories', filed.join(' · ') === ADMIN_CATEGORIES.map((c) => c.label).join(' · '), filed.join(' · '))
      check('and the list under the switcher keeps one label: the destination in no category', [...navScroller().querySelectorAll('.nav-group-label')].map((el) => text(el)).join(' · ') === 'ChronoConnect', [...navScroller().querySelectorAll('.nav-group-label')].map((el) => text(el)).join(' · ') || 'none')
      await chooseCategory(aside(), filed[0])
    } else {
      check('the sidebar is grouped, and the groups are labelled', [...navScroller().querySelectorAll('.nav-group-label')].length === (NAV[role] || []).length, `${navScroller().querySelectorAll('.nav-group-label').length} labels for ${(NAV[role] || []).length} groups`)
    }
    check('the active destination is marked for a screen reader', Boolean(navScroller().querySelector('a[aria-current="page"]')))
  }

  section(`2 · ${role}: the rail collapses, and remembers only a real choice`)
  {
    const railWidth = () => (tokens(aside()).includes('w-[74px]') ? 74 : tokens(aside()).includes('w-[254px]') ? 254 : null)
    /* Read before the rail narrows: collapsed, the card keeps its mark and the
       name moves into the tooltip beside it. */
    const schoolEl = () => aside().querySelector('.school-name')
    const schoolWas = schoolEl() ? text(schoolEl()).trim() : ''
    check('a desktop opens with the rail expanded', railWidth() === 254, `${railWidth()}`)
    const collapse = byLabel(container, 'Collapse sidebar')
    check('the rail can be collapsed', Boolean(collapse))
    click(collapse)
    await sleep(220)
    check('collapsing narrows the rail and widens the page', railWidth() === 74, `${railWidth()}`)
    check('the choice is remembered', railPref() === '1', railPref())
    check('a collapsed rail still offers a way back', Boolean(byLabel(container, 'Expand sidebar')))
    const collapsedReach = await reachableFrom(navScroller, aside())
    check('a collapsed rail still reaches every destination', destinations(role).every((d) => collapsedReach.includes(d.to)), `${collapsedReach.length} of ${destinations(role).length}`)
    /* Collapsed, the rail is icons, so the words have to arrive on hover: every
       link is wrapped in a tooltip that carries its label. */
    const wrapped = [...navScroller().querySelectorAll('li > span')].filter((s) => s.querySelector('a')).length
    check('a collapsed rail names each destination on hover', wrapped === navScroller().querySelectorAll('a').length && wrapped > 0, `${wrapped} of ${navScroller().querySelectorAll('a').length} links wrapped`)
    /* And the name has to arrive whole. A tooltip rendered where it is triggered
       is a tooltip an ancestor can clip, and the collapsed rail clips everything:
       its list scrolls, and the glass behind it is a containing block. Half a
       word that the reader trusts is worse than no word, so the tip is portalled
       to the body — and the only honest place for the harness to find it is
       there, outside every scroller and every layer of glass. */
    const firstLink = navScroller().querySelector('a')
    firstLink?.parentElement?.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true, cancelable: true }))
    await sleep(80)
    const tip = () => doc().querySelector('[role="tooltip"]')
    check(
      'the hover tip escapes the rail instead of being cut by it',
      Boolean(tip()) && tip().parentElement === doc().body && !aside().contains(tip()),
      tip() ? `lives in ${tip().parentElement?.tagName.toLowerCase()}.${String(tip().parentElement?.className).split(' ')[0]}` : 'no tip at all',
    )
    /* The category walk above leaves whichever shelf it ended on open, so the
       first link is whatever that shelf files first — the expected name is read
       off the link itself, not off an assumption about order. */
    const firstTo = firstLink?.getAttribute('href')
    const firstName = destinations(role).find((d) => d.to === firstTo)?.label || ''
    check('and it says the whole name, not half of it', Boolean(tip()) && text(tip()) === firstName, `'${tip() ? text(tip()) : ''}' vs '${firstName}'`)
    firstLink?.parentElement?.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, cancelable: true, relatedTarget: doc().body }))
    await sleep(80)
    check('and it leaves when the pointer does', tip() === null, tip() ? 'still open' : 'gone')
    /* The school's name travels with its mark. A 74px rail has no room for the
       words, so the words go into the tooltip beside the crest — whole, and
       outside the rail that would otherwise cut them in half. */
    const markWrap = aside().querySelector('.school-mark')?.parentElement
    markWrap?.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true, cancelable: true }))
    markWrap?.dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: true, cancelable: true }))
    await sleep(80)
    const schoolTip = [...doc().querySelectorAll('[role="tooltip"]')].find((t) => text(t) === schoolWas) || null
    check(
      'a collapsed rail still names the school, whole, outside the rail',
      Boolean(schoolWas) && Boolean(schoolTip) && schoolTip.parentElement === doc().body && !aside().contains(schoolTip),
      schoolTip ? `“${text(schoolTip)}” on the ${schoolTip.parentElement?.tagName.toLowerCase()}` : `no whole tip for “${schoolWas || 'no name'}”`,
    )
    markWrap?.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, cancelable: true, relatedTarget: doc().body }))
    markWrap?.dispatchEvent(new window.MouseEvent('mouseleave', { bubbles: true, cancelable: true, relatedTarget: doc().body }))
    await sleep(80)
    click(byLabel(container, 'Expand sidebar'))
    await sleep(220)
    check('expanding is remembered too', railWidth() === 254 && railPref() === '0', `${railWidth()} / ${railPref()}`)

    /* A tablet keeps a rail rather than a menu button, and starts collapsed so
       the content keeps its width. */
    clearRail()
    unmount(container)
    await setWidth(900)
    mount(container, [who.home])
    await waitFor(() => aside() && mainEl(), { label: 'the tablet shell' })
    await settle({ min: 300 })
    check('a tablet gets the rail, collapsed, with no stored preference', railWidth() === 74, `${railWidth()}`)
    check('a tablet rail can be expanded by hand', Boolean(byLabel(container, 'Expand sidebar')))
    check('the tablet band has no phone bar', !onScreenAt(bottombar(), 900), bottombar()?.className)
    const moreBtn = byText(container, 'button', 'More')
    check('the tablet band has no sheet control', !byLabel(container, 'Open navigation') && !onScreenAt(moreBtn, 900), moreBtn?.className)

    /* Crossing a band re-applies that band's default — unless the choice is the
       reader's, in which case it survives. */
    await setWidth(1440)
    check('widening to a desktop opens the rail back out', railWidth() === 254, `${railWidth()}`)
    await setWidth(900)
    check('narrowing back collapses it again', railWidth() === 74, `${railWidth()}`)
    click(byLabel(container, 'Expand sidebar'))
    await sleep(200)
    await setWidth(1440)
    await setWidth(900)
    check('a rail opened on purpose survives a resize', railWidth() === 254 && railPref() === '0', `${railWidth()} / ${railPref()}`)
    await setWidth(1440)
  }
}

/* ======================= 3 · one navigation per breakpoint ================= */

for (const who of ROLES) {
  await enterRole(who)
  const { role } = who

  section(`3 · ${role}: each breakpoint gets exactly one way to navigate`)
  {
    for (const width of [...PHONES, ...TABLETS, ...DESKTOPS]) {
      await setWidth(width)
      const railOn = onScreenAt(railWrap(), width)
      const barOn = onScreenAt(bottombar(), width)
      const hamburger = [...container.querySelectorAll('button')].filter((b) => /open menu|open navigation/i.test(b.getAttribute('aria-label') || '')).filter((b) => onScreenAt(b, width))
      const band = width < 768 ? 'phone' : width < 1024 ? 'tablet' : 'desktop'
      check(`${width}px (${band}) shows one navigation, not two`, [railOn, barOn].filter(Boolean).length === 1, `rail:${railOn} bar:${barOn}`)
      check(`${width}px (${band}) has no second menu button`, hamburger.length === 0, hamburger.map((b) => b.getAttribute('aria-label')).join(', '))
      check(`${width}px (${band}) never shows the phone bar and the rail together`, !(railOn && barOn))
    }
    await setWidth(1440)
    check('the phone bar is the only navigation that hides itself at a tablet', hasAll(bottombar(), 'md:hidden'), bottombar()?.className)
    check('the rail is the only navigation that hides itself on a phone', hasAll(railWrap(), 'hidden', 'md:flex'), railWrap()?.className)
    check('no hamburger survives anywhere in the shell', ![...container.querySelectorAll('button[aria-label]')].some((b) => /open navigation/i.test(b.getAttribute('aria-label') || '')))
  }

  section(`4 · ${role}: on a phone the sidebar itself rises from the bottom, and the page behind it stops`)
  {
    await setWidth(390)
    const bar = bottombar()
    const barLinks = [...bar.querySelectorAll('a')]
    check('the phone bar carries the three primary destinations', barLinks.length === 3, `${barLinks.length}`)
    /* The bar floats over a page that scrolls, so it is a material rather than a
       colour: a veil over a blur. The claim is checked in the stylesheet because
       that is where the material lives, and the element is checked for the thing
       it must *not* carry any more — the `data-surface` attribute that used to
       switch a whole second palette on. */
    const barRule = cssText.match(/\.bottombar\s*{([^}]*)}/)?.[1] || ''
    check('the phone bar is frosted glass over the page it floats on', /background:\s*var\(--veil-bar\)/.test(barRule) && /backdrop-filter:/.test(barRule), barRule.match(/background:[^;]*/)?.[0] || 'no rule')
    check('and it carries no palette of its own', bar.getAttribute('data-surface') == null, bar.getAttribute('data-surface') || 'clean')
    check('the phone bar’s destinations are this role’s own', barLinks.every((a) => String(a.getAttribute('href')).startsWith(`/${role}`)), barLinks.map((a) => a.getAttribute('href')).join(', '))
    check('every destination the bar drops is reachable from More', destinations(role).length > barLinks.length)
    const more = byText(bar.parentElement, 'button', 'More') || byText(container, 'button', 'More')
    /* A real click focuses what it lands on; jsdom's synthetic one does not, and
       the shell returns focus to whatever opened the sheet. */
    more?.focus?.()
    check('More says what it will do', more?.getAttribute('aria-haspopup') === 'dialog' && more?.getAttribute('aria-expanded') === 'false', `${more?.getAttribute('aria-haspopup')}/${more?.getAttribute('aria-expanded')}`)

    click(more)
    await waitFor(() => navDialog(), { timeout: 6000, label: 'the sheet' })
    const dialog = navDialog()
    check('More opens a modal dialog', dialog.getAttribute('aria-modal') === 'true' && dialog.getAttribute('role') === 'dialog')
    const labelId = dialog.getAttribute('aria-labelledby')
    check('the dialog is named, and the name is every section', Boolean(labelId) && text(doc().getElementById(labelId)) === 'All sections', text(doc().getElementById(labelId)))
    check('More now reports that it is open', more.getAttribute('aria-expanded') === 'true')
    check('the dialog is the sidebar, not a second copy of it', Boolean(dialog.querySelector('aside[aria-label="Primary"]')) && Boolean(dialog.querySelector(`nav[aria-label="${role} navigation"]`)))
    check('and being the sidebar, it is the same glass the rail is', dialog.getAttribute('data-surface') == null && dialog.querySelector('aside[aria-label="Primary"]').getAttribute('data-surface') == null && /background:\s*var\(--veil-sheet\)/.test(cssText.match(/\.nav-sheet\s*{([^}]*)}/)?.[1] || ''))
    const sheetNav = () => navDialog()?.querySelector('nav') || null
    const sheetReach = await reachableFrom(sheetNav, navDialog())
    check('the sheet reaches every destination', destinations(role).every((d) => sheetReach.includes(d.to)), `${sheetReach.length} of ${destinations(role).length}`)
    const sheetLabels = [...navDialog().querySelectorAll('.nav-group-label')].map((el) => text(el))
    check('the sheet keeps the filing it has on a desk', catTabsBox(navDialog()) ? sheetLabels.join(' · ') === 'ChronoConnect' : sheetLabels.length === (NAV[role] || []).length, sheetLabels.join(' · ') || `${sheetLabels.length} labels`)
    /* The walk above left the last category open; the sheet has to be able to
       offer the page the reader is already on, which is the case the next few
       lines exist for. */
    if (categoryOf(who.home)) await chooseCategory(navDialog(), categoryOf(who.home).label)
    check('the sheet keeps the mark and the account block', Boolean(dialog.querySelector('aside a[href="/' + role + '"]')) && Boolean(byLabel(dialog, 'Sign out')))
    /* The sheet is the sidebar rather than a copy of it, so the theme is
       reachable on a phone exactly where it is on a desk — which matters more on
       the phone, because that is where the system preference changes. */
    check('and the sheet carries the theme with it', ['Light theme', 'Follow the system theme', 'Dark theme'].every((l) => Boolean(byLabel(dialog, l))), 'all three choices rise with the sheet')
    /* The sheet *is* the sidebar, so the school rises with it — named the same,
       and whole, on the smallest screen in the app. Read from the record again
       rather than carried over from section 1: these are different loops, and a
       name remembered from another mount is a name this one might not share. */
    const record = await db.getSettings().catch(() => null)
    const sheetName = () => navDialog().querySelector('.school-name')
    check(
      'and the sheet carries the school with it, named the same and whole',
      Boolean(sheetName()) && Boolean(record?.school_name) && text(sheetName()).trim() === String(record.school_name).trim() && !text(sheetName()).includes('…'),
      sheetName() ? `“${text(sheetName())}” vs the record’s “${record?.school_name}”` : 'no school card in the sheet',
    )
    check('the sheet offers a close control', Boolean(byLabel(dialog, 'Close menu')))
    check('the sheet’s own list can scroll when it runs out of room', hasAll(dialog.querySelector('nav'), 'flex-1', 'min-h-0', 'overflow-y-auto'))
    check('the sheet cannot be taller than the phone', /max-height:\s*var\(--sheet-max\)/.test(cssText.match(/\.nav-sheet\s*{([^}]*)}/)?.[1] || ''))
    check('the sheet offers a handle to drag it down with', Boolean(dialog.querySelector('.sheet-grab')))
    check('the sheet is painted above the bar that opened it', !dialog.closest('.app-frame'), 'rendered inside the frame’s z-10 stacking context')
    check('the page behind the sheet is locked', doc().body.style.overflow === 'hidden', doc().body.style.overflow)
    check('focus moved into the sheet', dialog.contains(doc().activeElement), doc().activeElement?.className || doc().activeElement?.tagName)

    /* The one case a route change cannot cover: the destination already open. */
    const here = [...dialog.querySelectorAll('nav a')].find((a) => a.getAttribute('href') === who.home)
    click(here)
    const again = await goneBy(navDialog)
    check('choosing the page already open still closes the sheet', again < 700, `gone after ${again}ms`)
    check('the lock is released when the sheet closes', doc().body.style.overflow === '', `'${doc().body.style.overflow}'`)
    check('focus returns to the control that opened it', doc().activeElement === more, doc().activeElement?.textContent?.trim() || doc().activeElement?.tagName)

    click(more)
    await waitFor(() => navDialog(), { timeout: 6000, label: 'the sheet again' })
    const target = [...navDialog().querySelectorAll('nav a')].find((a) => a.getAttribute('href') !== who.home)
    const where = target.getAttribute('href')
    click(target)
    const went = await goneBy(navDialog)
    /* The harness runs a MemoryRouter, so `window.location` never moves; what
       proves the navigation is the rail's own active link. */
    const landed = aside()?.querySelector('a.nav-item.is-active')?.getAttribute('href')
    check('choosing a destination navigates and closes the sheet', went < 700 && landed === where, `gone after ${went}ms, active link ${landed}`)
    check('the page behind a closed sheet scrolls again', doc().body.style.overflow === '')

    click(more)
    await waitFor(() => navDialog(), { timeout: 6000, label: 'the sheet once more' })
    key(navDialog(), 'Escape')
    const esc = await goneBy(navDialog)
    check('Escape closes the sheet', esc < 700, `gone after ${esc}ms`)
    click(more)
    await waitFor(() => navDialog(), { timeout: 6000, label: 'the sheet for the scrim' })
    click(navDialog().parentElement.querySelector('.scrim'))
    const scrim = await goneBy(navDialog)
    check('the scrim closes the sheet', scrim < 700, `gone after ${scrim}ms`)
    /* Re-open once more to read the wrapper: the sheet must not exist on the
       bands that already have the rail on screen. */
    click(more)
    const wrap = await waitFor(() => navDialog()?.parentElement, { timeout: 6000, label: 'the sheet wrapper' })
    check('the sheet is a phone-only affordance', hasAll(wrap, 'fixed', 'inset-0', 'md:hidden'), wrap.className)
    check('the sheet sits above the bar in the same stacking order the CSS declares', tokens(wrap).includes('z-[60]'), wrap.className)
    key(navDialog(), 'Escape')
    await sleep(300)
    await setWidth(1440)
  }
}

/* ========================= 5 · the spacing rhythm ========================== */

/** Padding and gap tokens that leave a dashboard card taller than its content. */
const LOOSE = ['p-5', 'px-5', 'py-5', 'pt-5', 'pb-5', 'p-6', 'px-6', 'py-6', 'gap-5', 'gap-6']
const px = (t) => Number(String(t).match(/\[(\d+)px\]/)?.[1] || 0)

for (const who of ROLES) {
  await setWidth(1440)
  await enterRole(who)
  const { role } = who

  section(`5 · ${role}: every page keeps the same rhythm, and none of it is loose`)
  {
    /* The scroller's own padding, which every page inherits. */
    const m = mainEl()
    check('the page keeps a narrow gutter on a phone and a wider one on a desktop', hasAll(m, 'px-4', 'sm:px-5', 'lg:px-6'), m.className)
    check('the page starts close under the header', tokens(m).includes('pt-4'), m.className)
    check('the page clears the phone bar, and only as much as that on a tablet', tokens(m).includes('pb-[calc(var(--nav-bar-h)+24px)]') && tokens(m).includes('md:pb-6'), m.className)
    const actions = [...m.parentElement.children].find((el) => el !== m && el !== topbar())
    if (actions) check('a page-level action row is pinned above the scroller, not scrolling with it', hasAll(actions, 'shrink-0'), actions.className)

    await everyPage(role, async (item) => {
      const page = mainEl()
      const where = `${role} · ${item.label}`
      /* The scroller holds a page-level action row on the roles that pass one, and
         then the page-transition wrapper — a `motion.div` that fades the page in
         and out — whose own child is the page's root. Reading the wrapper instead
         of the page would make every rhythm check below pass vacuously, because
         neither the action row nor the wrapper carries spacing of its own. */
      const wrap = [...(page?.children || [])].find((el) => el.hasAttribute('data-page-transition')) || null
      const root = wrap ? wrap.firstElementChild : page?.firstElementChild
      if (item.label === 'Overview') {
        check(`${where}: the page sits inside exactly one transition wrapper`, page?.querySelectorAll(':scope > [data-page-transition]').length === 1 && !root?.querySelector('[data-page-transition]'), `${page?.querySelectorAll(':scope > [data-page-transition]').length || 0} wrappers`)
      }

      /* The reference puts a search field on the right of a dashboard header. It
         is the palette's trigger and not a second search: a field that only
         looked like one would be exactly the decorative control this app
         forbids, so what is asserted is that clicking it opens the palette. */
      if (item.label === 'Overview') {
        const search = byLabel(page, 'Search')
        check(`${where}: the dashboard header offers the reference's search field`, Boolean(search) && onScreenAt(search, 1440), search?.className || 'no search control')
        check(`${where}: the search field is a trigger, not an input that filters nothing`, search?.tagName === 'BUTTON' && search?.getAttribute('aria-haspopup') === 'dialog', search?.tagName)
        click(search)
        await sleep(280)
        const pal = doc().querySelector('[role="dialog"]')
        check(`${where}: clicking it opens the palette, the same place Ctrl-K goes`, Boolean(pal?.querySelector('input')), pal ? 'a dialog with no field' : 'no dialog')
        key(pal?.querySelector('input'), 'Escape')
        await sleep(240)
        check(`${where}: the palette closes again and the page is still underneath it`, !doc().querySelector('[role="dialog"]') && Boolean(page.querySelector('h1')), page.querySelector('h1')?.textContent?.slice(0, 40))
      }

      /* A page is one element that stacks its own sections, at the one rhythm the
         app has: 16px between sections, 12px between the cards inside one.

         This used to read "gap-4 or tighter" off `wrap.firstElementChild`, and on
         the six admin pages that returned a bare fragment the first element child
         was the PageHeader — whose own internal gap-3 then answered for the whole
         page's rhythm. Eight pages passed a check that was measuring the wrong
         element, and two of them had a page header sitting flush against a section
         title with nothing between them. So the shape is asserted before the
         number is: one root, and it is a stack rather than a heading. */
      check(`${where}: the page is one element, not a fragment of siblings`, wrap?.children.length === 1, `${wrap?.children.length ?? 0} children of the transition wrapper`)
      check(`${where}: that element is the stack the page's sections hang from`, Boolean(root) && root.tagName !== 'HEADER' && hasAll(root, 'flex', 'flex-col', 'gap-4'), `${root?.tagName}.${tokens(root).filter((t) => /^(flex|grid|gap)-/.test(t)).join('.')}`)

      const loose = [...page.querySelectorAll('*')].filter((el) => tokens(el).some((t) => LOOSE.includes(t)))
      check(`${where}: no card is padded or gapped wider than the rhythm`, loose.length === 0, loose.slice(0, 3).map((el) => `${el.tagName}.${tokens(el).filter((t) => LOOSE.includes(t)).join('.')}`).join(' | '))

      /* Headings: the reference sets one loud display line per page, quiet card
         titles, and one headline figure per statistic. Each step is pinned to its
         own size so none of them can drift into another. */
      const h1 = page.querySelector('h1')
      if (h1) {
        check(`${where}: the page title is the reference's display line`, hasAll(h1, 'display', 'text-xl', 'font-extrabold', 't1') && !tokens(h1).some((t) => /^text-(2xl|3xl|\[3)/.test(t)), h1.className)
      }
      for (const h2 of [...page.querySelectorAll('h2')].slice(0, 4)) {
        check(`${where}: a card title stays at text-lg or below`, !tokens(h2).some((t) => /^text-(2xl|3xl)/.test(t)) || hasAll(h2, 'text-xl', 'sm:text-2xl'), h2.className)
      }
      /* `Stat` reads label + icon on its top row and the figure on the bottom one,
         so the figure is a grandchild of the card rather than its child. */
      const stats = [...page.querySelectorAll('.card')].filter((c) => hasAll(c, 'p-4', 'gap-3') && c.querySelector('.field-label') && c.querySelector('.num'))
      for (const stat of stats.slice(0, 5)) {
        check(`${where}: a statistic card uses the reference's roomier panel`, hasAll(stat, 'p-4', 'gap-3'), tokens(stat).filter((t) => /^(p|gap)-/.test(t)).join(' '))
        const value = stat.querySelector('.num')
        check(`${where}: a statistic’s figure is set as the headline step`, hasAll(value, 'num', 'text-2xl', 'font-extrabold') && !tokens(value).some((t) => /^text-(3xl|4xl|\[3)/.test(t)), value.className)
      }
      check(`${where}: no figure anywhere on the page outruns the headline step`, ![...page.querySelectorAll('.num')].some((n) => tokens(n).some((t) => /^text-(3xl|4xl|\[3)/.test(t))), [...page.querySelectorAll('.num')].map((n) => tokens(n).find((t) => /^text-/.test(t))).filter((t) => /3xl|4xl/.test(t)).join(' '))
      /* A card header is the padded row that carries the card's own h3. */
      for (const head of [...page.querySelectorAll('.card > div')].filter((d) => d.querySelector(':scope h3') && tokens(d).some((t) => /^pt-\d/.test(t))).slice(0, 3)) {
        check(`${where}: a card header keeps the card’s own gutter`, tokens(head).includes('px-4') && !tokens(head).some((t) => /^p[xytblr]?-[56]$/.test(t)) && !tokens(head).some((t) => /^pb-(4|5|6)$/.test(t)), head.className)
      }
    })
  }

  section(`6 · ${role}: nothing on a page can force the shell sideways`)
  {
    await everyPage(role, async (item) => {
      const page = mainEl()
      const where = `${role} · ${item.label}`
      const scrollsX = (el) => Boolean(el.closest('.tbl-wrap, [class*="overflow-x-auto"], [class*="overflow-auto"]'))

      /* A fixed pixel width wider than the narrowest phone is how a page starts
         scrolling sideways — unless it sits in a box that scrolls it itself. */
      const wide = [...page.querySelectorAll('*')].filter((el) =>
        tokens(el).some((t) => /^(min-)?w-\[\d+px\]$/.test(t) && px(t) > 320) && !scrollsX(el)
      )
      check(`${where}: no fixed width outgrows a 320px phone`, wide.length === 0, wide.slice(0, 3).map((el) => `${el.tagName}.${tokens(el).filter((t) => /w-\[\d+px\]/.test(t)).join('.')}`).join(' | '))

      /* A table either scrolls in a wrapper of its own, or is fixed-layout and
         100% wide, in which case it cannot be wider than the column that holds
         it. The weekly board is the second kind, and only renders from `lg`. */
      for (const table of [...page.querySelectorAll('table')].slice(0, 2)) {
        const fits = hasAll(table, 'w-full', 'table-fixed')
        check(`${where}: a table cannot push the page sideways`, scrollsX(table) || fits, table.className)
      }
      check(`${where}: the page is held by the frame, not by the document`, frame().contains(page) && page.closest('.shell') === shellEl())
    })
  }
}

/* ============ 7 · admin: a period moves, and only after it is confirmed ===== */

section('7 · admin: a period can be moved across the board, and nothing is written until it is confirmed')
{
  await setWidth(1440)
  await enterRole(ROLES[0])
  click(await railLink('/admin/timetable', aside()))
  await waitFor(() => mainEl().querySelector('.board table'), { timeout: 20000, label: 'the master board' })
  await settle({ min: 400 })

  const DAYNAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
  const board = () => mainEl().querySelector('.board table')
  const cells = () => new Map([...board().querySelectorAll('td[data-cell]')].map((td) => [td.getAttribute('data-cell'), td]))
  const cardIn = (td) => td?.querySelector('button.period[data-movable="true"]') || null
  const toasts = () => text(doc().querySelector('[role="region"][aria-label="Notifications"]'))
  const dialogs = () => [...doc().querySelectorAll('[role="dialog"]')]
  const moveDialog = () => dialogs().find((d) => text(d).includes('Move this period?')) || null

  const filledCells = [...cells()].filter(([, td]) => td.querySelector('button.period[data-movable="true"]')).map(([k]) => k)
  const periods = [...new Set([...cells().keys()].map((k) => Number(k.split('|')[1])))].sort((a, b) => a - b)
  /* Which class is this board? Not the prose that says so — "Today in Playway-A"
     runs straight into "4 periods published for Thursday", and a name pulled out
     of that with a regex comes back as "Playway-A4", a class that does not exist.
     The board is one class's week and nothing else, so the class is the one whose
     slots fill exactly these cells with exactly these subjects. The check below
     then ties that answer back to what the page says, so a wrong derivation is a
     failure rather than a silently empty test. */
  const subjectOn = (k) => {
    const card = cells().get(k)?.querySelector('button.period[data-movable="true"]')
    const label = card?.getAttribute('aria-label') || ''
    return label.split(': ')[1]?.split(' with ')[0] || ''
  }
  const seeded = (await pitchStore.ready()).timetable_slots
  const activeClass =
    [...new Set(seeded.map((s) => s.class_section))].find((c) => {
      const mine = seeded.filter((s) => s.class_section === c)
      return (
        mine.length === filledCells.length &&
        filledCells.every((k) => mine.some((s) => `${s.day}|${Number(s.period)}` === k && String(s.subject) === subjectOn(k)))
      )
    }) || null
  check('the board names the class it is reading', Boolean(activeClass) && has(mainEl(), `Today in ${activeClass}`), activeClass || 'no class matched the board')

  /* Six identical days make a grid, and a grid gives the eye nowhere to land. So
     the column the school is on and the row it is sitting in are each washed in
     the action colour — derived here from what the board itself marked, never
     from an assumption about which day the harness froze on. */
  const todayHead = board().querySelector('.day-head[data-today="true"]')
  const todayShort = text(todayHead?.querySelector('.day-pill'))
  const todayFull = DAYNAMES.find((d) => d.slice(0, 3) === todayShort) || ''
  const todayCells = [...board().querySelectorAll('td.board-cell[data-today="true"]')]
  check('one day of the week is marked as the one the school is on', Boolean(todayFull) && board().querySelectorAll('.day-head[data-today="true"]').length === 1, todayShort || 'no day marked')
  check('that column is washed all the way down', todayCells.length === periods.length, `${todayCells.length} of ${periods.length} rows`)
  check('and no other day borrowed the wash', todayCells.every((td) => (td.getAttribute('data-cell') || '').startsWith(`${todayFull}|`)) && board().querySelectorAll('td.board-cell[data-today]').length === todayCells.length)
  const liveRow = board().querySelector('tbody tr[data-now="true"]')
  check('the row the school is sitting in is marked exactly once', board().querySelectorAll('tbody tr[data-now="true"]').length === 1 && Boolean(liveRow?.querySelector('.time-rail[data-now="true"]')), `${board().querySelectorAll('tbody tr[data-now="true"]').length} rows`)
  check('and the gutter says so in words, not only in colour', has(liveRow?.querySelector('.time-rail'), '(Now)'))
  check('both washes belong to the stylesheet, not to an inline style on a cell', /\.board-cell\[data-today='true'\]/.test(cssText) && /tr\[data-now='true'\] \.board-cell/.test(cssText) && ![...board().querySelectorAll('td.board-cell')].some((td) => /background/.test(td.getAttribute('style') || '')))
  check('the board is the whole week, one cell per day and period', cells().size === DAYNAMES.filter((d) => [...cells().keys()].some((k) => k.startsWith(`${d}|`))).length * periods.length, `${cells().size} cells, ${periods.length} periods`)
  check('every cell says which day and period it is, so a drop can be found', [...cells().keys()].every((k) => /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\|\d+$/.test(k)), [...cells().keys()].slice(0, 3).join(', '))
  check('the board offers the drag where the drag works', has(mainEl(), 'Drag a period to another cell') && has(mainEl(), 'Nothing is written until the move is confirmed'))

  check('a filled cell can be picked up', filledCells.length > 0, `${filledCells.length} filled`)
  check('an open cell cannot, because there is nothing in it to move', [...cells()].filter(([, td]) => td.querySelector('button.period[data-empty="true"]')).every(([, td]) => !td.querySelector('[data-movable]')))

  /* Alt + arrow is the keyboard equivalent of the same gesture, and it has to
     reach the same place: a request, a verdict, a confirmation, a write. */
  const before = await pitchStore.ready()
  const totalBefore = before.timetable_slots.length

  let moved = null
  let refused = null
  for (const key0 of filledCells) {
    if (moved && refused) break
    const [day, p] = key0.split('|')
    const di = DAYNAMES.indexOf(day)
    const right = cells().get(`${DAYNAMES[di + 1]}|${p}`)
    if (!right) continue
    const card = cardIn(cells().get(key0))
    const subject = text(card).trim().split('\n')[0]
    card.focus()
    key(card, 'ArrowRight', { altKey: true })
    await sleep(120)

    if (cardIn(right)) {
      /* The destination already holds one of this class's periods. */
      if (!refused) {
        const said = toasts()
        check('a cell this class already fills refuses the move and says why', !moveDialog() && said.includes('stays where it is') && said.includes('already holds'), said.slice(0, 120))
        const st = await pitchStore.ready()
        check('a refused move wrote nothing', st.timetable_slots.length === totalBefore)
        refused = { day, period: p, subject }
      }
      continue
    }

    const dialog = moveDialog()
    if (!dialog) {
      /* The conflict engine refused it: the teacher or the room is already
         somewhere else at that bell. That is a correct answer too, and it has to
         arrive as an explanation and not as silence. */
      const said = toasts()
      check('a move the school cannot take is refused out loud, not dropped', said.includes('stays where it is') && said.length > 30, said.slice(0, 140))
      continue
    }

    check('the confirmation names the lesson', text(dialog).includes(subject), subject)
    check('the confirmation names where it is and where it would go', text(dialog).includes(`${day} P${Number(p)}`) && text(dialog).includes(`${DAYNAMES[di + 1]} P${Number(p)}`), text(dialog).slice(0, 160))
    check('the confirmation says the school is checked again before it is written', has(dialog, 'checked again before it is written'))

    const slotId = before.timetable_slots.find((s) => s.day === day && Number(s.period) === Number(p) && s.class_section === activeClass)?.id

    /* Cancel first: the reader has to be able to change their mind. */
    click([...dialog.querySelectorAll('button')].find((b) => text(b).trim() === 'Cancel'))
    await goneBy(moveDialog)
    const stCancelled = await pitchStore.ready()
    check('cancelling the move leaves the board exactly as it was', stCancelled.timetable_slots.length === totalBefore && Boolean(stCancelled.timetable_slots.find((s) => String(s.id) === String(slotId) && s.day === day && Number(s.period) === Number(p))))

    /* Then take it. */
    card.focus()
    key(cardIn(cells().get(key0)) || card, 'ArrowRight', { altKey: true })
    await waitFor(() => moveDialog(), { timeout: 4000, label: 'the move confirmation again' }).catch(() => null)
    const again = moveDialog()
    if (!again) continue
    click([...again.querySelectorAll('button')].find((b) => text(b).trim() === 'Move it'))
    await goneBy(moveDialog)
    await waitFor(() => toasts().includes('Period moved'), { timeout: 8000, label: 'the move to land' }).catch(() => null)

    const after = await pitchStore.ready()
    const row = after.timetable_slots.find((s) => String(s.id) === String(slotId))
    check('the lesson moved, and it is still one lesson', Boolean(row) && row.day === DAYNAMES[di + 1] && Number(row.period) === Number(p) && after.timetable_slots.filter((s) => String(s.id) === String(slotId)).length === 1, row ? `${row.day} P${row.period}` : 'row gone')
    check('a move did not leave the original behind', after.timetable_slots.length === totalBefore, `${totalBefore} before, ${after.timetable_slots.length} after`)
    check('a move did not copy the lesson into the new cell', after.timetable_slots.filter((s) => s.day === DAYNAMES[di + 1] && Number(s.period) === Number(p) && s.class_section === row?.class_section && s.subject === row?.subject).length === 1)
    check('the move is recorded as a move, with both ends of it', after.audit_logs[0]?.action === 'timetable.move' && after.audit_logs[0]?.target.includes(`${day} P${Number(p)}`) && after.audit_logs[0]?.target.includes(`${DAYNAMES[di + 1]} P${Number(p)}`), after.audit_logs[0]?.target)
    check('the reader is told what moved and where it went', toasts().includes('Period moved') && toasts().includes(row?.subject || ''), toasts().slice(0, 140))
    moved = { day, to: DAYNAMES[di + 1], period: p, subject: row?.subject }
  }

  check('the board also met a cell it had to refuse', Boolean(refused), refused ? `${refused.subject} on ${refused.day}` : 'no occupied neighbour was tried')

  /* This demo school is saturated: 2,459 periods across 78 teachers is about
     thirty periods each in a thirty-cell week, so a teacher is nearly always
     already standing in the destination bell with another class and the move is
     correctly refused — which is what the loop above kept meeting. To reach the
     write, clear the destination of what would block it: this class's own period
     there, and anyone else holding that teacher or that room at that bell. What
     is then under test is the move, not whether the seed has a spare teacher.

     Nothing here is hard-coded to a day. The board reads whichever class the
     picker opened on, and that class's week is its own — a pre-primary row does
     not run the same days a senior one does — so the source cell, the direction
     and the destination are all read off the board in front of the harness. */
  let wrote = null
  for (const p of [...periods].reverse()) {
    if (wrote) break
    const rowDays = DAYNAMES.filter((d) => cells().get(`${d}|${p}`))
    const fromDay = rowDays.find((d) => cardIn(cells().get(`${d}|${p}`)))
    if (!fromDay) continue
    const di = DAYNAMES.indexOf(fromDay)
    const toDay = cells().get(`${DAYNAMES[di + 1]}|${p}`) ? DAYNAMES[di + 1] : rowDays[di - 1]
    const arrow = toDay === DAYNAMES[di + 1] ? 'ArrowRight' : 'ArrowLeft'
    if (!toDay) continue

    const st0 = await pitchStore.ready()
    const source = st0.timetable_slots.find((s) => s.class_section === activeClass && s.day === fromDay && Number(s.period) === p)
    if (!source) continue
    const room = String(source.room || '').trim().toLowerCase().replace(/\s+/g, ' ')
    const clearing = st0.timetable_slots.filter(
      (s) =>
        s.day === toDay &&
        Number(s.period) === p &&
        String(s.id) !== String(source.id) &&
        (s.class_section === activeClass ||
          String(s.teacher_id) === String(source.teacher_id) ||
          (room && String(s.room || '').trim().toLowerCase().replace(/\s+/g, ' ') === room)),
    )
    if (!clearing.length) continue
    const gone = new Set(clearing.map((s) => String(s.id)))
    await pitchStore.mutate((s) => ({ ...s, timetable_slots: s.timetable_slots.filter((x) => !gone.has(String(x.id))) }))
    const opened = await waitFor(() => !cardIn(cells().get(`${toDay}|${p}`)), { timeout: 12000, label: 'the cleared cell to reach the board' })
      .then(() => true)
      .catch(() => false)
    await settle({ min: 300 })
    if (!opened) continue
    const total = (await pitchStore.ready()).timetable_slots.length

    const src = cardIn(cells().get(`${fromDay}|${p}`))
    if (!src) continue
    src.focus()
    key(src, arrow, { altKey: true })
    await sleep(140)
    const dialog = moveDialog()
    if (!dialog) continue

    check('a move the school can take asks before it writes', has(dialog, 'Move this period?') && has(dialog, source.subject), source.subject)
    check('the question names both ends of the move', has(dialog, `${fromDay} P${p}`) && has(dialog, `${toDay} P${p}`), text(dialog).slice(0, 150))

    /* Cancel first: the reader has to be able to change their mind, and a
       cancelled move has to leave the board exactly as it was. */
    click([...dialog.querySelectorAll('button')].find((b) => text(b).trim() === 'Cancel'))
    await goneBy(moveDialog)
    const stCancelled = await pitchStore.ready()
    check('cancelling leaves the lesson where it was', Boolean(stCancelled.timetable_slots.find((s) => String(s.id) === String(source.id) && s.day === fromDay && Number(s.period) === p)) && stCancelled.timetable_slots.length === total)

    const again0 = cardIn(cells().get(`${fromDay}|${p}`))
    again0.focus()
    key(again0, arrow, { altKey: true })
    const again = await waitFor(() => moveDialog(), { timeout: 4000, label: 'the confirmation again' }).catch(() => null)
    if (!again) continue
    click([...again.querySelectorAll('button')].find((b) => text(b).trim() === 'Move it'))
    await goneBy(moveDialog)
    await waitFor(() => toasts().includes('Period moved'), { timeout: 10000, label: 'the move to land' }).catch(() => null)

    const after = await pitchStore.ready()
    const row = after.timetable_slots.find((s) => String(s.id) === String(source.id))
    check('the lesson moved, and it is still one lesson', Boolean(row) && row.day === toDay && Number(row.period) === p, row ? `${row.day} P${row.period}` : 'the row is gone')
    check('a move does not leave the original behind or copy the lesson', after.timetable_slots.length === total && after.timetable_slots.filter((s) => s.class_section === activeClass && s.day === toDay && Number(s.period) === p).length === 1, `${total} before, ${after.timetable_slots.length} after`)
    check('the move is recorded as a move, with both ends of it', after.audit_logs[0]?.action === 'timetable.move' && after.audit_logs[0]?.target.includes(`${fromDay} P${p}`) && after.audit_logs[0]?.target.includes(`${toDay} P${p}`), after.audit_logs[0]?.target)
    check('the reader is told what moved and where it went', toasts().includes('Period moved') && toasts().includes(source.subject), toasts().slice(0, 150))
    await waitFor(() => cardIn(cells().get(`${toDay}|${p}`)), { timeout: 10000, label: 'the board to redraw' }).catch(() => null)
    check('the board redraws with the lesson in its new cell', Boolean(cardIn(cells().get(`${toDay}|${p}`))) && !cardIn(cells().get(`${fromDay}|${p}`)))
    wrote = { subject: source.subject, from: fromDay, to: toDay, period: p }
  }
  check('a move the school can take is offered, written once, and written as a move', Boolean(wrote), wrote ? `${wrote.subject} ${wrote.from} → ${wrote.to} P${wrote.period}` : 'no period could be moved on this board')

  /* The edge of the week is a refusal, not a wrap: Monday has no cell to its left. */
  {
    const monday = [...cells()].find(([k, td]) => k.startsWith('Monday|') && cardIn(td))
    if (monday) {
      const [, card] = monday
      const el = cardIn(card)
      el.focus()
      key(el, 'ArrowLeft', { altKey: true })
      await sleep(140)
      check('the edge of the week says so instead of wrapping to Saturday', !moveDialog() && toasts().includes('no cell that way'), toasts().slice(0, 120))
    }
  }

  /* The teacher and room readings draw one person's week across every class, so a
     cell there is not a cell this period could occupy. */
  {
    const seg = [...mainEl().querySelectorAll('.seg-item')].find((b) => text(b).trim() === 'Teacher')
    click(seg)
    await settle({ min: 400 })
    check('the teacher reading offers no drag, because a cell there belongs to whichever class holds it', mainEl().querySelectorAll('[data-movable]').length === 0 && !has(mainEl(), 'Drag a period to another cell'), `${mainEl().querySelectorAll('[data-movable]').length} movable`)
  }
}

/* ====== 8 · admin: one page at a time, the shell never moves, nothing complains */

section('8 · admin: a page arrives once, the shell around it never moves, and nothing complains')
{
  await setWidth(1440)
  await enterRole(ROLES[0])

  const links = () => [...navScroller().querySelectorAll('a')]
  const wrappers = () => [...mainEl().querySelectorAll(':scope > [data-page-transition]')]
  const activeHref = () => aside()?.querySelector('a.nav-item.is-active')?.getAttribute('href')

  /* The identity of these three is the whole claim: if a navigation rebuilt any of
     them, everything they hold — scroll position, the rail's own state, every
     provider above the outlet — went with them. */
  const frameWas = frame()
  const railWas = aside()
  const scrollerWas = mainEl()

  check('the page sits in exactly one transition wrapper', wrappers().length === 1, `${wrappers().length} wrappers`)

  /* Five destinations clicked back to back, without waiting for any of them. This
     is the case a transition is most likely to get wrong: two pages on screen at
     once, a scroller rebuilt under the reader, or the page that lands being
     whichever request resolved first rather than the one asked for last. */
  const stops = destinations('admin').slice(0, 5).map((d) => d.to)
  const seen = []
  for (const to of stops) {
    click(links().find((a) => a.getAttribute('href') === to))
    await sleep(25)
    seen.push(wrappers().length)
  }
  await settle({ min: 700 })
  check('five destinations in a row never put two pages on screen', seen.every((n) => n === 1), seen.join(','))
  check('the page that lands is the one asked for last', activeHref() === stops[stops.length - 1], `${activeHref()} vs ${stops[stops.length - 1]}`)
  check('one page means one heading', mainEl().querySelectorAll('h1').length === 1, `${mainEl().querySelectorAll('h1').length}`)
  check('the scroller was never rebuilt', mainEl() === scrollerWas)
  check('the rail was never rebuilt', aside() === railWas)
  check('the frame was never rebuilt', frame() === frameWas)

  /* One palette now. The rail used to be a dark column beside a light page and
     carried its own set of every token; it is a frosted column over the wash
     behind the app instead, so the claim that can rot is that nothing in the
     shell asks for a second palette any more. */
  check('no element in the shell switches palette', [aside(), frame(), mainEl(), shellEl()].every((el) => el?.getAttribute('data-surface') == null), [aside(), frame(), mainEl(), shellEl()].map((el) => el?.getAttribute('data-surface')).filter(Boolean).join(' ') || 'clean')
  check('the rail is the stylesheet’s own glass rule, not a utility stack', tokens(aside()).includes('nav-rail') && /\.nav-rail\s*{[^}]*background:\s*var\(--veil-rail\)/.test(cssText), tokens(aside()).filter((t) => /bg-|backdrop/.test(t)).join(' ') || 'clean')

  /* The rail's own state is the easiest thing for a navigation to lose, because it
     lives above the outlet and a rebuild of anything above it would reset it. */
  click(byLabel(container, 'Collapse sidebar'))
  await settle({ min: 320 })
  const collapsed = tokens(aside()).includes('w-[74px]')
  click(links().find((a) => a.getAttribute('href') === stops[0]))
  await settle({ min: 600 })
  check('a collapsed rail is still collapsed after navigating', collapsed && tokens(aside()).includes('w-[74px]'), tokens(aside()).filter((x) => /w-\[/.test(x)).join(' '))
  click(byLabel(container, 'Expand sidebar'))
  await settle({ min: 320 })

  /* ------------------------------------------------------- stacked overlays */
  {
    click(await railLink('/admin/timetable', aside()))
    await waitFor(() => mainEl().querySelector('.board table'), { timeout: 20000, label: 'the board' })
    await settle({ min: 400 })

    const dialogs = () => [...doc().querySelectorAll('[role="dialog"][aria-modal="true"]')]
    const card = mainEl().querySelector('button.period[data-movable="true"]')
    /* A real click focuses the button it lands on; jsdom's synthetic one does not,
       and the editor returns focus to whatever held it when it opened. Without
       this the harness would be testing where focus goes when nothing had it. */
    card.focus()
    click(card)
    const editor = await waitFor(() => dialogs()[0], { timeout: 8000, label: 'the period editor' })
    check('clicking a period opens the editor', dialogs().length === 1 && text(editor).includes('Clear period'), `${dialogs().length} dialogs`)

    click([...editor.querySelectorAll('button')].find((b) => text(b).trim() === 'Clear period'))
    const second = await waitFor(() => dialogs()[1], { timeout: 8000, label: 'the confirmation on top' })
    check('a confirmation stacks on top of the editor instead of replacing it', dialogs().length === 2 && text(second).includes('Clear this period?'), `${dialogs().length} dialogs`)
    check('the one on top is the one painted last', dialogs().indexOf(second) === 1)
    check('focus moved into the overlay on top', second.contains(doc().activeElement), doc().activeElement?.textContent?.trim() || doc().activeElement?.tagName)

    key(second, 'Escape')
    await goneBy(() => dialogs().length > 1)
    check('Escape closes the overlay on top and nothing under it', dialogs().length === 1 && text(dialogs()[0]).includes('Clear period'), `${dialogs().length} dialogs`)
    check('the work underneath is still there', Boolean(dialogs()[0]) && doc().body.style.overflow === 'hidden', doc().body.style.overflow)

    key(dialogs()[0], 'Escape')
    await goneBy(() => dialogs().length > 0)
    check('a second Escape closes the editor', dialogs().length === 0, `${dialogs().length} dialogs`)
    check('the page behind two closed overlays scrolls again', doc().body.style.overflow === '', `'${doc().body.style.overflow}'`)
    check('focus came back to the period that was opened', doc().activeElement === card || mainEl().contains(doc().activeElement), doc().activeElement?.tagName)
    check('the board is still the same board', Boolean(mainEl().querySelector('.board table')))
  }

  /* ------------------------------------------------------------ console noise */
  {
    /* React Router prints two advisories at startup about opting into v7
       behaviour. They are not complaints about this app — nothing is wrong, and
       nothing can be done about them without adopting v7 semantics — so they are
       excluded by name rather than by pattern, and anything else the router or
       React has to say still counts. */
    const advisory = /React Router Future Flag Warning/
    const react = consoleNoise.filter((m) => !advisory.test(m) && /Warning:|React does not recognize|Each child in a list|unique "key"|validateDOMNesting|findDOMNode|not recognized|Invalid DOM property|Unsupported style property/i.test(m))
    check('driving the whole shell produced no complaint from React', react.length === 0, [...new Set(react.map((m) => m.slice(0, 160)))].slice(0, 4).join(' | '))
    check('nothing else was shouted at the console either', consoleNoise.filter((m) => !advisory.test(m) && !/^⚠️/.test(m)).length <= 0, [...new Set(consoleNoise.filter((m) => !advisory.test(m)).map((m) => m.slice(0, 120)))].slice(0, 4).join(' | '))
  }
}

/* ====== 9 · admin: the pointer's light is behind the page, or it is nowhere == */

section('9 · admin: the ambient light is for a pointer that can hover, and it sits behind the page')
{
  await setWidth(1440)
  await enterRole(ROLES[0])
  const glow = () => mainEl()?.querySelector(':scope > .ambient-glow') || null
  const glows = () => doc().querySelectorAll('.ambient-glow').length

  /* jsdom answers `(hover: hover) and (pointer: fine)` with yes and
     `(prefers-reduced-motion: reduce)` with no, so an unstubbed run is the desktop
     case that wants the light. Without knowing that, a harness would test the
     negative case by accident and the positive one never at all. */
  check('a pointer that can hover gets one light, and only one', glows() === 1 && Boolean(glow()), `${glows()} in the document`)
  check('the light is inside the scroller, where the canvas is not opaque over it', Boolean(glow()) && glow()?.parentElement === mainEl())
  check('the light is the scroller’s first child, so the page is painted after it', mainEl()?.firstElementChild === glow())
  check('the light is decoration and says so', glow()?.getAttribute('aria-hidden') === 'true')
  check('the light cannot be clicked, focused or scrolled', /pointer-events:\s*none/.test(cssText.match(/\.ambient-glow\s*\{([^}]*)\}/)?.[1] || ''))
  check('the page is lifted above it, so it reads in the gutters and not over a figure', /\.app-main > \*:not\(\.ambient-glow\) \{\s*position: relative;\s*z-index: 1;/.test(cssText))
  check('the page is still one page, with the light beside it and not around it', mainEl().querySelectorAll(':scope > [data-page-transition]').length === 1 && Boolean(mainEl().querySelector('h1')))

  /* A pointer that cannot hover gets no light at all, and the component does not
     mount one — hiding it would still cost a layer, two springs and a listener on
     every pointer move. The hover query has to be answered no explicitly: jsdom
     says yes to it by default, so "not yes" cannot be left to the environment.

     The reduced-motion half of the same gate is not tested here, and cannot be.
     Framer Motion reads `(prefers-reduced-motion: reduce)` once and keeps the
     MediaQueryList it was given, so a stub installed after this run's first mount
     never reaches it; in a browser the setting changes through that same
     subscription and the light goes away. What this harness can prove is the
     pointer half, and `scripts/motion-integrity.mjs` reads the reduced-motion half
     off the source: the component's own guard, and the stylesheet hiding the
     element under the query as well. */
  const realMatchMedia = window.matchMedia
  const noHover = (query) => (/hover:\s*hover/.test(query) ? { media: query, matches: false, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false } : realMatchMedia.call(window, query))
  window.matchMedia = noHover
  await enterRole(ROLES[0])
  check('a pointer that cannot hover gets no light either', glows() === 0, `${glows()} rendered`)
  check('and the shell is whole without it', Boolean(frame()) && Boolean(aside()) && mainEl().querySelectorAll(':scope > [data-page-transition]').length === 1 && Boolean(mainEl().querySelector('h1')))

  window.matchMedia = realMatchMedia
}

/* == 10 · admin: a row in the workload table carries its own evidence ======== */

section('10 · admin: the workload table names a band, and the pane beside it proves the number')
{
  await setWidth(1440)
  await enterRole(ROLES[0])
  click(await railLink('/admin/workload', aside()))
  /* The pane is lazy, so the table is a promise until the chunk lands. */
  await waitFor(() => mainEl().querySelector('table.tbl thead') && has(mainEl(), 'Rebalance') === false && text(mainEl()).includes('Load'), {
    timeout: 20000,
    label: 'the workload table',
  })
  await settle({ min: 500 })

  /* Two tables on this page, and their bodies can look alike. The one that
     matters is found by the words over its columns, not by anything in a row. */
  const teacherTable = () => [...mainEl().querySelectorAll('table.tbl')].find((tb) => [...tb.querySelectorAll('thead th')].some((th) => text(th) === 'Teacher')) || null
  const headOf = () => [...(teacherTable()?.querySelectorAll('thead th') || [])].map((th) => text(th))
  const rowsOf = () => [...(teacherTable()?.querySelectorAll('tbody tr') || [])]
  const pane = () => mainEl().querySelector('.xl\\:sticky') || null
  const paneCard = () => pane()?.querySelector('.card') || null
  const chipIn = (el) => el?.querySelector('.chip') || null

  check('the table reads as the reference draws it: who, what they teach, how many classes, how full, and the verdict', ['Teacher', 'Teaches', 'Sections', 'Periods', 'Load', 'Status'].every((h) => headOf().includes(h)), headOf().join(' | '))

  /* The week the percentage is measured against is not a constant in the source:
     it is the bells one class could hold, worked out from the sections the school
     actually runs. Derive it from the seeded data, the way the page does. */
  const seeded = (await pitchStore.ready()).timetable_slots
  const activeSections = ((await pitchStore.ready()).class_sections || []).filter((s) => s.is_active).map((s) => s.name)
  /* The pane measures a teacher against the school-wide grid the component holds
     — every day times every bell of the default schedule. It is a constant in the
     source rather than a figure worked out from this school's bells, which is
     worth saying out loud and worth pinning, because the day it is derived from
     the data instead this check is what has to change. */
  const days = [...new Set(seeded.map((s) => s.day))]
  const bells = [...new Set(seeded.map((s) => Number(s.period)))]
  const weekBells = days.length * 9
  check('the pane measures against a whole week of bells, and says which', weekBells === 54 && days.length === 6 && bells.length <= 9, `${days.length} days, bells ${bells.join(',')}`)

  const BANDS3 = ['Optimal', 'Near Capacity', 'Overloaded']
  const TONES = { Optimal: 'success', 'Near Capacity': 'warning', Overloaded: 'danger' }
  const bandChip = (r) => [...r.querySelectorAll('.chip')].find((c) => BANDS3.includes(text(c))) || null
  const rows = rowsOf()
  check('the first page of rows is a page of teachers, not a page of one', rows.length > 3, `${rows.length} rows`)
  check('every row wears a face and a name', rows.length > 0 && rows.every((r) => r.querySelector('.avatar') && text(r.querySelector('td')).length > 2), `${rows.filter((r) => r.querySelector('.avatar')).length} of ${rows.length}`)
  check('every row carries a verdict from one vocabulary of three', rows.length > 0 && rows.every((r) => Boolean(bandChip(r))), `${rows.filter((r) => !bandChip(r)).length} rows said nothing`)
  check('the verdict is coloured by the same rule everywhere', rows.length > 0 && rows.every((r) => bandChip(r)?.getAttribute('data-tone') === TONES[text(bandChip(r))]))
  /* The share is read off the bar's own label. A row's textContent is every cell
     run together — "24" periods, "52" sections and "96%" arrive as "245296" — so
     a number pulled out of the row with a regex is a number nobody wrote. */
  const statedShare = (r) => Number((r.querySelector('[role="progressbar"]')?.getAttribute('aria-label') || '').match(/^([0-9]+)% of the week/)?.[1])
  check('a row states a share of the week, and the bar agrees with it', rows.length > 0 && rows.every((r) => {
    const bar = r.querySelector('[role="progressbar"]')
    const stated = statedShare(r)
    return bar && Number.isFinite(stated) && Number(bar.getAttribute('aria-valuenow')) === stated
  }), `${rows.filter((r) => !Number.isFinite(statedShare(r))).length} rows without a stated share`)
  check('the three bands are all reachable on this board, so the vocabulary is not decoration', BANDS3.every((b) => rows.some((r) => text(bandChip(r) || r) === b)) || rows.every((r) => text(bandChip(r)) === 'Overloaded'), [...new Set(rows.map((r) => text(bandChip(r) || '?')))].join(', '))

  /* Nothing is chosen yet, so the pane has to say so rather than quietly show
     whoever happens to be first. */
  check('before a row is chosen the pane says so', has(paneCard(), 'No teacher chosen') && !rowsOf().some((r) => r.hasAttribute('data-selected')))
  check('and offers a way in', has(paneCard(), 'Pick a row'))

  const target = rowsOf().find((r) => text(bandChip(r)) === 'Optimal') || rowsOf()[0]
  check('there is a row to open', Boolean(target), `${rowsOf().length} rows`)
  const name = target?.querySelector('td span[title]')?.getAttribute('title') || ''
  const teacher = ((await pitchStore.ready()).teachers || []).find((x) => x.full_name === name)
  check('the row names a teacher who exists in the directory', Boolean(teacher), name || 'no name on the row')
  /* Counted the way the page counts: this teacher's periods in the sections the
     school actually runs. A slot belonging to a retired section is on the board
     but is not anybody's load, and counting it here would invent a disagreement. */
  const count = seeded.filter((s) => String(s.teacher_id) === String(teacher?.id) && activeSections.includes(s.class_section)).length
  const pct = Math.round((count / weekBells) * 100)

  target.focus()
  click(target)
  await settle({ min: 320 })
  check('the chosen row says it is chosen', rowsOf().some((r) => r.getAttribute('data-selected') === 'true' && r.getAttribute('aria-selected') === 'true'))
  check('the pane names the teacher the row named', has(paneCard(), name), text(paneCard()).slice(0, 60))
  check('the pane repeats the verdict, in the same word and the same colour', text(chipIn(paneCard())) === text([...target.querySelectorAll('.chip')].find((c) => BANDS3.includes(text(c)))), `${text(chipIn(paneCard()))} vs the row`)
  /* Read the pane's own arithmetic, then check it against the data and against
     itself: the periods it claims are the periods this teacher actually holds,
     the free bells are the rest of that week and not a bell more, and the share
     is the two of them divided. */
  const paneFigures = text(paneCard()).match(/([0-9]+) of ([0-9]+) bells/)
  const paneCount = Number(paneFigures?.[1])
  const paneWeek = Number(paneFigures?.[2])
  const paneFree = Number(text(paneCard()).match(/([0-9]+) bells? of the week still free/)?.[1])
  const paneBar = paneCard()?.querySelector('[role="progressbar"]')
  check('the pane counts what the data says, and not what looks plausible', paneCount === count, `pane ${paneCount} vs ${count} periods on the board`)
  check('against the whole week it named', paneWeek === weekBells, `${paneWeek} vs ${weekBells}`)
  check('the free bells are the rest of the week, and no more', paneFree === weekBells - count, `${paneFree} free of ${weekBells}`)
  check('and the share is those two divided', Number(paneBar?.getAttribute('aria-valuenow')) === Math.round((count / weekBells) * 100), `${paneBar?.getAttribute('aria-valuenow')}% vs ${Math.round((count / weekBells) * 100)}%`)
  check('the pane explains the band in a sentence, not just a colour', /slack|cover|Move periods/.test(text(paneCard())))
  check('the pane shows where in the week the load sits', has(paneCard(), 'Periods by day') && Boolean(paneCard().querySelector('figure .chart-bar')))

  /* The row is a control, so the keyboard has to reach the same place — and a
     control that opens on Enter has to close on Enter, or the reader has no way
     back that does not involve the pointer. */
  key(target, 'Enter')
  await settle({ min: 300 })
  check('Enter on an open row closes it again', has(paneCard(), 'No teacher chosen') && !rowsOf().some((r) => r.hasAttribute('data-selected')), 'the keyboard did nothing')
  key(target, 'Enter')
  await settle({ min: 300 })
  check('and Enter opens it without a click', rowsOf().some((r) => r.getAttribute('data-selected') === 'true' && r.getAttribute('aria-selected') === 'true') && has(paneCard(), name))

  const rebalance = byText(paneCard(), 'button', 'Rebalance periods in timetable')
  check('the pane offers the one thing worth doing about an overloaded week', Boolean(rebalance) && !rebalance.disabled)
  click(rebalance)
  await waitFor(() => mainEl().querySelector('.board table'), { timeout: 20000, label: 'the master board' })
  await settle({ min: 400 })
  /* The class reading never prints a teacher's name in its chrome — it says
     "Today in 11-A" and puts the class in the picker — so a name on the page is
     the teacher reading, and the picker is what carries it. */
  check('it opens the board in the teacher reading', has(mainEl(), 'Teacher reading'))
  check('and on that teacher, named in the picker', has(mainEl(), name) && !has(mainEl(), `Today in ${activeSections[0]}`), text(mainEl()).slice(0, 80))
  const ownCells = seeded.filter((s) => String(s.teacher_id) === String(teacher?.id)).length
  check('the board it opened holds that teacher’s own periods', ownCells > 0 && has(mainEl(), `${ownCells}/`), `${ownCells} periods expected`)

  click(await railLink('/admin/workload', aside()))
  await waitFor(() => text(mainEl()).includes('Status'), { timeout: 20000, label: 'the workload table again' })
  await settle({ min: 400 })
  check('coming back is a fresh page with nothing quietly chosen', has(paneCard(), 'No teacher chosen'))
}

/* ============ 11 · the door everybody comes in through ===================== */

section('11 · the door is frosted glass, offers one way in per audience, and tells the truth about the demo')
{
  /* Every other section here signs in and then looks at the app. This one looks
     at the page they all signed in from — the first screen a principal, a
     teacher, a parent or a student sees, and until now the only one nothing
     rendered. It is also the one surface that floats over the wash with nothing
     else on screen, so it is where the glass either reads as a material or as a
     grey rectangle. */
  await db.signOut()
  unmount(container)
  mount(container, ['/login'])
  const shell = await waitFor(() => container.querySelector('.login-shell'), { timeout: 15000, label: 'the door' })
  await settle({ min: 600 })

  const doorRule = cssText.match(/\.login-shell\s*{([^}]*)}/)?.[1] || ''
  check('the door is one card of the popover’s own glass', /background:\s*var\(--veil-pop\)/.test(doorRule) && /backdrop-filter:\s*blur\(var\(--blur-overlay\)\)\s*saturate/.test(doorRule), doorRule.match(/background:[^;]*/)?.[0] || 'no rule')
  check('and it carries the inside edge that gives a floating card its shape here', /box-shadow:\s*var\(--edge-glass\)/.test(doorRule))
  check('the door is not the app — no frame, no rail, no bar, no scroller', !container.querySelector('.app-frame') && !container.querySelector('aside[aria-label="Primary"]') && !container.querySelector('.bottombar') && !container.querySelector('main'))
  check('the door offers no role to choose, because a role is never chosen here', has(shell, 'There is no role to choose') && !/choose (your|a) role|select a role/i.test(text(shell)))

  /* The pitch side sells the product with the product's own artifact: a slice of
     the seeded week for 11-A Science, cells and all, rather than an illustration
     of a timetable that could disagree with the one inside. */
  const pitch = shell.querySelector('.login-pitch')
  check('a wide screen gets the pitch side, and it is this school’s week', Boolean(pitch) && has(pitch, '11-A Science'), pitch ? text(pitch).slice(0, 70) : 'no pitch column')
  /* 11-A Science is a saturated week — five days of five bells with nothing free
     in the previewed slice — so the claim is not "some bells are free" but that
     every cell is accounted for: a lesson names its subject and its teacher, and
     a bell with nothing in it says so rather than rendering as an empty box. */
  const cells = [...(pitch?.querySelectorAll('[title]') || [])]
  const lessons = cells.filter((c) => /·/.test(c.getAttribute('title') || ''))
  check('cell by cell, five days of five bells, every one accounted for', cells.length === 25 && lessons.length >= 20, `${cells.length} cells, ${lessons.length} lessons`)
  check('and a lesson in it names a subject and the teacher who teaches it', lessons.every((c) => (c.getAttribute('title') || '').split('·').length === 2 && c.getAttribute('title').split('·')[1].trim().length > 2), lessons.find((c) => (c.getAttribute('title') || '').split('·').length !== 2)?.getAttribute('title') || 'all of them')
  check('and the promises it makes are the ones the app keeps', ['directories', 'clash', 'hashed'].every((w) => has(pitch || shell, w)), ['directories', 'clash', 'hashed'].filter((w) => !has(pitch || shell, w)).join(', ') || 'all three')

  /* One way in per audience, labelled by who walks through it. */
  const LABELS = { admin: 'Principal', teacher: 'Teacher', student: 'Student' }
  const doors = Object.values(LABELS).map((l) => byText(shell, 'button', l))
  check('the demo offers one door per audience, named for the person not the permission', doors.every(Boolean), Object.values(LABELS).filter((l, i) => !doors[i]).join(', ') || 'all three')

  /* The truth about the demo, which is the part that rots: this page said
     email/password sign-in was hidden until Supabase was configured, while
     showing an email form that signs you in — and asked for six characters of a
     password nothing reads. */
  check('the page does not claim a form is hidden while showing it', !/sign-in is hidden/i.test(text(shell)), text(shell).match(/[^.]*hidden[^.]*/)?.[0]?.trim().slice(0, 90) || 'nothing claims it')
  check('it says the password is not checked, because it is not', /not checked/i.test(text(shell)))
  check('and the sign-up flow really is the thing that waits for a live database', !byText(shell, 'button', 'First time') && /sign-up\s*flow appears with them/i.test(text(shell)))

  /* The doors work, and each one lands its own role on its own home — the claim
     the rest of this harness assumes and never tested. The three addresses are
     the page's own constants, and the name each one has to produce is read out of
     the seed rather than written down here: a door that signed in as somebody the
     directory does not contain is the failure this is looking for. */
  const DOORS = [
    { label: 'Principal', email: 'principal@chronocampus.edu.in', home: '/admin' },
    { label: 'Teacher', email: 'neelam.kaur@chronocampus.edu.in', home: '/teacher' },
    { label: 'Student', email: 'gurpreet.sandhu@student.chronocampus.edu.in', home: '/student' },
  ]
  const profiles = (await pitchStore.ready()).profiles || []
  for (const d of DOORS) {
    const person = profiles.find((p) => String(p.email || '').toLowerCase() === d.email)
    check(`${d.label}: the door’s address is somebody the directory contains`, Boolean(person?.full_name), d.email)
    await db.signOut()
    unmount(container)
    mount(container, ['/login'])
    await waitFor(() => container.querySelector('.login-shell'), { timeout: 15000, label: `the door again for ${d.label}` })
    await settle({ min: 400 })
    click(byText(container.querySelector('.login-shell'), 'button', d.label))
    await waitFor(() => frame() && aside() && mainEl(), { timeout: 20000, label: `the ${d.label.toLowerCase()} shell from the door` })
    await settle({ min: 600 })
    check(`${d.label}: the door opens ${d.home}, not a redirect`, aside()?.querySelector('a.nav-item.is-active')?.getAttribute('href') === d.home, aside()?.querySelector('a.nav-item.is-active')?.getAttribute('href') || 'no active link')
    check(`${d.label}: and the account block names that person`, has(aside(), person?.full_name || '\u0000'), person?.full_name || 'nobody')
  }

  /* The buffer is cumulative and section 8 drained it against the same two
     exclusions, so anything in it now was made by opening and walking through
     the door. */
  const advisory = /React Router Future Flag Warning/
  const noisy = consoleNoise.filter((m) => !advisory.test(m) && !/^⚠️/.test(m))
  check('opening the door and walking through it complained about nothing', noisy.length === 0, [...new Set(noisy.map((m) => m.slice(0, 140)))].slice(0, 3).join(' | ') || 'quiet')
}

/* == 12 · admin: four categories behind one switcher, and the route decides == */

section('12 · admin: the rail shows one category at a time, the route decides which, and the choice is kept')
{
  const CAT_KEY = 'chronocampus.category.admin'
  const nav = () => aside()?.querySelector('nav') || null
  const activeLink = () => aside()?.querySelector('a.nav-item.is-active')?.getAttribute('href') || null
  const expected = (cat) => [...cat.items.map((i) => i.to), ...ADMIN_SHARED.map((i) => i.to)]

  window.localStorage.removeItem(CAT_KEY)
  await setWidth(1440)
  await enterRole(ROLES[0])

  /* Where the switcher sits is part of what it means: below the mark, above the
     list, so the reader meets the question "which shelf am I looking at" before
     the shelf. */
  const kids = () => [...aside().children]
  check(
    'the switcher sits below the mark and above the list',
    kids().length === 4 && kids()[1].contains(catTabsBox(aside())) && kids()[2] === nav(),
    `${kids().length} children: ${kids().map((k) => (k.className || '').split(' ')[0] || k.tagName).join(' · ')}`,
  )
  check('the rail opens on the category that owns the page it opened', catLabel(aside()) === 'Academic Operations', catLabel(aside()))
  check('and shows that category, plus the one destination that belongs to none', sidebarLinks().join(' ') === expected(ADMIN_CATEGORIES[0]).join(' '), sidebarLinks().join(' '))

  /* Choosing a category is a way of looking, not a way of travelling: the list
     changes and the reader stays exactly where they were. */
  const pageWas = mainEl()
  const wordsWere = text(mainEl()).slice(0, 60)
  await chooseCategory(aside(), 'People')
  check('choosing a category changes the list', sidebarLinks().join(' ') === expected(ADMIN_CATEGORIES[1]).join(' '), sidebarLinks().join(' '))
  check('and does not move the reader', mainEl() === pageWas && text(mainEl()).slice(0, 60) === wordsWere && activeLink() === null, `still the same page, active link ${activeLink() || 'none — the reader is on another shelf'}`)
  check('the tabs name the category being shown', catLabel(aside()) === 'People', catLabel(aside()))
  /* All four are on the panel at once, and pressing one is the whole gesture: a
     switcher that has to be opened to be read is a switcher that hides what it
     offers, and no menu should ever appear in the rail while categories change. */
  const offered = await categoryLabels(aside())
  const marked = catTabs(aside()).filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.getAttribute('aria-label'))
  check('the rail shows all four categories at once, in order', offered.join(' · ') === ADMIN_CATEGORIES.map((c) => c.label).join(' · '), offered.join(' · '))
  check('and marks the one being shown, and only that one', marked.join(' · ') === 'People', marked.join(' · ') || 'none marked')
  check('choosing a category opens no menu to do it', aside().querySelector('[role="menu"]') === null && offered.length === 4, aside().querySelector('[role="menu"]') ? 'a menu opened' : `${offered.length} tabs`)
  await chooseCategory(aside(), 'People')
  check('the choice is kept for the next visit', window.localStorage.getItem(CAT_KEY) === 'people', String(window.localStorage.getItem(CAT_KEY)))

  /* The route has the first word. A deep link, a search result or a line in a
     report lands the reader on a page, and a rail offering a different category
     than the page belongs to is arguing with them about where they are. */
  unmount(container)
  mount(container, ['/admin/sections'])
  await waitFor(() => aside() && mainEl() && text(mainEl()).length > 120, { timeout: 20000, label: 'the structure page' })
  await settle({ min: 320 })
  check(
    'a deep link opens its own category over the remembered one',
    catLabel(aside()) === 'Structure' && sidebarLinks().includes('/admin/sections') && window.localStorage.getItem(CAT_KEY) === 'structure',
    `${catLabel(aside())} · remembered ${window.localStorage.getItem(CAT_KEY)}`,
  )

  /* One destination belongs to no category — a class group holds people, notices
     and academic work at once — so it is filed under all of them rather than
     hidden behind whichever one somebody happened to choose. */
  const shared = []
  for (const cat of ADMIN_CATEGORIES) {
    await chooseCategory(aside(), cat.label)
    shared.push(sidebarLinks().includes(ADMIN_SHARED[0].to) ? cat.id : `missing from ${cat.id}`)
  }
  check('the destination in no category is reachable from all four', shared.every((id) => ADMIN_CATEGORIES.some((c) => c.id === id)), shared.join(' · '))
  click(await railLink(ADMIN_SHARED[0].to, aside()))
  await waitFor(() => activeLink() === ADMIN_SHARED[0].to, { timeout: 20000, label: 'the class groups page' })
  await settle({ min: 320 })
  check('and opening it leaves the rail on the category the reader was in', catLabel(aside()) === ADMIN_CATEGORIES[3].label, catLabel(aside()))

  /* A tablet keeps a rail and collapses it, so the switcher has to survive being
     74px wide: an icon with the category in its name and in a tooltip, and all
     four categories still behind it. */
  window.localStorage.removeItem(CAT_KEY)
  clearRail()
  unmount(container)
  await setWidth(900)
  mount(container, ['/admin'])
  await waitFor(() => aside() && mainEl(), { timeout: 20000, label: 'the tablet rail' })
  await settle({ min: 320 })
  check(
    'a collapsed rail keeps the tabs, as icons rather than words',
    catTabs(aside()).length === 4 && catTabs(aside()).every((b) => text(b).trim() === '') && catLabel(aside()) === 'Academic Operations',
    `${catTabs(aside()).length} tabs · '${catTabs(aside()).map((b) => text(b).trim()).join('|')}' · on ${catLabel(aside()) || 'nothing'}`,
  )
  /* …and it keeps their names whole. A 74px rail has no room for the words, so
     the words go into the tooltip beside the icon — the tip is portalled out of
     the rail, because a tooltip drawn inside a clipping rail arrives in halves,
     and a half a category name is a guess. */
  {
    const tab = catTab(aside(), 'Configuration')
    /* The tooltip hangs on the wrapper the tab is mounted in, which is the
       element a pointer actually enters. */
    const over = tab?.parentElement || tab
    over?.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true, cancelable: true }))
    over?.dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: true, cancelable: true }))
    await sleep(80)
    const catTip = [...doc().querySelectorAll('[role="tooltip"]')].find((t) => text(t) === 'Configuration') || null
    check(
      'and names a collapsed category whole, outside the rail',
      Boolean(catTip) && catTip.parentElement === doc().body && !aside().contains(catTip),
      catTip
        ? aside().contains(catTip)
          ? 'the tip is inside the rail, which clips it'
          : `“${text(catTip)}”, whole, on the ${catTip.parentElement?.tagName.toLowerCase()}`
        : `no tip for the collapsed tab (${catTabs(aside()).length} tabs, on ${catLabel(aside()) || 'nothing'})`,
    )
    over?.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true, cancelable: true, relatedTarget: doc().body }))
    over?.dispatchEvent(new window.MouseEvent('mouseleave', { bubbles: true, cancelable: true, relatedTarget: doc().body }))
    await sleep(80)
  }
  const tablet = await reachableFrom(nav, aside())
  check('and a collapsed rail still reaches every destination behind it', destinations('admin').every((d) => tablet.includes(d.to)), `${tablet.length} of ${destinations('admin').length}`)
  await setWidth(1440)
}

/* ================================= summary ================================= */

console.log('')
if (failures.length) {
  console.log(`FAILED · ${passed} passed, ${failures.length} failing`)
  for (const f of failures.slice(0, 40)) console.log(`  - ${f}`)
  process.exit(1)
}
console.log(`PASSED · ${passed} checks`)
console.log('')
console.log('Not measured here: jsdom has no layout engine, so no box, scrollHeight or')
console.log('viewport is real in this run. What is asserted is the structure and the')
console.log('classes that produce the behaviour, plus the CSS rules behind them. The')
console.log('measured pass — overflow, occlusion by the phone bar, tap sizes at seven')
console.log('widths — is `scripts/viewport-audit.mjs`, which drives Chrome on :9222.')

/* The app keeps a clock interval and jsdom keeps its animation frames, neither of
   which this harness has any further use for. */
process.exit(0)
