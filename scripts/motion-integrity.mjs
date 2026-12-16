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

const PRESETS = ['DURATION', 'EASE', 'EASE_SOFT', 'SPRING_SNAPPY', 'SHEET_SPRING', 'PAGE', 'RISE', 'STAGGER', 'STAGGER_ITEM', 'HOVER_LIFT', 'HOVER_GROW', 'TAP', 'PRESS', 'MODAL', 'SCRIM', 'DRAWER_RIGHT', 'SHEET_UP', 'SHEET_DRAG', 'SHEET_DISMISS', 'POP', 'TOAST', 'COUNT', 't']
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

/* A layout property in a transition means every frame of it re-lays out the page,
   so there is allowed to be exactly one, and it is the rail's collapse: a column
   in flow has no transform that shrinks it without distorting the labels inside
   it. It is spelled in the stylesheet rather than as a utility on the element so
   its duration comes off the same scale as everything else — `duration-300` on
   the aside was a number typed in a component, 40ms off the sidebar's own. */
const layoutTransitions = [...css.matchAll(/transition:[^;]*\b(width|height|top|left|right|bottom|margin|padding|inset)\b/g)]
check('the rail’s collapse is the one transition that animates a layout property', layoutTransitions.length === 1 && /\.nav-rail\s*{[^}]*transition:\s*width var\(--t-sidebar\) var\(--ease-glass\)/.test(css), layoutTransitions.map((m) => m[0].trim()).join(' | ') || 'none')
const sidebarMs = Number((css.match(/--t-sidebar:\s*(\d+)ms/) || [])[1])
const sidebarJs = Number((scaleBlock.match(/sidebar:\s*([0-9.]+)/) || [])[1])
check('and it takes the sidebar’s own duration, in both engines', sidebarMs === Math.round(sidebarJs * 1000), `css ${sidebarMs}ms vs js ${sidebarJs}s`)

