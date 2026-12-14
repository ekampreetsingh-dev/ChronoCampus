import { Search } from 'lucide-react'
import { useShell } from './AppShell'
import { cx } from '../ui/primitives'

/**
 * The search field the reference draws on the right of a page header.
 *
 * It is not a second search: it opens the one palette the app has, the same one
 * Ctrl/Cmd-K opens, so a click and a shortcut can never disagree about what
 * "search" means, what it searches, or where a hit takes you. A field that
 * filtered only the page it sat on would be a decorative input with a real-looking
 * cursor — the thing this app is not allowed to have.
 */
export default function HeaderSearch({ className, hint = 'Search the school' }) {
  const { openPalette } = useShell()
  /* The shortcut is printed the way the reader's own keyboard writes it. */
  const mac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '')

  return (
    <button
      type="button"
      onClick={openPalette}
      className={cx('search-field', className)}
      aria-label="Search"
      aria-haspopup="dialog"
      title={`${hint} — students, classes, periods, pages and actions. Opens the palette, the same place Ctrl/Cmd-K goes.`}
    >
      <Search size={14} className="shrink-0" aria-hidden />
      <span className="search-field-label truncate">{hint}</span>
      <kbd className="search-field-key num">{mac ? '⌘K' : 'Ctrl K'}</kbd>
    </button>
  )
}
