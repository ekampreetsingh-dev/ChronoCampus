#!/usr/bin/env node
/**
 * The motion contract, read off the source.
 *
 * Motion is the easiest thing in an interface to let rot: it decays one
 * component at a time, as somebody types a duration that felt right at the time,
 * animates a width because it was the property that changed, or adds a shimmer
 * that never stops. None of that breaks a build or a render, so nothing catches
 * it — until the app has eleven easings and a scroll that costs frames.
 *
 * So this gate reads the files rather than the screen. Every check here is a rule
 * from the motion system, and every one of them can fail: a bare `duration: 0.3`
 * in a component, a keyframe that animates `width`, a `backdrop-filter`, a second
 * `MotionConfig`, an `addEventListener` with no matching removal. What it cannot
 * tell you is whether the result looks good — that is what the browser is for —
 * but it can tell you whether the system is still one system.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = new URL('..', import.meta.url).pathname
const SRC = join(ROOT, 'src')

let passed = 0
const failures = []

function check(name, condition, detail = '') {
  if (condition) passed += 1
  else failures.push(`${name}${detail ? ` — ${detail}` : ''}`)
  console.log(`  ${condition ? 'ok  ' : 'FAIL'} ${name}${condition || !detail ? '' : ` — ${detail}`}`)
}

const section = (title) => console.log(`\n${title}`)

/* ------------------------------------------------------------------- sources */

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(js|jsx|css)$/.test(entry)) out.push(full)
  }
  return out
}

const files = walk(SRC).map((f) => ({ path: relative(ROOT, f), text: readFileSync(f, 'utf8') }))
const file = (suffix) => files.find((f) => f.path.endsWith(suffix))
const css = file('src/index.css').text
const motion = file('src/lib/motion.js').text
const uiMotion = file('src/components/ui/motion.jsx').text
const shell = file('src/components/shell/AppShell.jsx').text
const primitives = file('src/components/ui/primitives.jsx').text
const pageTransition = file('src/components/shell/PageTransition.jsx').text
const app = file('src/App.jsx').text
const charts = file('src/components/ui/charts.jsx').text
const board = file('src/components/timetable/Board.jsx').text
const admin = file('src/pages/Admin/AdminSection.jsx').text
const data = file('src/lib/supabase.js').text

/** Every match of `re` across every source file, tagged with where it came from.
    The flag is forced on: a non-global pattern would throw rather than report
    nothing, and "nothing" is the answer most of these checks are hoping for. */
const everywhere = (re) => {
  const global = re.global ? re : new RegExp(re.source, `${re.flags}g`)
  return files.flatMap((f) => [...f.text.matchAll(global)].map((m) => ({ ...f, match: m[0] })))
}

/* ---------------------------------------------- 1. one system, one vocabulary */

section('1 · the whole app animates with one vocabulary, kept in one file')

const PRESETS = ['DURATION', 'EASE', 'EASE_SOFT', 'SPRING_SNAPPY', 'PAGE', 'RISE', 'STAGGER', 'STAGGER_ITEM', 'HOVER_LIFT', 'TAP', 'PRESS', 'MODAL', 'SCRIM', 'DRAWER_RIGHT', 'DRAWER_LEFT', 'POP', 'TOAST', 'COUNT', 't']
check('src/lib/motion.js exists and names every preset', PRESETS.every((name) => new RegExp(`export const ${name}\\b`).test(motion)), PRESETS.filter((n) => !new RegExp(`export const ${n}\\b`).test(motion)).join(', '))

/* Stylesheet durations are the CSS half of the system and have their own rule
   below; this one is about components reaching for a number of their own. */
const bareDuration = everywhere(/duration:\s*[0-9.]/).filter((f) => /\.(js|jsx)$/.test(f.path) && !f.path.endsWith('src/lib/motion.js'))
check('no component invents its own duration', bareDuration.length === 0, bareDuration.map((f) => `${f.path}: ${f.match}`).join(' | '))

