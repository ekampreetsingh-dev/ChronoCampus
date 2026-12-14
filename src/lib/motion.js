/**
 * The motion system: every duration, every curve and every preset the app is
 * allowed to animate with, in one file.
 *
 * Two rules shaped it. First, consistency — a random duration per component is
 * what makes an interface feel assembled rather than designed, so there are five
 * durations and one curve family here and nowhere else. Second, cost — everything
 * animates `transform` or `opacity`, because those are the only two properties a
 * browser can move on the compositor without laying out the page again. Nothing
 * here animates a width, a height, a top or a left except the sidebar, which has
 * no other way to collapse and pays for it inside one element.
 *
 * Reduced motion is handled once, in `<MotionConfig reducedMotion="user">` at the
 * root: Framer Motion then drops every transform animation and keeps the opacity
 * fades, so a reader who asked for less movement still gets the same feedback and
 * loses none of the information. The CSS clamp in index.css does the same for the
 * transitions that are not Framer's.
 */

/** The app's one curve. It matches `--ease-glass` in the stylesheet exactly, so
    a CSS transition and a Framer animation of the same thing feel identical. */
export const EASE = [0.22, 1, 0.36, 1]

/** A softer curve for anything that travels further than a few pixels. */
export const EASE_SOFT = [0.33, 1, 0.68, 1]

/**
 * Six durations, and this is all of them. `fast` is feedback on a control the
 * reader is already holding, `base` is a state change, `page` and `modal` are the
 * two big entrances, `sidebar` is the rail, and `slow` is the longest thing the
 * app ever asks a reader to watch — a chart drawing itself. Nothing is slower
 * than `slow`, because the app has no decoration that runs on a loop.
 */
export const DURATION = {
  fast: 0.14,
  base: 0.22,
  page: 0.28,
  modal: 0.24,
  sidebar: 0.26,
  slow: 0.42,
}

/** A transition object for Framer: `t()` or `t(DURATION.page, EASE_SOFT)`. */
export const t = (duration = DURATION.base, ease = EASE) => ({ duration, ease })

/**
 * A restrained spring for the two places a spring reads better than a tween: the
 * active-navigation indicator sliding between items, and a tooltip appearing.
 * High stiffness, high damping, low mass — it arrives quickly and does not
 * overshoot, because a bounce on a control is a bounce the reader has to wait for.
 */
export const SPRING_SNAPPY = { type: 'spring', stiffness: 480, damping: 38, mass: 0.6 }

/* ------------------------------------------------------------------ presets -- */

/**
 * Page transition: a fade with six pixels of travel. Enough to say "this is a new
 * page", not enough to make the reader wait for it or to move a layout.
 */
export const PAGE = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -4 },
  transition: t(DURATION.page, EASE_SOFT),
}

/** One section of a page rising into place. Used by `Reveal` and by the dashboards. */
export const RISE = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  transition: t(DURATION.slow, EASE),
}

/** A parent that releases its children one after another. The delay is short
    enough that a nine-card dashboard has finished before the reader's eye has
    travelled down it, and no child waits on a timer longer than the whole. */
export const STAGGER = {
  animate: { transition: { staggerChildren: 0.045, delayChildren: 0.03 } },
}
export const STAGGER_ITEM = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: t(DURATION.base, EASE) },
}

/** Micro-interactions: what a control does under a pointer and under a press.

    Four values, all transform-only, so answering a pointer never costs a layout —
    and all four live here, because a component that types `{ y: -1 }` of its own
    has quietly started a second vocabulary. That is what these replaced: the
    gesture constants in the primitives spelled their own hover, one pixel here
    and five percent there, while `HOVER_LIFT` sat in this file unused at a
    different distance, which is two names for one idea and a third number for it.

    `HOVER_LIFT` is a control rising under a pointer that can hover. `HOVER_GROW`
    is an icon button, which has no room to rise and swells instead. `PRESS` is a
    control being held. `TAP` is the larger tile — a menu item, a segment, a
    reaction — where three percent would be theatrical and one and a half is felt
    rather than seen. */
export const HOVER_LIFT = { y: -1 }
export const HOVER_GROW = { scale: 1.05 }
export const TAP = { scale: 0.985 }
export const PRESS = { scale: 0.97 }

/** An overlay: the scrim fades, the panel scales from 98.5% and rises 4px. */
export const MODAL = {
  initial: { opacity: 0, scale: 0.985, y: 6 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.99, y: 4 },
  transition: t(DURATION.modal, EASE),
}
export const SCRIM = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: t(DURATION.base),
}

