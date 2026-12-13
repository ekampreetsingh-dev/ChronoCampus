import { useEffect, useRef } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useLocation } from 'react-router-dom'
import { PAGE } from '../../lib/motion'

/**
 * One page in, one page out.
 *
 * `mode="wait"` is what keeps two pages off the screen at the same time: the
 * outgoing page finishes its four-pixel fade before the incoming one starts, so a
 * dashboard never briefly stacks on the one it replaced and the scroller never
 * has to lay out both. `initial={false}` means the first paint of a session is
 * not animated — nobody asked to watch the app arrive.
 *
 * The wrapper is keyed on the pathname alone. A query string or a hash change
 * re-renders the page the reader is already on instead of pretending it is a new
 * one, and everything above this component — the rail and its collapsed state,
 * the scroller, every provider — survives navigation because none of it is inside
 * here. That is what "preserve state during navigation" costs: one wrapper, in
 * one place, below the shell.
 */
export default function PageTransition({ children }) {
  const { pathname } = useLocation()
  const ref = useRef(null)

  /* A new page starts at the top of the scroller. Without this the incoming page
     inherits the outgoing one's offset, which reads as a jump — the one thing a
     transition exists to remove. The scroller is an ancestor of this element, so
     it is found by walking up from the ref rather than by reaching into the
     document for a class name. */
  useEffect(() => {
    let scroller = ref.current?.parentElement || null
    while (scroller && scroller !== document.body) {
      if (scroller.classList.contains('app-main')) {
        scroller.scrollTop = 0
        return
      }
      scroller = scroller.parentElement
    }
  }, [pathname])

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div ref={ref} key={pathname} data-page-transition="" className="min-w-0" {...PAGE}>
        {children}
      </motion.div>
    </AnimatePresence>
  )
}