const bareEase = everywhere(/ease:\s*[\['"]|ease:\s*cubic-bezier/).filter((f) => !f.path.endsWith('src/lib/motion.js'))
check('no component invents its own curve', bareEase.length === 0, bareEase.map((f) => `${f.path}: ${f.match}`).join(' | '))

/* The five durations are the whole scale, and the longest of them is shorter than
   the time a reader spends deciding whether a page has changed. */
/* Read out of the DURATION block only: a preset elsewhere in the file is allowed
   its own numbers, and a drag's elasticity is not a step on the time scale. */
const scaleBlock = motion.match(/export const DURATION = \{([\s\S]*?)\n\}/)?.[1] || ''
const scale = [...scaleBlock.matchAll(/(\w+):\s*([0-9.]+),/g)].map((m) => [m[1], Number(m[2])])
check('the duration scale is six steps and the longest is under half a second', scale.length === 6 && scale.every(([, v]) => v <= 0.45), scale.map(([k, v]) => `${k} ${v}`).join(', '))

const literalCurves = [...css.matchAll(/cubic-bezier\([^)]*\)/g)]
/* A CSS transition and a Framer animation are the same gesture drawn by two
   engines, so they have to be the same curve. The stylesheet spells it once, as
   `--ease-glass`, and `EASE` in the motion library spells the same four numbers;
   the softer companion for anything that travels further than a few pixels is
   authored only in the library, where the motion is. */
const glass = css.match(/--ease-glass:\s*cubic-bezier\(([^)]*)\)/)?.[1] || ''
const easeJs = (motion.match(/export const EASE = \[([^\]]*)\]/)?.[1] || '').split(',').map((n) => n.trim())
check('the stylesheet spells exactly one curve, as a token', literalCurves.length === 1 && glass !== '', `${literalCurves.length} cubic-bezier literals`)
check('and it is the same curve the motion library hands Framer', glass.split(',').map((n) => n.trim()).join(' ') === easeJs.join(' '), `css ${glass} vs js ${easeJs.join(' ')}`)

const tailwindEase = everywhere(/ease-\[cubic-bezier/)
check('no markup hard-codes a curve the stylesheet already owns', tailwindEase.length === 0, tailwindEase.map((f) => f.path).join(', '))

/* --------------------------------------------------- 2. transform and opacity */

section('2 · nothing animates but transform and opacity')

const keyframes = [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?)\n\}/g)]
const animated = keyframes.flatMap(([, name, body]) => [...body.matchAll(/^\s{4}([a-z-]+):/gm)].map((m) => m[1]))
const offLimits = [...new Set(animated.filter((p) => p !== 'transform' && p !== 'opacity'))]
check(`${keyframes.length} keyframes animate only transform and opacity`, offLimits.length === 0, offLimits.join(', '))

const usedKeyframes = [...css.matchAll(/animation:\s*([\w-]+)/g)].map((m) => m[1])
const dead = keyframes.map(([, name]) => name).filter((name) => !usedKeyframes.includes(name))
check('every keyframe has something that uses it', dead.length === 0, dead.join(', '))

const layoutTransitions = [...css.matchAll(/transition:[^;]*\b(width|height|top|left|right|bottom|margin|padding|inset)\b/g)]
check('no stylesheet transition animates a layout property', layoutTransitions.length === 0, layoutTransitions.map((m) => m[0].trim()).join(' | '))

const arbitrary = everywhere(/transition-\[(width|height|top|left|right|bottom|margin|padding)\]/)
check('the rail is the one thing that animates a width, because it has no other way to collapse', arbitrary.length === 1 && arbitrary[0].path.endsWith('AppShell.jsx') && arbitrary[0].match === 'transition-[width]', arbitrary.map((f) => `${f.path}: ${f.match}`).join(' | '))

check('nothing reaches for transition-all', everywhere(/transition-all/).length === 0)

/* Comments stripped: prose inside a rule is not a declaration, and a rule that
   explains why it does *not* transition a property would otherwise read as one
   that does. */
