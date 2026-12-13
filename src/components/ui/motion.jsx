import { useEffect, useRef, useState } from 'react'
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion'
import { canObserve, COUNT, RISE, STAGGER, STAGGER_ITEM, t, DURATION, EASE } from '../../lib/motion'

/**
 * The motion primitives every screen builds on.
 *
 * Three of them carry rules that are easy to get wrong, so they are written once
 * here: a reveal that never hides content on a browser that cannot observe it, a
 * counter that animates a value change and not a re-render, and a stagger whose
 * children are released by distance rather than by a fixed list.
 */

/* ------------------------------------------------------------------- reveal -- */

/**
 * Reveals its children the first time they come into view, and only then.
 *
 * Three conditions have to hold before anything is held back. The browser has to
 * be able to observe an element entering the viewport — where it cannot, there is
 * no second chance to reveal, so the content is simply visible. The reader must
 * not have asked for reduced motion — for them the fade is the whole animation
 * and running it on scroll adds nothing. And the element must not be in view
 * already, which is what stops a dashboard's first card from waiting on an
 * observer callback to appear.
 *
 * Once it has fired it stays fired. `once` is not a preference here: a section
 * that fades out again when the reader scrolls past it, and back in when they
 * return, is scroll-jacking with extra steps.
 */
export function Reveal({ children, className, y = 8, ...rest }) {
  const ref = useRef(null)
  const reduced = useReducedMotion()
  const [shown, setShown] = useState(() => !canObserve() || reduced)

  useEffect(() => {
    if (shown || !canObserve()) return undefined
    const el = ref.current
    if (!el) return undefined
    /* A root margin means the reveal starts while the section is still off the
       bottom edge, so it has finished by the time the reader's eye reaches it. */
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setShown(true)
            io.disconnect()
            break
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.01 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [shown])

  return (
    <motion.div
      ref={ref}
      className={className}
      initial={reduced ? false : { opacity: 0, y }}
      animate={{ opacity: 1, y: 0 }}
      transition={t(DURATION.slow, EASE)}
      {...rest}
    >
      {children}
    </motion.div>
  )
}

/** A section that releases its children one after another as it enters. The
    parent is not the thing that animates; it only holds the schedule. */
export function Stagger({ children, className, delay = 0, ...rest }) {
  return (
    <motion.div className={className} variants={STAGGER} initial="initial" animate="animate" {...rest}>
      {children}
    </motion.div>
  )
}

export function StaggerItem({ children, className, ...rest }) {
  return (
    <motion.div className={className} variants={STAGGER_ITEM} {...rest}>
      {children}
    </motion.div>
  )
}

/** One entrance for a whole dashboard: the sections rise, staggered, once. The
    reader who navigates away and back sees it again, because a page that was
    rebuilt is a page that arrived — but nobody watches it twice for one visit. */
export function Enter({ children, className, ...rest }) {
  return (
    <motion.div className={className} {...RISE} {...rest}>
      {children}
    </motion.div>
  )
}

/* ------------------------------------------------------------------ counter -- */

/**
 * A number that counts up to its value.
 *
 * It animates when the value changes and never otherwise, which is the whole
 * point of driving it from an effect on `value` rather than from render: a
 * dashboard re-renders on every clock tick, and a counter that restarted on each
 * of those would be unreadable and would never stop running. A reduced-motion
 * reader gets the final number immediately — the value is information, and
 * information is never held behind an animation.
 */
export function CountUp({ value, decimals = 0, suffix = '', prefix = '', className, duration = COUNT.duration }) {
  const target = Number(value) || 0
  const reduced = useReducedMotion()
  const mv = useMotionValue(reduced ? target : 0)
  const text = useTransform(mv, (v) =>
    `${prefix}${v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`,
  )

  useEffect(() => {
    if (reduced) {
      mv.set(target)
      return undefined
    }
    const controls = animate(mv, target, { duration, ease: COUNT.ease })
    return () => controls.stop()
  }, [target, reduced, duration, mv])

  return <motion.span className={className}>{text}</motion.span>
}

/* ------------------------------------------------------------------- motion -- */

/**
 * Whether decorative motion should run at all.
 *
 * The pointer glow and anything else that follows the cursor is a desktop
 * affordance: it needs a pointer that can hover, and it is the first thing to go
 * when the reader asks for less motion. Feature-detected once per mount rather
 * than per frame, and never read inside a render loop.
 */
export function useDecorativeMotion() {
  const reduced = useReducedMotion()
  const [on, setOn] = useState(false)

  useEffect(() => {
    const hover =
      typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches
    setOn(Boolean(hover) && !reduced)
  }, [reduced])

  return on
}
