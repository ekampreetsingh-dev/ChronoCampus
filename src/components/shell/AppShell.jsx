import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Bell,
  ChevronLeft,
  LogOut,
  Moon,
  MoreHorizontal,
  MoveRight,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Sun,
  User,
  X,
} from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { NAV, findCrumb } from '../../config/navigation'
import { db } from '../../lib/supabase'
import Brand from '../Brand'
import CommandPalette from './CommandPalette'
import NotificationPanel, { useNotifications } from './NotificationPanel'
import { Avatar, Button, Dropdown, IconButton, MenuItem, Tooltip } from '../ui/primitives'

const RAIL_KEY = 'chronocampus.rail'
const ShellCtx = createContext(null)
export const useShell = () => useContext(ShellCtx) || {}

const isApple = () => /Mac|iPhone|iPad|iPod/i.test(navigator.platform || '')

/* ------------------------------------------------------------------ sidebar */

function NavList({ items, collapsed, role, onNavigate }) {
  return (
    <nav aria-label={`${role} navigation`} className="flex-1 min-h-0 overflow-y-auto scroll px-3 pt-1 pb-3">
      {items.map((group) => (
        <div key={group.group} className="mb-4 last:mb-1.5">
          {collapsed ? (
            <div className="h-px bg-[color:var(--color-line)] mx-1 mb-3" aria-hidden />
          ) : (
            <p className="nav-group-label">{group.group}</p>
          )}
          <ul className="space-y-1 list-none m-0 p-0">
            {group.items.map((it) => {
              const link = (
                <NavLink
                  key={it.to}
                  to={it.to}
                  end={it.end}
                  className={({ isActive }) => `nav-item ${isActive ? 'is-active' : ''} ${collapsed ? 'justify-center px-0' : ''}`}
                  /* In the drawer a tap has to close it even when it lands on the
                     page already open, which is the one case a route change cannot
                     cover. On the desktop rail there is nothing to close. */
                  onClick={onNavigate}
                >
                  <it.icon size={18} aria-hidden />
                  {collapsed ? null : <span className="truncate">{it.label}</span>}
                  {collapsed ? null : it.badge ? <span className="badge ml-auto">{it.badge}</span> : null}
                </NavLink>
              )
              return (
                <li key={it.to}>
                  {collapsed ? (
                    <Tooltip content={it.label} side="right">
                      {link}
                    </Tooltip>
                  ) : (
                    link
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}

function Sidebar({ role, collapsed, onToggle, onNavigate, mobile }) {
  const { profile, demoOn, signOut } = useApp()
  const items = NAV[role] || []

  return (
    <aside
      className={
        mobile
          ? 'flex flex-col h-full w-full bg-[color:var(--glass-3)] backdrop-blur-2xl'
          : `shrink-0 flex flex-col border-r border-[color:var(--color-line-soft)] bg-[color:var(--well)] transition-[width] duration-300 ease-[cubic-bezier(.22,1,.36,1)] ${
              collapsed ? 'w-[74px]' : 'w-[254px]'
            }`
      }
      aria-label="Primary"
    >
      <div className={`flex items-center gap-2 px-3 h-[62px] shrink-0 overflow-hidden border-b border-[color:var(--color-line-soft)] ${collapsed && !mobile ? 'justify-center' : 'justify-between'}`}>
        {/* The mark is a link, so it points at this role's own home: a drawer or a
            rail that sent you to `/` sent you somewhere you then had to be
            redirected back from, and a student's navigation should hold nothing
            outside their own routes. */}
        <Brand to={`/${role}`} compact={collapsed && !mobile} showWord={!collapsed || mobile} />
        {mobile ? (
          <IconButton label="Close menu" icon={X} onClick={onNavigate} />
        ) : collapsed ? null : (
          <IconButton
            label="Collapse sidebar"
            icon={PanelLeftClose}
            size="sm"
            onClick={onToggle}
          />
        )}
      </div>

      {/* Collapsed, the 74px column cannot hold the mark and the button side by
          side — and hiding the button left no way back to the expanded rail. */}
      {collapsed && !mobile ? (
        <div className="flex justify-center py-2 shrink-0 border-b border-[color:var(--color-line-soft)]">
          <Tooltip content="Expand sidebar" side="right">
            <IconButton label="Expand sidebar" icon={PanelLeftOpen} size="sm" onClick={onToggle} />
          </Tooltip>
        </div>
      ) : null}

      <NavList items={items} collapsed={collapsed && !mobile} role={role} onNavigate={mobile ? onNavigate : undefined} />

      <div className="shrink-0 border-t border-[color:var(--color-line-soft)] p-3 space-y-2">
        {demoOn && !(collapsed && !mobile) ? (
          <span className="demo-flag w-full justify-center" data-tone="warning" title="This build runs on seeded local demo data.">
            <span className="dot" aria-hidden /> Demo data
          </span>
        ) : null}
        <div className={`flex items-center gap-2.5 min-w-0 ${collapsed && !mobile ? 'justify-center' : ''}`}>
          <Avatar name={profile?.full_name || 'Guest'} size="sm" tone="brand" />
          {collapsed && !mobile ? null : (
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold t1 truncate">{profile?.full_name || 'Not signed in'}</span>
              <span className="block text-2xs t3 capitalize truncate">{profile?.role || 'guest'}</span>
            </span>
          )}
          {collapsed && !mobile ? null : (
            <IconButton label="Sign out" icon={LogOut} size="sm" onClick={signOut} />
          )}
        </div>
      </div>
    </aside>
  )
}

/* ------------------------------------------------------------------ topbar */

function Topbar({ role, onOpenPalette }) {
  const { pathname } = useLocation()
  const { profile, theme, toggleTheme, demoOn, signOut } = useApp()
  const navigate = useNavigate()
  const [notices, setNotices] = useState(false)
  /* One feed for the badge and one for the panel would leave the count showing
     notices the panel had just marked read, so the panel reports back. */
  const { unread, reload } = useNotifications(role)
  const crumb = useMemo(() => findCrumb(role, pathname), [role, pathname])

  return (
    <header className="topbar-glass sticky top-0 z-40 shrink-0 h-[62px] flex items-center gap-2 sm:gap-3 px-3 sm:px-5 border-b border-[color:var(--color-line-soft)] bg-[color:var(--glass-1)] backdrop-blur-xl">
      {/* No menu button: from `md` up the rail is on screen, and below it the bar
          carries More. One affordance per band, never two that both mean "menu". */}
      <div className="min-w-0 flex-1">
        <p className="eyebrow truncate leading-none mb-1">{crumb?.group || role}</p>
        <h1 className="display text-md font-extrabold leading-none truncate">{crumb?.label || 'ChronoCampus'}</h1>
      </div>

      <button
        type="button"
        onClick={onOpenPalette}
        className="hidden md:flex items-center gap-2 h-9 pl-3 pr-2 rounded-xl border border-[color:var(--color-line)] bg-[color:var(--well)] text-sm t3 hover:bg-[color:var(--well-hover)] hover:t2 transition-colors min-w-[200px]"
      >
        <Search size={15} aria-hidden />
        <span className="flex-1 text-left">Search the school…</span>
        <span className="meta px-1.5 py-0.5 rounded-md border border-[color:var(--color-line)] bg-[color:var(--glass-2)]">
          {isApple() ? '⌘K' : 'Ctrl K'}
        </span>
      </button>
      <IconButton label="Search" icon={Search} className="md:hidden" onClick={onOpenPalette} />

      <div className="relative">
        <IconButton
          label={`Notifications${unread ? `, ${unread} unread` : ''}`}
          icon={Bell}
          active={notices}
          onClick={() => setNotices((o) => !o)}
        />
        {unread ? (
          <span className="badge badge-count absolute -top-1 -right-1 pointer-events-none" aria-hidden>
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
        {notices ? <NotificationPanel role={role} onClose={() => setNotices(false)} onCountChange={reload} /> : null}
      </div>

      <IconButton
        label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        icon={theme === 'dark' ? Sun : Moon}
        onClick={toggleTheme}
      />

      <Dropdown
        align="end"
        width="w-56"
        trigger={({ open, toggle }) => (
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label="Account menu"
            onClick={toggle}
            className="flex items-center gap-0 h-10 p-1 xl:gap-2 xl:pr-2 rounded-xl border border-[color:var(--color-line-soft)] bg-[color:var(--well)] hover:bg-[color:var(--well-hover)] transition-colors"
          >
            <Avatar name={profile?.full_name || 'Guest'} size="sm" tone="accent" />
            <span className="hidden xl:block text-xs font-bold t1 max-w-[110px] truncate">
              {profile?.full_name || 'Account'}
            </span>
            <ChevronLeft size={14} className="t3 hidden xl:block rotate-[-90deg]" aria-hidden />
          </button>
        )}
      >
        {({ close }) => (
          <>
            <div className="px-3 pt-2 pb-2 border-b border-[color:var(--color-line-soft)] mb-1">
              <p className="text-sm font-bold t1 truncate">{profile?.full_name}</p>
              <p className="text-2xs t3 truncate">{profile?.email}</p>
            </div>
            <MenuItem
              icon={User}
              onClick={() => {
                close()
                navigate(`/${role}/profile`)
              }}
            >
              My profile
            </MenuItem>
            {role === 'admin' ? (
              <MenuItem
                icon={Settings}
                onClick={() => {
                  close()
                  navigate('/admin/settings')
                }}
              >
                School settings
              </MenuItem>
            ) : null}
            <MenuItem
              icon={MoveRight}
              danger
              onClick={async () => {
                close()
                /* The sidebar signs out through the context; doing it here with a
                   bare db call left the session in memory, so a back navigation
                   could still render the portal. One path for both. */
                await signOut()
                navigate('/login', { replace: true })
              }}
            >
              Sign out
            </MenuItem>
          </>
        )}
      </Dropdown>
    </header>
  )
}

/* ------------------------------------------------------------------ mobile nav */

/** "My Timetable" → "Timetable": the first word alone is meaningless in a tab bar. */
const shortLabel = (label) => String(label).replace(/^(My|Master)\s+/i, '').split(' ')[0] || label

/** Locks the document behind an open drawer. The frame already cannot scroll,
    so this is the belt to its braces: it also stops a rubber-band on a phone from
    dragging the page behind the dialog. */
function useScrollLock(active) {
  useEffect(() => {
    if (!active) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [active])
}

/**
 * Mobile: a fixed bottom bar carries the three primary destinations, and More
 * slides the sidebar itself out as a drawer. There is deliberately no hamburger
 * here — two controls that both open "the menu" is the thing this replaces — and
 * deliberately no second copy of the navigation: the drawer the shell owns *is*
 * the sidebar, so the grouping, the scroll, the lock and the close-on-selection
 * all live in one place.
 */
function MobileNav({ role }) {
  const groups = NAV[role] || []
  const flat = useMemo(() => groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.group }))), [groups])
  const primary = flat.slice(0, 3)
  const { openMenu, menuOpen } = useShell()

  return (
    <nav aria-label="Primary mobile" className="bottombar md:hidden">
      {primary.map((it) => (
        <NavLink
          key={it.to}
          to={it.to}
          end={it.end}
          className={({ isActive }) => `bottombar-item ${isActive ? 'is-active' : ''}`}
        >
          <it.icon size={20} aria-hidden />
          <span className="bottombar-label">{shortLabel(it.label)}</span>
        </NavLink>
      ))}
      {/* More does not open a second menu of its own: it slides the sidebar out,
          so there is one navigation in this app, drawn three ways. */}
      <button
        type="button"
        onClick={openMenu}
        aria-haspopup="dialog"
        aria-expanded={Boolean(menuOpen)}
        className={`bottombar-item ${menuOpen ? 'is-active' : ''}`}
      >
        <MoreHorizontal size={20} aria-hidden />
        <span className="bottombar-label">More</span>
      </button>
    </nav>
  )
}

/* ------------------------------------------------------------------ shell */

/** What the rail does when nobody has chosen: a tablet keeps it collapsed to a
    74px rail so the content keeps its width, and from `lg` it opens out. */
const bandDefault = () => (typeof window === 'undefined' ? false : window.innerWidth < 1024)

/** The remembered choice, or null when the app is still free to pick. */
function storedRail() {
  try {
    const v = localStorage.getItem(RAIL_KEY)
    return v === '1' || v === '0' ? v === '1' : null
  } catch {
    return null
  }
}

export default function AppShell({ role, children, actions }) {
  const [collapsed, setCollapsed] = useState(() => storedRail() ?? bandDefault())
  const [mobileMenu, setMobileMenu] = useState(false)
  const [palette, setPalette] = useState(false)
  const location = useLocation()
  const shellRef = useRef(null)
  const drawerRef = useRef(null)

  const toggleRail = useCallback(() => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(RAIL_KEY, c ? '0' : '1')
      } catch {
        /* storage disabled */
      }
      return !c
    })
  }, [])

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette(true)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  /* Crossing a band re-applies that band's default — but only while the choice is
     still the app's. The preference is read inside the handler, not when the
     listener is attached, so a rail somebody collapses mid-session survives the
     next resize instead of being reset underneath them. */
  useEffect(() => {
    const onResize = () => {
      if (storedRail() === null) setCollapsed(bandDefault())
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    setMobileMenu(false)
    shellRef.current?.scrollTo?.({ top: 0 })
  }, [location.pathname])

  // the drawer behaves like a dialog: Escape closes it, the page locks behind it
  useEffect(() => {
    if (!mobileMenu) return undefined
    const onKey = (e) => e.key === 'Escape' && setMobileMenu(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [mobileMenu])

  /* Focus goes into the drawer and comes back to whatever opened it, so the
     control that summoned it is where a keyboard lands when it closes. */
  useEffect(() => {
    if (!mobileMenu) return undefined
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null
    drawerRef.current?.focus?.()
    return () => returnTo?.focus?.()
  }, [mobileMenu])

  useScrollLock(mobileMenu)

  const value = useMemo(
    () => ({
      openPalette: () => setPalette(true),
      openMenu: () => setMobileMenu(true),
      closeMenu: () => setMobileMenu(false),
      menuOpen: mobileMenu,
    }),
    [mobileMenu],
  )

  return (
    <ShellCtx.Provider value={value}>
      {/* The frame is exactly one viewport tall at every width and never scrolls
          itself, so the sidebar cannot move with the page and there is only ever
          one scrollbar — <main>'s. A min-height here instead grew the shell with
          the content and took the rail off screen on any page longer than the
          window. */}
      <div className="app-frame relative z-10 md:p-2 lg:p-3 2xl:p-4">
        <div className="shell flex h-full overflow-hidden">
          {/* Tablet and up: the sidebar is a flex child of a box that does not
              scroll, which is what keeps it stationary — a full-height column,
              the mark pinned at the top, the account pinned at the bottom, and
              only the navigation between them scrolling when it runs out of room. */}
          <div className="hidden md:flex h-full min-h-0">
            <Sidebar role={role} collapsed={collapsed} onToggle={toggleRail} />
          </div>

          <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
            <Topbar role={role} onOpenPalette={() => setPalette(true)} />
            {actions ? (
              <div className="shrink-0 px-4 sm:px-5 lg:px-6 pt-3 flex flex-wrap items-center gap-2">{actions}</div>
            ) : null}
            <main
              ref={shellRef}
              key={location.pathname}
              className="app-main scroll flex-1 min-w-0 min-h-0 px-4 sm:px-5 lg:px-6 pt-4 pb-[calc(var(--nav-bar-h)+24px)] md:pb-6 overflow-y-auto rise"
            >
              {children ?? <Outlet />}
            </main>
          </div>
        </div>
      </div>

      {/* Below `md` the same sidebar slides out over a scrim, opened from the
          bar's More. It is the sidebar, not a second copy of it — and it sits
          outside the frame on purpose: the frame is a z-10 stacking context, so a
          dialog rendered inside it would paint *under* the fixed bottom bar
          (z-45) that summoned it. */}
      {mobileMenu ? (
        <div className="fixed inset-0 z-[60] md:hidden">
          <div className="scrim" onClick={() => setMobileMenu(false)} aria-hidden />
          <div
            ref={drawerRef}
            className="nav-drawer absolute inset-y-0 left-0"
            role="dialog"
            aria-modal="true"
            aria-labelledby="nav-drawer-title"
            tabIndex={-1}
          >
            <h2 id="nav-drawer-title" className="sr-only">
              All sections
            </h2>
            <Sidebar role={role} mobile onNavigate={() => setMobileMenu(false)} />
          </div>
        </div>
      ) : null}

      <MobileNav role={role} />

      {palette ? <CommandPalette onClose={() => setPalette(false)} /> : null}
    </ShellCtx.Provider>
  )
}