const barFill = (css.match(/\.bar-fill\s*\{([^}]*)\}/)?.[1] || '').replace(/\/\*[\s\S]*?\*\//g, '')
check('a bar sets its width once and moves with a transform', /width:\s*var\(--pct/.test(barFill) && !/transition:/.test(barFill), barFill.trim().slice(0, 90))

/* ------------------------------------------------------ 3. nothing runs forever */

section('3 · only two animations loop, and both are bounded by a loading state')

const looping = [...css.matchAll(/([^{}]+)\{[^}]*animation:[^;}]*infinite/g)].map((m) => m[1].trim().split('\n').pop().trim())
const ALLOWED_LOOPS = ['.spin', '.skel::after']
check('the only looping animations are the spinner and the skeleton sheen', looping.length === ALLOWED_LOOPS.length && ALLOWED_LOOPS.every((s) => looping.includes(s)), looping.join(', '))

const ambient = /@media \(prefers-reduced-motion: reduce\) \{\s*\.ambient-glow \{\s*display: none;/.test(css) && /@media \(hover: none\), \(pointer: coarse\) \{\s*\.ambient-glow \{\s*display: none;/.test(css)
check('the pointer glow is switched off for reduced motion and for a thumb', ambient)
check('the pointer glow cannot be clicked through and never scrolls', /\.ambient-glow \{[^}]*pointer-events: none/.test(css) && /\.ambient-glow \{[^}]*position: fixed/.test(css))
check('the component behind it does not even mount one on a touch device', /if \(!on\) return null/.test(uiMotion) && /useDecorativeMotion/.test(uiMotion))
check('decorative motion is refused for reduced motion as well as for a thumb', /setOn\(Boolean\(hover\) && !reduced\)/.test(uiMotion) && /const reduced = useReducedMotion\(\)/.test(uiMotion))

/* ------------------------------------------------------------- 4. no glass tax */

section('4 · no blur, and no overlay animated twice')

check('the stylesheet has no backdrop-filter', !/backdrop-filter/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')))
check('no component reaches for backdrop-blur', everywhere(/backdrop-blur/).length === 0)

const retired = ['pop-in', 'slide-in', 'drawer-in', 'toast-in']
check('the keyframes that used to introduce overlays are gone, so they cannot outrank the exit', retired.every((name) => !css.includes(name)), retired.filter((n) => css.includes(n)).join(', '))

const presence = [
  ['the modal', /export function Modal\([\s\S]*?AnimatePresence/],
  ['the drawer', /export function Drawer\([\s\S]*?AnimatePresence/],
  ['the menu', /export function Dropdown\([\s\S]*?AnimatePresence/],
  ['the toasts', /export function Toaster\([\s\S]*?AnimatePresence/],
]
for (const [name, re] of presence) check(`${name} animates out as well as in`, re.test(primitives))
check('the phone navigation animates out as well as in', /AnimatePresence>[\s\S]{0,400}nav-drawer/.test(shell))

/* ------------------------------------------------------- 5. the page transition */

section('5 · a page arrives once, and the shell around it never moves')

check('the page transition waits, so two pages are never on screen together', /AnimatePresence mode="wait"/.test(pageTransition))
check('it is keyed on the pathname, so a query or a hash is not a new page', /key=\{pathname\}/.test(pageTransition))
check('the first paint of a session is not animated', /initial=\{false\}/.test(pageTransition))
check('it returns the new page to the top of the scroller', /scrollTop = 0/.test(pageTransition))
check('the scroller itself is no longer keyed on the route', !/key=\{location\.pathname\}/.test(shell))
check('all three roles put their outlet inside it', ['src/pages/StudentPortal.jsx', 'src/pages/TeacherPortal.jsx', 'src/pages/Admin/AdminSection.jsx'].every((p) => /<PageTransition>/.test(file(p).text)))

/* --------------------------------------------------------- 6. reduced motion */

section('6 · reduced motion is decided once, and decides the whole app')

const configs = everywhere(/<MotionConfig/).filter((f) => /\.jsx$/.test(f.path))
check('one MotionConfig, at the root', configs.length === 1 && configs[0].path.endsWith('src/App.jsx') && /reducedMotion="user"/.test(app), configs.map((f) => f.path).join(', '))
check('the stylesheet clamps what Framer does not own', /@media \(prefers-reduced-motion: reduce\) \{\s*\*,\s*\*::before,\s*\*::after \{[^}]*animation-duration: 0\.01ms[^}]*animation-iteration-count: 1[^}]*transition-duration: 0\.01ms/.test(css))
check('a reveal never hides content where nothing can observe it', /canObserve/.test(uiMotion) && /useState\(\(\) => !canObserve\(\) \|\| reduced\)/.test(uiMotion))
/* A component nobody renders is not a capability, it is dead code with a doc
   comment. Both of these have to be in use, and the stagger on every dashboard
   that has widgets to stagger. */
const reveals = files.filter((f) => /<Reveal[\s>]/.test(f.text))
check('the reveal is used, and only for a section below the fold', reveals.length === 1 && reveals.every((f) => /AnalyticsTab/.test(f.path)), reveals.map((f) => f.path).join(', '))
const staggers = files.filter((f) => /<StaggerGrid[\s>]/.test(f.text))
check('all three dashboards stagger their widgets, and so does the analytics', staggers.length === 4 && ['StudentPortal', 'TeacherPortal', 'AdminSection', 'AnalyticsTab'].every((n) => staggers.some((f) => f.path.includes(n))), staggers.map((f) => f.path).join(', '))
check('the only IntersectionObserver in the app is behind that test', everywhere(/new IntersectionObserver/).every((f) => f.path.endsWith('src/components/ui/motion.jsx')))
check('a counter gives a reduced-motion reader the figure at once', /if \(reduced\) \{\s*mv\.set\(target\)/.test(uiMotion))
check('a counter stops its own animation when it is unmounted', /return \(\) => controls\.stop\(\)/.test(uiMotion))

/* ------------------------------------------- 7. gestures are two values, shared */

section('7 · a control answers a pointer the same way everywhere')

check('no component invents its own hover or press', everywhere(/while(Hover|Tap|Focus)=\{\{/).length === 0, everywhere(/while(Hover|Tap|Focus)=\{\{/).map((f) => f.path).join(', '))
check('the two gestures live in the primitives, and a disabled control gets neither', /const GESTURE = \{ whileHover: \{ y: -1 \}, whileTap: PRESS \}/.test(primitives) && /gesture\(!off, GESTURE\)/.test(primitives))
check('the shared indicator is one element per list, not one per item', (shell.match(/layoutId=\{indicatorId\}/g) || []).length === 1)
check('the drawer’s indicator does not animate its layout inside a subtree that is leaving', /scope === 'drawer' \? \(\s*<span className="nav-active"/.test(shell))
check('the tab rule slides without stretching between tabs of different widths', /layoutId=\{`tab-line-\$\{lineId\}`\} layout="position"/.test(primitives))
check('the segmented pill is shared too', /layoutId=\{`seg-pill-\$\{pillId\}`\}/.test(primitives))

/* ---------------------------------------------------- 8. listeners are returned */

section('8 · every listener, frame and observer is cleaned up')

for (const f of files.filter((x) => /\.(js|jsx)$/.test(x.path))) {
  const on = (f.text.match(/addEventListener\(/g) || []).length
  const off = (f.text.match(/removeEventListener\(/g) || []).length
  if (!on) continue
  check(`${f.path} removes every listener it adds`, on === off, `${on} added, ${off} removed`)
}

/* A one-shot frame — "move focus once the browser has painted" — has nothing to
   cancel. What must be cancellable is a frame that asks for the next one, which
   in this app is the pointer glow and nothing else. */
const loops = files.filter((f) => /frame = requestAnimationFrame\(/.test(f.text))
check('a frame that requests the next one can be cancelled, and asks for at most one at a time', loops.length === 1 && loops.every((f) => /cancelAnimationFrame\(frame\)/.test(f.text) && /if \(frame\) return/.test(f.text)), loops.map((f) => f.path).join(', '))
check('observers are disconnected where they are created', everywhere(/new IntersectionObserver/).every((f) => /io\.disconnect\(\)/.test(f.text)))

/* ------------------------------------------------------------ 9. what it costs */

section('9 · the motion system is imported, not copied')

const importers = files.filter((f) => /from ['"]framer-motion['"]/.test(f.text))
check('framer-motion is imported by the components that animate and by nothing else', importers.length >= 5 && importers.every((f) => /primitives|charts|AppShell|PageTransition|motion|timetable\/Board|App\.jsx/.test(f.path)), importers.map((f) => f.path).join(', '))
check('every one of them takes its timings from src/lib/motion.js', importers.filter((f) => !f.path.endsWith('src/App.jsx')).every((f) => /from ['"].*lib\/motion['"]/.test(f.text)), importers.filter((f) => !/lib\/motion/.test(f.text)).map((f) => f.path).join(', '))
check('the charts animate a transform over a real size, not the size itself', /initial=\{\{ scaleY: 0 \}\}/.test(charts) && /pathLength: 0/.test(charts) && !/transition-\[height\]/.test(charts))
check('the one number that counts is a chart’s percentage, and it counts a value', /<CountUp className="num text-2xs t3 tabular-nums" value=\{pct\} suffix="%"/.test(charts))

/* ------------------------------------------------------- 10. moving a period */

section('10 · a period can be dragged, and a drag is never a write')

check('the board owns the gesture and nothing else — it imports no data layer', !/lib\/supabase/.test(board))
check('a drag ends in a request, and the page decides', /onMoveRequest\(\{ slot: held\.slot, from: held\.from, to: held\.over \}\)/.test(board))
check('the drag presets come from the motion system, not from the component', /drag=\{movable\}\n\s*\{\.\.\.\(movable \? DRAG : \{\}\)\}/.test(board) && /export const DRAG = \{/.test(motion) && /dragSnapToOrigin: true/.test(motion) && /dragMomentum: false/.test(motion))
check('a refused drag costs nothing: the card snaps back to its own cell', /dragSnapToOrigin: true/.test(motion))
check('the card in the air leaves the pointer’s way, or no cell could ever be found', /\.period\[data-dragging='true'\] \{[^}]*pointer-events: none/.test(css))
check('a cell that will take it and a cell that will not are painted differently', /\.board-cell\[data-drop='valid'\]/.test(css) && /\.board-cell\[data-drop='invalid'\]/.test(css) && !/data-drop='valid'\] \.period \{[^}]*\}/.test(css.match(/\.board-cell\[data-drop='invalid'\][^}]*\}/)?.[0] || ''))
check('the cell it came from stays visible while it is in the air', /\.board-cell\[data-origin='true'\]/.test(css) && /data-origin=\{/.test(board))
check('a drag has a keyboard equivalent, down the same path', /event\.altKey/.test(board) && /drag\.onStep\(/.test(board))
check('the verdict is asked again when the cell changes, not on every pointer event', /if \(same \|\| \(!over && !held\.over\)\) return held/.test(board))
check('the move is confirmed before it is written', /title="Move this period\?"/.test(admin) && /db\.moveSlot\(move\.slot, move\.to\)/.test(admin))
check('a move keeps the row’s identity instead of writing a second lesson', /const i = st\.timetable_slots\.findIndex\(\(x\) => String\(x\.id\) === String\(slot\.id\)\)/.test(data) && /action: 'timetable\.move'/.test(data))
check('a move into a cell this class already fills is refused before the engine is asked', /already holds \$\{taken\.subject\}/.test(data))
check('the drag is offered only where a cell means what it says', /onMoveRequest=\{mode === 'class'/.test(admin))

/* ---------------------------------------------------- 11. a palette you can read */

section('11 · the palette is one a parent can read in daylight, and it is measured')
{
  /* Contrast is the one visual property that can rot without anybody noticing:
     a token is nudged a step lighter, a tint goes in behind small type, and the
     page still builds, still renders and still passes every structural check —
     it is just harder to read, for the person who has the least time to squint.
     So the palette is computed here from the stylesheet rather than eyeballed,
     against the same thresholds a browser extension would use. */
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8')
  const entry = file('src/main.jsx').text
  const themeBlock = css.slice(css.indexOf('@theme {'), css.indexOf(':root {'))
  const rootBlock = css.slice(css.indexOf(':root {'), css.indexOf("[data-tone='neutral']"))
  const rgbOf = (hex) => {
    const h = String(hex).replace('#', '').trim()
    const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h
    return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16))
  }
  const channel = (v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const luminance = (hex) => {
    const [r, g, b] = rgbOf(hex)
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
  }
  const ratio = (a, b) => {
    const x = luminance(a)
    const y = luminance(b)
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
  }
  const token = (name, block = rootBlock) => (block.match(new RegExp(`${name}:\\s*([^;]+);`)) || [])[1]?.trim() || ''
  /** `color-mix(in srgb, X p%, black)`, computed rather than eyeballed. */
  const mixBlack = (hex, pct) =>
    '#' +
    rgbOf(hex)
      .map((v) => Math.max(0, Math.min(255, Math.round((v * pct) / 100))))
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')

  /* The rail re-declares all eleven tones for its own dark surface, so the
     palette under test here is the part of the stylesheet before that block: the
     light one every page is drawn with. */
  const inkStart = css.indexOf("[data-surface='ink'] {")
  const lightCss = css.slice(0, inkStart)
  const tones = [...lightCss.matchAll(/\[data-tone='([a-z]+)'\]\s*\{([^}]*)\}/g)].map(([, name, body]) => ({
    name,
    fill: token('--tone', body),
    ink: token('--tone-ink', body),
  }))

  const page = token('--bg-base')
  const panel = token('--glass-2')

  check('the app is a light one, and says so in both places', /color-scheme:\s*light/.test(css) && !/class="dark"/.test(html), page)
  check('a panel sits above the page rather than being painted the same colour', ratio(panel, page) >= 1.02 && luminance(panel) > luminance(page), `${panel} on ${page}`)

  const prose = [
    ['--text-1', 12],
    ['--text-2', 7],
    ['--text-3', 4.5],
    ['--text-accent', 4.5],
  ]
  for (const [name, floor] of prose) {
    const v = token(name)
    const worst = Math.min(ratio(v, panel), ratio(v, page))
    check(`${name} clears ${floor}:1 on the panel and on the page`, worst >= floor, `${v} → ${worst.toFixed(2)}:1`)
  }

  check('every tone was parsed out of the stylesheet', tones.length === 11, `${tones.length} found`)
  for (const t of tones) {
    check(`the ${t.name} tone reads as a graphic on white (3:1)`, ratio(t.fill, panel) >= 3, `${t.fill} → ${ratio(t.fill, panel).toFixed(2)}:1`)
    check(`the ${t.name} ink reads as text on white (4.5:1)`, ratio(t.ink, panel) >= 4.5, `${t.ink} → ${ratio(t.ink, panel).toFixed(2)}:1`)
  }

  /* The rail is a dark column beside a light page, so it carries a second
     palette — and a second palette is a second set of ratios, measured against
     its own background rather than against white. */
  const inkBlock = css.slice(inkStart, css.indexOf("[data-surface='ink'][data-tone='neutral']"))
  const ink = token('--glass-1', inkBlock)
  check('the ink surface is a real second palette, not a nudge of the first', inkStart > 0 && /^#[0-9a-f]{6}$/i.test(ink) && luminance(ink) < luminance(page) / 8, ink)
  for (const [name, floor] of prose) {
    const v = token(name, inkBlock)
    check(`${name} clears ${floor}:1 on the rail too`, ratio(v, ink) >= floor, `${v} → ${ratio(v, ink).toFixed(2)}:1 on ${ink}`)
  }
  const inkTones = [...css.matchAll(/\[data-surface='ink'\] \[data-tone='([a-z]+)'\] \{\s*--tone-ink: (#[0-9a-f]{6});/g)]
  check('all eleven tones flip their ink on the rail', inkTones.length === 11, `${inkTones.length} flipped`)
  for (const [, toneName, toneInk] of inkTones) {
    check(`the ${toneName} ink reads on the rail (4.5:1)`, ratio(toneInk, ink) >= 4.5, `${toneInk} → ${ratio(toneInk, ink).toFixed(2)}:1`)
  }
  /* Worn in three places, all of them the navigation: the rail, the drawer that
     is the same sidebar on a phone, and the bar that replaces it below `md`. The
     scan is over components only — the stylesheet names the attribute too, in the
     rule that answers it and in the comment that explains it. */
  const wearers = everywhere(/data-surface="ink"/).filter((f) => f.path.endsWith('.jsx'))
  check('only the navigation wears it — the rail, the drawer and the phone bar', wearers.length === 3 && wearers.every((f) => f.path.endsWith('src/components/shell/AppShell.jsx')), wearers.map((f) => f.path).join(', '))
  check('the destination you are on is a lit pill, and white clears 4.5:1 on it', /\.nav-active \{[^}]*background: var\(--color-brand-strong\)/.test(css) && ratio('#ffffff', token('--color-brand-strong', themeBlock)) >= 4.5, token('--color-brand-strong', themeBlock))

  /* A count badge is a digit at 11px on a solid tone, and white on the amber is
     2.1:1 — so the fill is deepened until it is not, for every tone at once. */
  const badgeMix = Number((css.match(/color-mix\(in srgb, var\(--tone, var\(--color-brand\)\) ([0-9]+)%, black\)/) || [])[1])
  const badgeWorst = Math.min(...tones.map((x) => ratio('#ffffff', mixBlack(x.fill, badgeMix || 100))))
  check('a count badge deepens every tone until white reads on it', badgeMix > 0 && badgeMix < 100 && badgeWorst >= 4.5, `${badgeMix}% of the tone → worst ${badgeWorst.toFixed(2)}:1`)

  /* The rule the whole palette is built around. A solid tone fill is a graphic —
     a bar, a dot, a ring, the brand's own button. Text on a tone is a tint with
     an ink on it, because there is no single colour that reads on all eleven
     tones: white on the amber is 2.1:1 and near-black on the blue is 3.4:1, so a
     palette that picks one of them has chosen who cannot read it. */
  check('the running period on the board is a tint with an ink, not a stamp on a fill', /\.period\[data-now='true'\] \{[^}]*background: var\(--tone-soft\)[^}]*color: var\(--tone-ink\)/.test(css))
  check('the hottest cell of a heat grid stays a tint a dark ink can sit on', /8 \+ pct \* 0\.36/.test(charts) && /color: 'var\(--tone-ink\)'/.test(charts))
  check('no page puts white text on a tone fill', everywhere(/text-white/).length === 0, everywhere(/text-white/).map((f) => f.path).join(', '))
  const brandDeep = token('--color-brand-strong', themeBlock)
  check('white ink appears only where the fill is the brand’s own, and it clears 4.5:1 there', ratio('#ffffff', brandDeep) >= 4.5 && [...css.matchAll(/color: #ffffff;/g)].length > 0, `#ffffff on ${brandDeep} = ${ratio('#ffffff', brandDeep).toFixed(2)}:1`)

  /* The one surface that stays dark, because it floats over whatever is beneath
     it and has to be legible on all of it. */
  const tipBlock = css.slice(css.indexOf('  .tip {'), css.indexOf('  .toast {'))
  check('the tooltip is dark ink on paper, whichever theme the app is wearing', (() => {
    const bg = token('background', tipBlock).trim()
    const fg = token('color', tipBlock).trim()
    return /^#[0-9a-f]{6}$/i.test(bg) && /^#[0-9a-f]{6}$/i.test(fg) && ratio(fg, bg) >= 7
  })(), `${token('color', tipBlock)} on ${token('background', tipBlock)}`)

  check('both faces are bundled locally, so no reader waits on a network font', /@fontsource-variable\/inter/.test(entry) && /@fontsource\/jetbrains-mono/.test(entry) && !/fonts\.googleapis\.com/.test(html))
  check('prose is set in the reading face and figures in the counting one', /--font-sans: 'Inter Variable'/.test(css) && /--font-mono: 'JetBrains Mono'/.test(css))

  /* On a dark canvas "less important" was spelled by fading: pale ink at 78% over
     near-black still read. On paper the same trick is simply a low-contrast
     colour, and it is invisible in review because the element is still there and
     still the right size. So the rule is structural — a rule that sets a type size
     never sets an opacity. Whole components may be dimmed (a period that has
     already run, a control that is disabled); text may not. */
  const uncommented = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const fadedText = [...uncommented.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => /font-size:/.test(body) && /opacity:\s*0?\.\d/.test(body))
    .map(([sel]) => sel.trim().replace(/\s+/g, ' '))
  check('no rule that sizes text also fades it', fadedText.length === 0, fadedText.join(' | ') || 'none')
  /* Every token the light palette declares has to be consumed somewhere. A token
     nobody reads is a leftover from the look it replaced — `--shadow-inset` was a
     white highlight down the top edge of a panel, which on a dark canvas was the
     only thing that gave a surface a shape and on paper is white on white. */
  /* An `@theme` entry is read two ways — as `var(--x)` by a rule, or as the
     Tailwind utility it generates (`--color-brand` \u2192 `bg-brand`). A token
     neither of those reaches is a leftover from the look it replaced: it still
     ships, still generates a utility class nobody can be told not to use, and
     still gives the next person a second name for a colour that already has one. */
  const everySource = files.map((f) => f.text).join('\n')
  const UTILITY = {
    color: 'text|bg|border|from|via|to|ring|fill|stroke|outline|divide|decoration|shadow|accent|caret|placeholder',
    text: 'text',
    radius: 'rounded',
    ease: 'ease',
    shadow: 'shadow',
    font: 'font',
  }
  const consumed = (name) => {
    if (everySource.includes(`var(${name})`)) return true
    const m = name.match(/^--([a-z]+)-([a-z0-9-]+)$/)
    if (!m || !UTILITY[m[1]]) return false
    const utility = new RegExp(`(?:^|[\\s"'\`{:])(?:[a-z-]+:)*(?:${UTILITY[m[1]]})-${m[2]}(?=$|[\\s"'\`}])`)
    return utility.test(everySource)
  }
  const declared = [...new Set([...css.matchAll(/^\s*(--[a-z0-9-]+):/gm)].map((m) => m[1]))]
  const unused = declared.filter((n) => {
    /* `--text-sm--line-height` is emitted by Tailwind alongside `text-sm`, so it
       is consumed exactly when the size it belongs to is. */
    const base = n.replace(/--line-height$/, '')
    return base !== n ? !consumed(base) : !consumed(n)
  })
  check('every token the palette declares is consumed somewhere', unused.length === 0, unused.join(' | ') || 'none')
  check('a period’s second line is neutral ink, not the subject’s ink faded down', /\.period-time \{[^}]*color: var\(--text-2\)[^}]*\}/.test(css) && !/\.period-time \{[^}]*opacity/.test(css))
  check('the bell’s start time in the gutter is the third ink at full strength', /\.time-rail \.time-start \{[^}]*color: var\(--text-3\)[^}]*opacity: 1/.test(css))
  check('and a count badge is never faded on an inactive tab', !/cx\('badge', active \? '' : 'opacity-70'\)/.test(primitives) && /className="badge" data-tone=\{it\.tone \|\| 'brand'\}/.test(primitives))
}

/* -------------------------------------------------------------------- verdict */

console.log('')
if (failures.length) {
  console.log(`FAILED · ${passed} passed, ${failures.length} failing`)
  for (const f of failures) console.log(`  - ${f}`)
  process.exit(1)
}
console.log(`PASSED · ${passed} checks`)
process.exit(0)