/** A drawer and a phone navigation enter from the edge they are hinged on. */
export const DRAWER_RIGHT = {
  initial: { opacity: 0, x: 24 },
  animate: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: 16 },
  transition: t(DURATION.modal, EASE_SOFT),
}
/** A sheet's own spring. Stiff enough to arrive in about the time the sidebar
    tween took, damped enough that it settles without a second bounce: a panel
    that oscillates is a panel the reader waits for. */
export const SHEET_SPRING = { stiffness: 470, damping: 42, mass: 0.85 }

/**
 * The phone's navigation, rising from the bottom edge.
 *
 * It used to slide in from the left, which is a desk gesture borrowed for a
 * thumb: the panel arrives from the far side of the screen from the hand that
 * summoned it, and it covers the destination it is offering until it has finished
 * travelling. A sheet comes from where the hand already is, leaves the page
 * visible above it, and can be dragged back down.
 *
 * In is a spring, so the sheet arrives with a little of its own weight instead of
 * stopping dead on a tween's last frame. Out is a tween, supplied by the caller,
 * because a dismissal should feel decided rather than bouncy. Both animate `y`
 * alone: the whole gesture is one composited transform and never a layout.
 */
export const SHEET_UP = {
  initial: { y: '100%' },
  animate: { y: 0 },
  exit: { y: '100%' },
  transition: { type: 'spring', ...SHEET_SPRING },
}

/**
 * Dragging that sheet back down.
 *
 * The gesture belongs to the handle and not to the panel — `dragListener` is off
 * and the handle starts it — because a sheet full of navigation has to stay
 * tappable and its list has to stay scrollable, and a drag listener on the whole
 * panel would take the scroll away from the reader. Constraints are hard at the
 * top, so the sheet cannot be pulled up over the status bar, and elastic at the
 * bottom, so a pull that was not meant as a dismissal springs back rather than
 * sticking where it was let go.
 */
export const SHEET_DRAG = {
  drag: 'y',
  dragListener: false,
  dragMomentum: false,
  dragConstraints: { top: 0, bottom: 0 },
  dragElastic: { top: 0, bottom: 0.55 },
  dragSnapToOrigin: true,
  dragTransition: { power: 0.1, timeConstant: 160, bounceStiffness: 520, bounceDamping: 40 },
}

/** How far down, or how fast, a drag has to travel before it means "dismiss"
    rather than "I changed my mind". A third of a sheet, or a flick. */
export const SHEET_DISMISS = { distance: 110, velocity: 620 }

/** A popover or a menu: it grows from the corner it was opened from. */
export const POP = {
  initial: { opacity: 0, scale: 0.97, y: -4 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.98, y: -2 },
  transition: t(DURATION.fast, EASE),
}

/** A toast arrives from below and leaves the same way, because it sits at the
    bottom of the screen and moving up is the direction it came from. */
export const TOAST = {
  initial: { opacity: 0, y: 12, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: 8, scale: 0.99 },
  transition: t(DURATION.base, EASE),
}

/* --------------------------------------------------------------- capability -- */

/**
 * Whether this browser can watch an element enter the viewport.
 *
 * Scroll reveals are built on IntersectionObserver, and where there is none — an
 * old browser, a server render, a DOM under test — the answer is "everything is
 * already revealed". Content is never held behind an animation that cannot run,
 * which is also what reduced motion asks for.
 */
export const canObserve = () => typeof window !== 'undefined' && 'IntersectionObserver' in window

/** Whether the pointer can hover at all. Decorative cursor work is desktop-only:
    on a phone there is no hover, and a glow following a thumb is just noise. */
export const canHover = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(hover: hover) and (pointer: fine)').matches

/** Whether the reader asked the system for less motion. Framer's `MotionConfig`
    already honours this for its own animations; the few effects that are not
    Framer's — a pointer-tracking glow, a counter — ask here. */
export const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * A drag.
 *
 * Momentum is off and the card snaps back to its own cell, because a period on a
 * timetable is not a puck: it has one place it belongs, and if the reader lets go
 * over a cell that will not take it, the honest answer is that nothing moved. The
 * transition back is the snappy spring, so a refused drag reads as the board
 * declining rather than as the card drifting home.
 */
export const DRAG = {
  dragMomentum: false,
  dragElastic: 0.05,
  dragSnapToOrigin: true,
  dragTransition: { power: 0.12, timeConstant: 180, bounceStiffness: 480, bounceDamping: 38 },
}

/** What the held card does: it lifts clear of the board, so the reader can see the
    cell underneath it — which is the cell they are about to be asked about. */
export const DRAG_LIFT = { scale: 1.03 }

/**
 * A counter's own easing. Numbers are read, not watched: this is quick, linear at
 * the end, and never runs more than once per value change.
 */
export const COUNT = { duration: 0.7, ease: EASE_SOFT }
