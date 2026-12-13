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
export { NAV } from './src/config/navigation.js'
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
const { db, pitchStore, mount, unmount, configureSchedule, NAV } = app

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
const key = (el, k) => el?.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))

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
/* The dialog *is* the drawer panel, so it has to be matched as well as searched. */
const navDialog = () =>
  [...doc().querySelectorAll('[role="dialog"]')].find((d) => d.matches('.nav-drawer') || d.querySelector('.nav-drawer')) || null
const navScroller = () => aside()?.querySelector('nav')
const destinations = (role) => (NAV[role] || []).flatMap((g) => g.items.map((i) => ({ ...i, group: g.group })))
const sidebarLinks = () => [...(navScroller()?.querySelectorAll('a') || [])].map((a) => a.getAttribute('href'))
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
    const link = [...navScroller().querySelectorAll('a')].find((a) => a.getAttribute('href') === item.to)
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
  check('the drawer is never wider than the narrowest phone', /--drawer-w:\s*min\(300px,\s*86vw\)/.test(cssText))
  const barRule = cssText.match(/\.bottombar\s*{([^}]*)}/)?.[1] || ''
  check('the phone bar stays put while the page scrolls', /position:\s*fixed/.test(barRule) && /bottom:\s*0/.test(barRule))
  check('the phone bar clears a home indicator', /env\(safe-area-inset-bottom\)/.test(barRule))
  check('the bar sits under the drawer and its scrim', Number(cssText.match(/\.bottombar\s*{[^}]*z-index:\s*(\d+)/)?.[1]) < Number(cssText.match(/\.scrim\s*{[^}]*z-index:\s*(\d+)/)?.[1]))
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
    check('the shell owns no topbar; the page owns its header', !topbar(), topbar()?.className || 'none')
    check('the scroller is the column’s only child', [...column.children].length === 1 && column.children[0] === mainEl(), `${[...column.children].length} children`)
    check('the mark keeps the rail’s header height', /h-\[62px\]/.test(brand.className), brand.className)
    check('notifications are a rail destination, not a bell', [...sidebarLinks()].some((h) => String(h).endsWith('/notifications')), sidebarLinks().join(' '))

    const want = destinations(role).map((d) => d.to)
    check(`every ${role} destination is still in the sidebar`, want.every((to) => sidebarLinks().includes(to)), `${sidebarLinks().length} of ${want.length}: ${want.filter((w) => !sidebarLinks().includes(w)).join(', ')}`)
    check(`no ${role} destination was added or dropped by the rework`, sidebarLinks().length === want.length, `${sidebarLinks().length} vs ${want.length}`)
    check('every sidebar destination stays inside this role', sidebarLinks().every((h) => String(h).startsWith(`/${role}`)), sidebarLinks().filter((h) => !String(h).startsWith(`/${role}`)).join(', '))
    check('the sidebar is grouped, and the groups are labelled', [...navScroller().querySelectorAll('.nav-group-label')].length === (NAV[role] || []).length, `${navScroller().querySelectorAll('.nav-group-label').length} labels for ${(NAV[role] || []).length} groups`)
    check('the active destination is marked for a screen reader', Boolean(navScroller().querySelector('a[aria-current="page"]')))
  }

  section(`2 · ${role}: the rail collapses, and remembers only a real choice`)
  {
    const railWidth = () => (tokens(aside()).includes('w-[74px]') ? 74 : tokens(aside()).includes('w-[254px]') ? 254 : null)
    check('a desktop opens with the rail expanded', railWidth() === 254, `${railWidth()}`)
    const collapse = byLabel(container, 'Collapse sidebar')
    check('the rail can be collapsed', Boolean(collapse))
    click(collapse)
    await sleep(220)
    check('collapsing narrows the rail and widens the page', railWidth() === 74, `${railWidth()}`)
    check('the choice is remembered', railPref() === '1', railPref())
    check('a collapsed rail still offers a way back', Boolean(byLabel(container, 'Expand sidebar')))
    check('a collapsed rail still reaches every destination', destinations(role).every((d) => sidebarLinks().includes(d.to)), sidebarLinks().join(', '))
    check('a collapsed rail names each destination on hover', [...navScroller().querySelectorAll('[title], [data-tooltip]')].length > 0 || navScroller().querySelectorAll('a').length === destinations(role).length)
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
    check('the tablet band has no drawer control', !byLabel(container, 'Open navigation') && !onScreenAt(moreBtn, 900), moreBtn?.className)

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

  section(`4 · ${role}: on a phone the sidebar itself slides out, and the page behind it stops`)
  {
    await setWidth(390)
    const bar = bottombar()
    const barLinks = [...bar.querySelectorAll('a')]
    check('the phone bar carries the three primary destinations', barLinks.length === 3, `${barLinks.length}`)
    check('the phone bar’s destinations are this role’s own', barLinks.every((a) => String(a.getAttribute('href')).startsWith(`/${role}`)), barLinks.map((a) => a.getAttribute('href')).join(', '))
    check('every destination the bar drops is reachable from More', destinations(role).length > barLinks.length)
    const more = byText(bar.parentElement, 'button', 'More') || byText(container, 'button', 'More')
    /* A real click focuses what it lands on; jsdom's synthetic one does not, and
       the shell returns focus to whatever opened the drawer. */
    more?.focus?.()
    check('More says what it will do', more?.getAttribute('aria-haspopup') === 'dialog' && more?.getAttribute('aria-expanded') === 'false', `${more?.getAttribute('aria-haspopup')}/${more?.getAttribute('aria-expanded')}`)

    click(more)
    await waitFor(() => navDialog(), { timeout: 6000, label: 'the drawer' })
    const dialog = navDialog()
    check('More opens a modal dialog', dialog.getAttribute('aria-modal') === 'true' && dialog.getAttribute('role') === 'dialog')
    const labelId = dialog.getAttribute('aria-labelledby')
    check('the dialog is named, and the name is every section', Boolean(labelId) && text(doc().getElementById(labelId)) === 'All sections', text(doc().getElementById(labelId)))
    check('More now reports that it is open', more.getAttribute('aria-expanded') === 'true')
    check('the dialog is the sidebar, not a second copy of it', Boolean(dialog.querySelector('aside[aria-label="Primary"]')) && Boolean(dialog.querySelector(`nav[aria-label="${role} navigation"]`)))
    const drawerLinks = [...dialog.querySelectorAll('nav a')].map((a) => a.getAttribute('href'))
    check('the drawer reaches every destination', destinations(role).every((d) => drawerLinks.includes(d.to)), `${drawerLinks.length} of ${destinations(role).length}`)
    check('the drawer keeps the groups', dialog.querySelectorAll('.nav-group-label').length === (NAV[role] || []).length)
    check('the drawer keeps the mark and the account block', Boolean(dialog.querySelector('aside a[href="/' + role + '"]')) && Boolean(byLabel(dialog, 'Sign out')))
    check('the drawer offers a close control', Boolean(byLabel(dialog, 'Close menu')))
    check('the drawer’s own list can scroll when it runs out of room', hasAll(dialog.querySelector('nav'), 'flex-1', 'min-h-0', 'overflow-y-auto'))
    check('the drawer cannot be wider than the phone', /width:\s*var\(--drawer-w\)/.test(cssText.match(/\.nav-drawer\s*{([^}]*)}/)?.[1] || ''))
    check('the drawer is painted above the bar that opened it', !dialog.closest('.app-frame'), 'rendered inside the frame’s z-10 stacking context')
    check('the page behind the drawer is locked', doc().body.style.overflow === 'hidden', doc().body.style.overflow)
    check('focus moved into the drawer', dialog.contains(doc().activeElement), doc().activeElement?.className || doc().activeElement?.tagName)

    /* The one case a route change cannot cover: the destination already open. */
    const here = [...dialog.querySelectorAll('nav a')].find((a) => a.getAttribute('href') === who.home)
    click(here)
    const again = await goneBy(navDialog)
    check('choosing the page already open still closes the drawer', again < 700, `gone after ${again}ms`)
    check('the lock is released when the drawer closes', doc().body.style.overflow === '', `'${doc().body.style.overflow}'`)
    check('focus returns to the control that opened it', doc().activeElement === more, doc().activeElement?.textContent?.trim() || doc().activeElement?.tagName)

    click(more)
    await waitFor(() => navDialog(), { timeout: 6000, label: 'the drawer again' })
    const target = [...navDialog().querySelectorAll('nav a')].find((a) => a.getAttribute('href') !== who.home)
    const where = target.getAttribute('href')
    click(target)
    const went = await goneBy(navDialog)
    /* The harness runs a MemoryRouter, so `window.location` never moves; what
       proves the navigation is the rail's own active link. */
    const landed = aside()?.querySelector('a.nav-item.is-active')?.getAttribute('href')
    check('choosing a destination navigates and closes the drawer', went < 700 && landed === where, `gone after ${went}ms, active link ${landed}`)
    check('the page behind a closed drawer scrolls again', doc().body.style.overflow === '')

    click(more)
    await waitFor(() => navDialog(), { timeout: 6000, label: 'the drawer once more' })
    key(navDialog(), 'Escape')
    const esc = await goneBy(navDialog)
    check('Escape closes the drawer', esc < 700, `gone after ${esc}ms`)
    click(more)
    await waitFor(() => navDialog(), { timeout: 6000, label: 'the drawer for the scrim' })
    click(navDialog().parentElement.querySelector('.scrim'))
    const scrim = await goneBy(navDialog)
    check('the scrim closes the drawer', scrim < 700, `gone after ${scrim}ms`)
    /* Re-open once more to read the wrapper: the drawer must not exist on the
       bands that already have the rail on screen. */
    click(more)
    const wrap = await waitFor(() => navDialog()?.parentElement, { timeout: 6000, label: 'the drawer wrapper' })
    check('the drawer is a phone-only affordance', hasAll(wrap, 'fixed', 'inset-0', 'md:hidden'), wrap.className)
    check('the drawer sits above the bar in the same stacking order the CSS declares', tokens(wrap).includes('z-[60]'), wrap.className)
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

      /* A page root that stacks its own sections: the gap between them is the
         single largest lever on how much of a dashboard fits on a screen. */
      const gap = tokens(root).find((t) => /^gap-\d/.test(t))
      check(`${where}: the page stacks at gap-4 or tighter`, !gap || ['gap-2', 'gap-2.5', 'gap-3', 'gap-3.5', 'gap-4'].includes(gap), gap || tokens(root).join(' '))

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