const arbitrary = everywhere(/transition-\[/)
check('no component types a transition of its own', arbitrary.length === 0, arbitrary.map((f) => `${f.path}: ${f.match}`).join(' | ') || 'none')

/* Paint is not free either. A `box-shadow` or `filter` transition re-rasterizes
   the blur on every frame — one card's hover was a 44px shadow re-drawn 24 times
   on a 120Hz panel — so the expensive paint properties are banned from
   transitions outright, and a hover that needs to gain a shadow fades in a layer
   that already has one. */
const painted = [...css.matchAll(/transition:[^;]*(box-shadow|filter)[^;]*/g)].map((m) => m[0].trim().slice(0, 90))
check('no transition re-rasterizes a shadow or a filter', painted.length === 0, painted.join(' | ') || 'none')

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

/* --------------------------------------------------------- 4. a bounded glass */

section('4 · glass only where something moves behind it')

/* A blur is the most expensive thing a compositor can be asked for, and the
   app used to forbid it outright. It is allowed now, on an explicit list, because
   a translucent panel with nothing to refract is a grey rectangle and a
   translucent one over a scrolling page is a material. The list is the rule: the
   phone bar (the page scrolls under it), the sheet, the scrim that frosts the
   page behind an overlay, the overlay family, the rail over the wash behind the
   app, and the login shell — the one floating surface that is not chrome, which
   lands on the wash's own bloom with nothing moving behind it, so its backdrop is
   sampled once. Everything else — above all a surface that holds content —
   stays opaque, because blurring a flat colour is paying for nothing. */
const GLASS = ['.nav-rail', '.bottombar', '.nav-sheet', '.scrim', '.modal', '.drawer', '.pop', '.toast', '.login-shell', '.tbl thead th']
const glassCss = css.replace(/\/\*[\s\S]*?\*\//g, '')
const blurred = [...glassCss.matchAll(/([^{}\n]+)\{([^{}]*)\}/g)]
  .filter(([, , body]) => /backdrop-filter:/.test(body))
  .map(([, sel]) => sel.split(',').map((s) => s.trim()).find((s) => s.startsWith('.')))
check('the only frosted surfaces are the chrome that floats over something moving', blurred.length === GLASS.length && blurred.every((s) => GLASS.includes(s)), blurred.join(', ') || 'none')
check('no component reaches for backdrop-blur', everywhere(/backdrop-blur/).length === 0)
check('a card, which holds content, is never frosted', !/\.card \{[^}]*backdrop-filter/.test(glassCss))
check('and a blur is never transitioned, so its cost is one paint and not a ramp', !/transition:[^;]*backdrop/.test(glassCss.replace(/\s+/g, ' ')))

const retired = ['pop-in', 'slide-in', 'drawer-in', 'toast-in']
check('the keyframes that used to introduce overlays are gone, so they cannot outrank the exit', retired.every((name) => !css.includes(name)), retired.filter((n) => css.includes(n)).join(', '))

const presence = [
  ['the modal', /export function Modal\([\s\S]*?AnimatePresence/],
  ['the drawer', /export function Drawer\([\s\S]*?AnimatePresence/],
  ['the menu', /export function Dropdown\([\s\S]*?AnimatePresence/],
  ['the toasts', /export function Toaster\([\s\S]*?AnimatePresence/],
]
for (const [name, re] of presence) check(`${name} animates out as well as in`, re.test(primitives))
check('the phone navigation animates out as well as in', /AnimatePresence>[\s\S]{0,400}nav-sheet/.test(shell))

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
check('the gestures live in the primitives, and a disabled control gets neither', /const GESTURE = \{ whileHover: HOVER_LIFT, whileTap: PRESS \}/.test(primitives) && /const GESTURE_ICON = \{ whileHover: HOVER_GROW, whileTap: PRESS \}/.test(primitives) && /gesture\(!off, GESTURE\)/.test(primitives))
/* The gestures used to spell their own numbers — `{ y: -1 }` and `{ scale: 1.05 }`
   inline in the primitives — while `HOVER_LIFT` sat in the library at a different
   distance and nothing played it: two names for one idea, three numbers for it,
   and a preset that only looked like part of the vocabulary. So no gesture object
   in a component may hold a literal, and no preset in the library may go
   unconsumed. The second half is the motion equivalent of the unused-token check
   in §11, and it is what caught `HOVER_LIFT` and `TAP`. */
const gestureLiterals = [...primitives.matchAll(/while(?:Hover|Tap):\s*\{[^}]*\}/g)].map((m) => m[0])
check('no component types a gesture value of its own', gestureLiterals.length === 0, gestureLiterals.join(' | ') || 'none')
const outside = files.filter((f) => !f.path.endsWith('src/lib/motion.js')).map((f) => f.text).join('\n')
/* Consumed by a component, or by another preset: `SHEET_SPRING` is played by
   `SHEET_UP` and by nothing else, which is not the same as being dead. */
const plays = (name) => new RegExp(`\\b${name}\\b`).test(outside) || (motion.match(new RegExp(`\\b${name}\\b`, 'g')) || []).length > 1
const deadPresets = PRESETS.filter((name) => !plays(name))
check('every preset in the vocabulary has something that plays it', deadPresets.length === 0, deadPresets.join(', ') || `all ${PRESETS.length}`)
check('the shared indicator is one element per list, not one per item', (shell.match(/layoutId=\{indicatorId\}/g) || []).length === 1)
check('the drawer’s indicator does not animate its layout inside a subtree that is leaving', /scope === 'drawer' \? \(\s*<span className="nav-active"/.test(shell))
check('the tab rule slides without stretching between tabs of different widths', /layoutId=\{`tab-line-\$\{lineId\}`\} layout="position"/.test(primitives))
check('the segmented pill is shared too', /layoutId=\{`seg-pill-\$\{pillId\}`\}/.test(primitives))
/* The rail's category tabs are the same control one level up, and they get the
   same treatment: four tabs, one pill between them, so choosing a shelf is a
   movement the eye can follow instead of a repaint it has to notice. */
check(
  'the category tabs slide one shared pill between them',
  /layoutId=\{catPill\} className="seg-pill"/.test(shell) && (shell.match(/layoutId=\{catPill\}/g) || []).length === 1,
  `${(shell.match(/className="seg-pill"/g) || []).length} pills in the shell, ${(shell.match(/layoutId=\{catPill\}/g) || []).length} of them shared`,
)
/* …and the sheet's copy of them does not. A phone sheet closes the moment a
   destination is chosen, so the slide is never seen, and an element animating
   its layout inside a subtree that is itself animating out leaves the reader
   waiting on an animation with nothing in it to look at — the same reason the
   list below it paints its indicator plain in the drawer. */
check('the sheet’s category pill does not animate its layout inside a subtree that is leaving', /mobile \? \(\s*<span className="seg-pill"/.test(shell))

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

section('11 · two palettes, and both are measured rather than eyeballed')
{
  /* Contrast is the one visual property that can rot without anybody noticing:
     a token is nudged a step lighter, a tint goes in behind small type, and the
     page still builds, still renders and still passes every structural check —
     it is just harder to read, for the person who has the least time to squint.
     So the palette is computed here from the stylesheet rather than eyeballed,
     against the same thresholds a browser extension would use.

     Two themes add a second way to rot, and it is quieter than the first: a
     token is added to the theme somebody is working in and forgotten in the
     other, so one theme stays honest while the one nobody looks at inherits
     colours from a canvas it is not — a neon hairline on paper, a white sheen
     on white. So the light palette is checked for completeness before either is
     checked for contrast, and then both are measured against the same floors. */
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8')
  const entry = file('src/main.jsx').text
  const themeLib = file('src/lib/theme.js').text
  const shell = file('src/components/shell/AppShell.jsx').text
  const appCtx = file('src/context/AppContext.jsx').text
  const themeBlock = css.slice(css.indexOf('@theme {'), css.indexOf(':root {'))
  const darkBlock = css.slice(css.indexOf(':root {'), css.indexOf(":root[data-theme='light'] {"))
  const lightBlock = css.slice(css.indexOf(":root[data-theme='light'] {"), css.indexOf("[data-tone='neutral'] {"))
  const toneRegion = css.slice(css.indexOf("[data-tone='neutral'] {"), css.indexOf('@layer base {'))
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
  /** `color-mix(in srgb, X p%, black)`, computed rather than eyeballed. */
  const mixBlack = (hex, pct) =>
    '#' +
    rgbOf(hex)
      .map((v) => Math.max(0, Math.min(255, Math.round((v * pct) / 100))))
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  /* Glass is translucent, so the ratio that matters is not ink-on-veil but
     ink-on-whatever-is-behind-the-veil. The worst case behind the rail is the
     brightest surface the page can put there — a raised card, or a neon bloom —
     so the chrome inks are measured against the veil composited over both ends
     of the palette, and they have to clear their floors on both. */
  const rgbaOf = (v) => {
    const m = String(v).match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/)
    return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])] : null
  }
  const toHex = (rgb) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
  const composite = (veilValue, behind) => {
    const [r, g, b, a] = rgbaOf(veilValue)
    const [br, bg, bb] = rgbOf(behind)
    return toHex([r * a + br * (1 - a), g * a + bg * (1 - a), b * a + bb * (1 - a)])
  }
  const grab = (name, block) => (block.match(new RegExp(`(?:^|[{;\\s])${name}:\\s*([^;]+);`)) || [])[1]?.trim() || ''
  /* A theme answers a token with another token as often as with a value, so a
     `var()` is followed until it lands on a colour. */
  const readToken = (name, blocks) => {
    for (const block of blocks) {
      const v = grab(name, block)
      if (!v) continue
      const ref = v.match(/^var\((--[a-z0-9-]+)\)$/)
      return ref ? readToken(ref[1], blocks) : v
    }
    return ''
  }
  /** Backwards-compatible reader: the dark palette, which is what a rule that
      names no theme is wearing. */
  const token = (name, block = darkBlock) => grab(name, block) || grab(name, themeBlock)

  const toneFamilies = (prefix) =>
    [...toneRegion.matchAll(new RegExp(`(?:^|\\n)${prefix}\\[data-tone='([a-z]+)'\\]\\s*\\{([^}]*)\\}`, 'g'))].map(
      ([, name, body]) => ({ name, fill: grab('--tone', body), ink: grab('--tone-ink', body) }),
    )

  const PROSE = [
    ['--text-1', 12],
    ['--text-2', 7],
    ['--text-3', 4.5],
    ['--text-accent', 4.5],
  ]
  const LAYERS = [
    ['rail', '--veil-rail'],
    ['phone bar', '--veil-bar'],
    ['sheet', '--veil-sheet'],
    ['popover and the door', '--veil-pop'],
    ['sticky table head', '--veil-head'],
  ]
  const THEMES = [
    {
      id: 'dark',
      /* The palette the app was drawn in: it declares every colour in `:root`,
         with the shared palette above it in `@theme`. */
      blocks: [darkBlock, themeBlock],
      tones: toneFamilies(''),
      ends: (page, panel) => luminance(page) > 0 && luminance(page) < 0.012 && luminance(panel) < 0.03,
      endsNote: 'neither the page nor the panel is pure black, which is where a dark theme turns harsh',
    },
    {
      id: 'light',
      /* An override layer and nothing else: it re-declares colours, and the dark
         block stays beneath it as the fallback for anything it has no opinion
         about — which the completeness check below insists is nothing. */
      blocks: [lightBlock, darkBlock, themeBlock],
      tones: toneFamilies(`\\[data-theme='light'\\] `),
      ends: (page, panel) => luminance(page) > 0.85 && luminance(page) < 1 && luminance(panel) < 1,
      endsNote: 'neither the page nor the panel is pure white, which is where a light theme turns glaring',
    },
  ]

  /* ---- the two themes are one system, before either is measured ------------ */
  check('the light palette is a top-level override layer, not a rule nested inside the dark one', /\n:root\[data-theme='light'\] \{/.test(css) && !/\n\s+:root\[data-theme='light'\]/.test(css), 'it has to be a sibling of :root or it never matches')
  check('the document tells the browser about both schemes', /color-scheme:\s*dark/.test(darkBlock) && /color-scheme:\s*light/.test(lightBlock) && /name="color-scheme" content="light dark"/.test(html))
  const metaBg = (scheme) =>
    (html.match(new RegExp(`name="theme-color" content="(#[0-9a-fA-F]{6})" media="\\(prefers-color-scheme: ${scheme}\\)"`)) || [])[1]
  check(
    'and the colour the browser paints around the page is the canvas of the theme it is showing',
    metaBg('dark') === readToken('--bg-base', THEMES[0].blocks) && metaBg('light') === readToken('--bg-base', THEMES[1].blocks),
    `dark ${metaBg('dark')} · light ${metaBg('light')}`,
  )
  check('the theme is on the root element before first paint, from the stored choice or the system', /documentElement\.dataset\.theme/.test(html) && /localStorage\.getItem\('chronocampus\.theme'\)/.test(html) && /matchMedia\('\(prefers-color-scheme: light\)'\)/.test(html), 'a load that paints the other theme first is a flash nobody asked for')
  check('the runtime reads the same key the document does, and offers all three choices', /THEME_KEY = 'chronocampus\.theme'/.test(themeLib) && /documentElement\.dataset\.theme/.test(themeLib) && /localStorage\.setItem\(THEME_KEY/.test(appCtx) && /prefers-color-scheme: light/.test(appCtx) && ["'light'", "'system'", "'dark'"].every((id) => shell.includes(`id: ${id}`)), 'light, system and dark — remembered, and re-read when the system changes its mind')

  /* Every colour the dark theme declares, the light theme answers. Four are
     allowed not to, and each has a reason that is a measurement rather than an
     oversight: paper is paper whichever theme printed it, and `--on-brand` is
     near-black, which clears 4.5:1 on the dark theme's neon orange (6.7:1) and
     on the light theme's deeper one (5.4:1) — the lit pill keeps the ink it had. */
  /* A token is a colour if it is one, or if it is built out of one — a badge's
     fill is `var(--tone, var(--color-brand))` and its ink is `var(--on-brand)`,
     and neither is any less a colour for being spelled as a reference. Following
     the references is what keeps those two in the check; a font that resolves to
     a font stack does not. */
  const declaredIn = (block) => [...block.matchAll(/(?:^|\n)\s*(--[a-z0-9-]+):\s*([^;]+);/g)].map(([, n, v]) => [n, v.trim()])
  const values = new Map([...declaredIn(themeBlock), ...declaredIn(darkBlock), ...declaredIn(lightBlock)])
  const LITERAL_COLOUR = /#[0-9a-fA-F]{3,8}\b|rgba?\(|\bwhite\b|\bblack\b|color-mix\(/
  const colourish = (v, seen = new Set()) => {
    if (LITERAL_COLOUR.test(v)) return true
    for (const ref of String(v).matchAll(/var\((--[a-z0-9-]+)/g)) {
      if (seen.has(ref[1])) continue
      seen.add(ref[1])
      if (values.has(ref[1]) && colourish(values.get(ref[1]), seen)) return true
    }
    return false
  }
  const declaredColours = (block) => declaredIn(block).filter(([, v]) => colourish(v)).map(([n]) => n)
  const answered = new Set(declaredColours(lightBlock))
  const THEME_INDEPENDENT = ['--paper', '--paper-ink', '--paper-line', '--on-brand']
  const unanswered = [...new Set([...declaredColours(darkBlock), ...declaredColours(themeBlock)])].filter(
    (n) => !answered.has(n) && !THEME_INDEPENDENT.includes(n),
  )
  check('every colour the dark theme declares, the light theme answers', unanswered.length === 0, unanswered.join(' ') || 'all of them')
  check('and the light theme declares no colour of its own that the dark one does not', declaredColours(lightBlock).filter((n) => ![...declaredColours(darkBlock), ...declaredColours(themeBlock)].includes(n)).length === 0, 'a token only one theme knows is a token the other will silently ignore')

  /* Nothing outside the token blocks paints a colour. This is the whole promise
     of the system: a rule that hardcodes a hex has chosen a theme, and it will
     be wrong in the other one — white at 5% along the top of a card is a
     highlight on near-black and nothing at all on paper. Print is included
     rather than exempted, because paper has tokens too. */
  const tokenSpans = [
    ['@theme {', ':root {'],
    [':root {', ":root[data-theme='light'] {"],
    [":root[data-theme='light'] {", "[data-tone='neutral'] {"],
    ["[data-tone='neutral'] {", '@layer base {'],
  ].map(([a, b]) => [glassCss.indexOf(a), glassCss.indexOf(b, glassCss.indexOf(a))])
  const PAINT = /(?:^|[{;\s])((?:color|background|background-color|border-color|box-shadow|fill|stroke|outline)\s*:\s*[^;}]+)/g
  const literalPaint = [...glassCss.matchAll(PAINT)]
    .filter((m) => !tokenSpans.some(([a, b]) => m.index >= a && m.index < b))
    .filter((m) => /#[0-9a-fA-F]{3,8}\b|rgba?\(|\bwhite\b|\bblack\b/.test(m[1]))
    .map((m) => m[1].trim().replace(/\s+/g, ' '))
  check('no rule outside the token blocks paints a colour of its own', literalPaint.length === 0, literalPaint.join(' | ') || 'every colour is a token')

  /* A rule that declares one property twice is a rule where the second silently
     wins — which is how a badge ended up wearing a stale ink under a token that
     looked like it had taken effect. Colour properties may not repeat; a
     `min-height: 100vh` followed by `100dvh` is a fallback for a browser, not a
     colour, and stays allowed. */
  const repeated = [...glassCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .flatMap(([, sel, body]) => {
      const props = [...body.matchAll(/(?:^|[{;\s])(color|background|background-color|border-color|box-shadow|fill|stroke|outline)\s*:/g)].map((m) => m[1])
      return props.filter((p, i) => props.indexOf(p) !== i).map((p) => `${sel.trim().split('\n').pop().trim()} → ${p}`)
    })
  check('and no rule declares the same colour twice, where the second would win', repeated.length === 0, [...new Set(repeated)].join(' | ') || 'none')

  /* The rail is no longer a second palette — it is the deepest step of this one,
     behind a blur, in both themes. What still has to hold is that the chrome
     reads on it. */
  check('the rail is a material over the page, not a second theme', /\.nav-rail \{[^}]*background: var\(--veil-rail\)/.test(css) && /\.nav-rail \{[^}]*backdrop-filter:/.test(css) && !/data-surface/.test(glassCss), 'veil + blur, and no rule left that answers the old attribute')

  /* The phone bar's blur is smaller than the rail's on purpose, and the reason is
     a frame budget: the rail has nothing moving behind it, the bar has the whole
     page scrolling under it, and a backdrop filter is re-sampled every frame it
     does. Blur cost grows with radius, so the surface that moves pays less. The
     radii are theme-independent — a blur is a cost, not a colour. */
  const px = (name) => Number((token(name).match(/([\d.]+)px/) || [])[1])
  check('the surface the page scrolls under is blurred less than the one it does not', px('--blur-bar') < px('--blur-chrome') && px('--blur-chrome') < px('--blur-overlay'), `bar ${px('--blur-bar')}px · rail ${px('--blur-chrome')}px · overlay ${px('--blur-overlay')}px`)
  check('and the bar really wears the smaller one', /\.bottombar\s*{[^}]*backdrop-filter:\s*blur\(var\(--blur-bar\)\)/.test(css))

  /* The badge is the one place text sits on a saturated fill, and the pairing
     inverts between themes: on neon the fill stays full and the ink is the
     canvas's own near-black, because white on a neon is the 2.6:1 mistake that
     made the old look unreadable; on paper the fill is the tone pulled toward
     black until white clears 4.5:1, because the neon itself is 2.4:1 there.
     Both halves are tokens, so the rule that wears them never knows which theme
     it is in — and the percentage is read from the stylesheet, not assumed. */
  const badgeRule = css.slice(css.indexOf('.badge {'), css.indexOf('}', css.indexOf('.badge {')))
  check(
    'a badge wears both tokens and declares its ink exactly once',
    /background: var\(--badge-mix\)/.test(badgeRule) && /color: var\(--badge-ink\)/.test(badgeRule) && (badgeRule.match(/(?:^|[{;\s])color:/g) || []).length === 1,
    badgeRule.replace(/\s+/g, ' ').trim(),
  )
  check('the destination you are on is a lit pill in both themes', /\.nav-active \{[^}]*background: var\(--color-brand\)/.test(css))

  /* ---- and now both palettes, against the same floors --------------------- */
  for (const T of THEMES) {
    const read = (name) => readToken(name, T.blocks)
    const page = read('--bg-base')
    const panel = read('--glass-1')

    check(`${T.id}: a panel sits above the page rather than being painted the same colour`, ratio(panel, page) >= 1.02 && luminance(panel) > luminance(page), `${panel} on ${page} = ${ratio(panel, page).toFixed(2)}:1`)
    check(`${T.id}: ${T.endsNote}`, T.ends(page, panel), `page ${page} · panel ${panel}`)

    for (const [name, floor] of PROSE) {
      const v = read(name)
      const worst = Math.min(ratio(v, panel), ratio(v, page))
      check(`${T.id}: ${name} clears ${floor}:1 on the panel and on the page`, worst >= floor, `${v} → ${worst.toFixed(2)}:1`)
    }

    check(`${T.id}: every tone was parsed out of the stylesheet`, T.tones.length === 11, `${T.tones.length} found`)
    for (const tone of T.tones) {
      check(`${T.id}: the ${tone.name} tone reads as a graphic against a panel (3:1)`, ratio(tone.fill, panel) >= 3, `${tone.fill} → ${ratio(tone.fill, panel).toFixed(2)}:1`)
      check(`${T.id}: the ${tone.name} ink reads as text on a panel (4.5:1)`, ratio(tone.ink, panel) >= 4.5, `${tone.ink} → ${ratio(tone.ink, panel).toFixed(2)}:1`)
    }
    /* "Not over the top" is a measurement, not a mood: no tone in either palette
       is allowed to sit at the acid end of the spectrum, which is where a theme
       stops being a place a parent reads a notice and starts being a console. */
    check(
      `${T.id}: no tone is so saturated that it stops being a place to read`,
      T.tones.every((tone) => {
        const [r, g, b] = rgbOf(tone.fill).map((v) => v / 255)
        return Math.max(r, g, b) - Math.min(r, g, b) < 0.98
      }),
      T.tones.map((tone) => `${tone.name} ${tone.fill}`).join(' '),
    )

    for (const [layer, veilName] of LAYERS) {
      const veil = read(veilName)
      check(`${T.id}: the ${layer} names its own veil, and that veil is translucent`, rgbaOf(veil)?.[3] > 0.5 && rgbaOf(veil)?.[3] < 1, `${veilName}: ${veil}`)
      for (const [name, floor] of PROSE) {
        const v = read(name)
        const worst = Math.min(ratio(v, composite(veil, page)), ratio(v, composite(veil, panel)))
        check(`${T.id}: ${name} clears ${floor}:1 through the ${layer}’s glass, on canvas and on a lit card`, worst >= floor, `${v} → ${worst.toFixed(2)}:1`)
      }
    }

    const onBrand = read('--on-brand')
    const brand = read('--color-brand')
    check(`${T.id}: the ink on the lit destination clears 4.5:1`, ratio(onBrand, brand) >= 4.5, `${onBrand} on ${brand} = ${ratio(onBrand, brand).toFixed(2)}:1`)

    const mix = grab('--badge-mix', T.blocks[0]).match(/color-mix\(in srgb, var\(--tone, var\(--color-brand\)\) (\d+)%, black\)/)
    const badgeInk = read('--badge-ink')
    const badgeFill = (fill) => (mix ? mixBlack(fill, Number(mix[1])) : fill)
    const worstBadge = Math.min(...T.tones.map((tone) => ratio(badgeInk, badgeFill(tone.fill))))
    check(
      `${T.id}: a count badge's ink clears 4.5:1 on all eleven of its fills`,
      worstBadge >= 4.5,
      `${mix ? `the tone at ${mix[1]}% toward black` : 'the tone at full'} · worst ${worstBadge.toFixed(2)}:1`,
    )
  }

  /* The rule the whole palette is built around. A solid tone fill is a graphic —
     a bar, a dot, a ring, the brand's own button. Text on a tone is a tint with
     an ink on it, because there is no single colour that reads on all eleven
     tones: white on the amber is 2.1:1 and near-black on the blue is 3.4:1, so a
     palette that picks one of them has chosen who cannot read it. */
  check('the running period on the board is a tint with an ink, not a stamp on a fill', /\.period\[data-now='true'\] \{[^}]*background: var\(--tone-soft\)[^}]*color: var\(--tone-ink\)/.test(css))
  check('the hottest cell of a heat grid stays a tint a dark ink can sit on', /8 \+ pct \* 0\.36/.test(charts) && /color: 'var\(--tone-ink\)'/.test(charts))
  check('no page puts white text on a tone fill', everywhere(/text-white/).length === 0, everywhere(/text-white/).map((f) => f.path).join(', '))
  check('no page puts white text on a tone fill', everywhere(/text-white/).length === 0, everywhere(/text-white/).map((f) => f.path).join(', '))
  /* White ink was the mistake this palette is built to avoid: on a neon fill it
     is 2.6:1, and on a dark canvas it is the harshest thing to read at length.
     The rule is that no colour literal in the stylesheet is white — the ink that
     sits on a saturated fill is `--on-brand`, the canvas's own near-black. */
  const whites = [...glassCss.matchAll(/(?:^|[{;\s])(?:color|fill|stroke):\s*(#[fF]{3,8}|white|#fff\b)\s*[;}]/g)].map((m) => m[0].trim())
  check('and no rule paints white ink anywhere', whites.length === 0, whites.join(' ') || 'none')

  /* The one surface that inverts. A tooltip floats over whatever is beneath it,
     and on an app that is already near-black a dark tooltip is a dark rectangle
     you find by moving the pointer until something changes — so it is the pale
     end of the palette with the canvas for its ink, the highest-contrast pair the
     app owns, on the smallest text it sets. */
  const tipBlock = css.slice(css.indexOf('  .tip {'), css.indexOf('  .toast {'))
  check('the tooltip is the pale end of the palette on the darkest colour in it', /background:\s*var\(--text-1\)/.test(tipBlock) && /color:\s*var\(--bg-base\)/.test(tipBlock) && ratio(token('--text-1'), token('--bg-base')) >= 7, `${ratio(token('--text-1'), token('--bg-base')).toFixed(2)}:1`)
  /* Absolute would put the tip back inside whatever positioned ancestor triggers
     it — and the collapsed rail, whose list scrolls and whose glass is a
     containing block, is exactly the ancestor that then cuts it in half. */
  check('and the tooltip is fixed, so no ancestor can clip or re-origin it', /position:\s*fixed/.test(tipBlock) && /createPortal/.test(file('src/components/ui/primitives.jsx').text), tipBlock.match(/position:\s*([a-z]+)/)?.[1] || 'unset')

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
  /* The same rule for the utilities, which the stylesheet scan cannot see. A
     component-level fade was always allowed — a row that has run, a control that
     is disabled, a cluster that appears on hover — but "allowed to dim a
     component" kept getting spelled as `opacity-70` on one icon inside it, which
     is a low-contrast graphic and, on a touch device where hover never fires, a
     permanently faint one. So in a component an opacity utility is a switch: it
     is 0 or it is 100, and anything between is a colour's job. Three sites were
     caught by this — a sort affordance at 70%, a breadcrumb separator at 60% and
     a calendar's add-entry button at 50% until you hovered it. */
  /* Three state dims are allowed, and they are allowed because each one darkens
     a whole component rather than a piece of one: a calendar entry that has
     already run, a section chip that is taken, a card for a section that is
     archived. Each is also conditional — a state, not a style — which is the part
     a scanner can check. Everything else has to be a colour: two icon affordances
     were caught at 70% and 60%, and a calendar's add-entry button at 50% until
     you hovered it, which on a touch device means until never. */
  const DIMS = ['src/pages/Admin/CalendarPage.jsx:60', 'src/pages/Admin/Records.jsx:55', 'src/pages/Admin/Records.jsx:75']
  const faded = files
    .filter((f) => f.path.endsWith('.jsx'))
    .flatMap((f) =>
      [...f.text.matchAll(/opacity-(\d+|\[[^\]]+\])/g)].map((m) => ({
        where: `${f.path}:${m[1]}`,
        label: `${f.path.split('/').slice(-1)[0]} opacity-${m[1]}`,
        v: m[1],
        before: f.text.slice(Math.max(0, m.index - 30), m.index),
      }))
    )
    .filter((x) => x.v !== '0' && x.v !== '100')
    /* A state dim is written `past && 'opacity-60'`; a style is written
       `className="opacity-70"`. Only the first shape can be a component dim. */
    .filter((x) => !/(?:&&|\?)\s*['"`]$/.test(x.before) || !DIMS.some((d) => x.where.endsWith(d)))
  check('and in a component an opacity utility is a switch, never a fade', faded.length === 0, faded.map((x) => x.label).join(', ') || 'none')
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
  /* The neon is on a budget, and the budget is a list. This is the failure mode
     a dark theme has that a light one does not: on paper an over-bright element
     is a garish one, and on a near-black canvas it is the only thing anybody can
     see, so every saturated fill added after this point quietly removes the one
     that was supposed to mean something. A solid tone is therefore allowed only
     where a control is being pressed or a state is being lit, and only in sizes
     too small to be an area — a pill, a dot, a bar, a digit, an indicator. A
     sixteenth site has to argue for itself here. */
  const NEON = [
    '.nav-active', '.badge', '.badge-count', '.bottombar-item.is-active',
    '.btn-primary', '.btn-primary:hover:not(:disabled)',
    '.btn-accent', '.btn-accent:hover:not(:disabled)', '.btn-danger:hover:not(:disabled)',
    '.check:checked', '.switch[aria-checked=\'true\']::after', '.tab-line',
    '.chip-dot::before', '.dot', '.bar-fill',
  ]
  const saturated = [...glassCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, sel, body]) => [sel.split(',').map((s) => s.trim()).join(' | '), body.match(/(?:^|[{;\s])background(?:-color)?:\s*([^;}]+)/)?.[1]?.trim()])
    /* `--badge-mix` is the badge's fill wearing a token, which is what lets the
       pairing invert between themes; it is the same saturated fill the list was
       written for, so the list still has to account for it. */
    .filter(([, bg]) => bg && /^var\(--(color-(brand|accent|success|warning|danger|info)|tone[,)]|badge-mix)/i.test(bg))
    .map(([sel]) => sel)
  const unlisted = saturated.filter((s) => !NEON.includes(s))
  const stale = NEON.filter((s) => !saturated.includes(s))
  check('a saturated fill appears only where a control is pressed or a state is lit', unlisted.length === 0 && stale.length === 0, `new: ${unlisted.join(', ') || 'none'} · gone: ${stale.join(', ') || 'none'}`)
  /* Same argument for the bloom. Two destinations are lit — the rail's and the
     bar's, never both on screen at once — and a glow on anything else competes
     with the one that says where you are. */
  const glowing = [...glassCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , body]) => /box-shadow:[^;]*var\(--glow-brand\)/.test(body)).map(([, sel]) => sel.trim())
  check('only the destination you are on glows', glowing.length === 2 && glowing.every((s) => /nav-active|bottombar-item\.is-active/.test(s)), glowing.join(', ') || 'none')

  /* The radius scale is a vocabulary like the palette is: five steps for
     anything read, one pill for anything pressed. Two ways it rots — a component
     types its own number, and the number drifts off the scale one page at a time
     until no two cards agree. So neither is allowed: no arbitrary radius in a
     component, and no radius in the stylesheet that is not a token. */
  /* `0` and `inherit` are not steps off the scale: the first is a square corner
     and the second is a layer — a hover shadow, a pseudo edge — taking whichever
     radius the element it belongs to already has. */
  const offScale = [...glassCss.matchAll(/border-radius:\s*([^;}]+)/g)].map((m) => m[1].trim()).filter((v) => v !== '0' && v !== 'inherit' && !/^var\(--radius-/.test(v))
  check('every radius in the stylesheet is a step of the scale', offScale.length === 0, offScale.join(' | ') || 'none')
  const arbitrary = everywhere(/rounded-\[/)
  check('and no component types a radius of its own', arbitrary.length === 0, arbitrary.map((f) => f.path).join(', ') || 'none')
  /* The pill half of the rule. A Tailwind utility outranks a component rule, so a
     radius declared on an element wins over one declared here — which is how
     `.day-pill` came to be an 8px rectangle: it was named a pill in the
     stylesheet and rounded by a utility in the JSX. */
  const PRESSED = ['.btn', '.btn-sm', '.btn-lg', '.chip', '.chip-lg', '.icon-btn', '.icon-btn-sm', '.cat-tab', '.nav-item', '.nav-active', '.seg', '.seg-pill', '.select', '.switch', '.pill', '.react', '.day-pill', '.bottombar-item', '.sheet-grab::after']  /* the handle is a hit area; its visible bar is the pill */
  /* Parsed rather than matched: a grouped selector (`.btn, .btn-sm { … }`) is
     invisible to a per-selector regex, and a check that cannot see a rule is a
     check that passes on its absence. */
  const radii = new Map()
  for (const [, sel, body] of glassCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const r = body.match(/border-radius:\s*([^;}]+)/)?.[1]?.trim()
    if (!r) continue
    for (const s of sel.split(',')) radii.set(s.trim(), r)
  }
  const notPill = PRESSED.filter((s) => radii.get(s) !== 'var(--radius-pill)')
  check('everything that gets pressed is a pill', notPill.length === 0, notPill.map((s) => `${s}=${radii.get(s) || 'unset'}`).join(', ') || `all ${PRESSED.length}`)
  /* A name the shell is responsible for is a name the shell has to show whole.
     Truncation is a lie of omission in the two places it was found: the school
     the reader is logged into, cut to "ChronoCampus Public Scho…" in the foot of
     their own rail, and a category behind a switcher, cut to whatever the track
     had room for. Both are fixed the same way — the text wraps and takes the
     lines it needs — and both are gated here, because `text-overflow: ellipsis`
     is one declaration away from coming back. */
  const whole = ['.school-name', '.school-meta', '.cat-tab-label', '.theme-row-label']
  const cut = whole.filter((sel) => {
    const body = glassCss.match(new RegExp(`\\${sel} \\{([^}]*)\\}`))?.[1] || ''
    return !body || /text-overflow/.test(body) || /white-space:\s*nowrap/.test(body) || !/overflow-wrap:\s*anywhere/.test(body)
  })
  check('a name in the rail wraps instead of being cut short', cut.length === 0, cut.map((c) => `${c}: ${glassCss.match(new RegExp(`\\${c} \\{([^}]*)\\}`))?.[1]?.trim().replace(/\s+/g, ' ') || 'no rule'}`).join(' · ') || `all ${whole.length} wrap`)
  check(
    'and the shell renders those names whole, in an element that does not truncate',
    /<span className="school-name">\{schoolName\}<\/span>/.test(shell) &&
      /<span className="cat-tab-label">\{c\.label\}<\/span>/.test(shell) &&
      !/className="[^"]*truncate[^"]*"[^>]*>\s*\{schoolName\}/.test(shell),
    'the school name and each category name are the text of an element with no `truncate` on it',
  )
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
