import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Bell,
  Building2,
  ChevronLeft,
  LogOut,
  Monitor,
  Moon,
  Sun,
  MoreHorizontal,
  MoveRight,
  Download,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  User,
  X,
} from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { ADMIN_CATEGORIES, ADMIN_SHARED, categoryForPath, NAV, findCrumb } from '../../config/navigation'
import { db } from '../../lib/supabase'
import Brand from '../Brand'
import { AnimatePresence, motion, useDragControls } from 'framer-motion'
import CommandPalette from './CommandPalette'
import { SHEET_DISMISS, SHEET_DRAG, SHEET_UP, DURATION, EASE_SOFT, SCRIM, SPRING_SNAPPY, t as tween } from '../../lib/motion'
import { useNotifications } from './NotificationPanel'
import { useInstallPrompt } from '../../lib/pwa'
import { Avatar, Button, Dropdown, IconButton, MenuItem, Tooltip } from '../ui/primitives'
import { AmbientGlow } from '../ui/motion'

const RAIL_KEY = 'chronocampus.rail'
const CATEGORY_KEY = 'chronocampus.category.admin'
const ShellCtx = createContext(null)
export const useShell = () => useContext(ShellCtx) || {}

const isApple = () => /Mac|iPhone|iPad|iPod/i.test(navigator.platform || '')

/* ------------------------------------------------------------------ sidebar */

/** The last category the rail was showing, or null when it is free to choose. */
function storedCategory() {
  try {
    const v = localStorage.getItem(CATEGORY_KEY)
    return ADMIN_CATEGORIES.some((c) => c.id === v) ? v : null
  } catch {
    return null
  }
}

/**
 * Which category an administrator's rail is showing.
 *
 * The route gets the first word: arriving at `/admin/students` — from a search,
 * a notification, or a link inside a report — has to open People, because a rail
 * offering Academic Operations while the page says Students is arguing with the
 * reader about where they are. An explicit choice gets the last word *until the
 * next navigation*: picking Structure while standing on a People page changes the
 * list without moving anybody, and snapping straight back would make the
 * switcher feel broken in the hand. Where the route has no opinion at all —
 * Class Groups belongs to no category — the remembered choice fills in, so a
 * week spent in Structure opens in Structure.
 *
 * This is organisation, not authority. Every administrator reaches every
 * destination; which category a link is filed under says nothing about who may
 * open it, and what a role may do is decided by the backend that signed it in.
 */
function useAdminCategory(pathname) {
  const owned = categoryForPath(pathname)?.id || null
  const [chosen, setChosen] = useState(storedCategory)
  /* The path the choice was made on, which is how long the choice outranks the
     route: one navigation, and the route is in charge again. */
  const [chosenAt, setChosenAt] = useState(null)
  const id = (chosenAt === pathname && chosen) || owned || chosen || ADMIN_CATEGORIES[0].id
  const category = ADMIN_CATEGORIES.find((c) => c.id === id) || ADMIN_CATEGORIES[0]

  /* Remember whichever category is on screen, so an administrator who works in
     Structure all week opens the app in Structure — and keep the state in step
     with the memory, so a destination that belongs to no category falls back to
     the same answer in this session as it would on the next visit. Writing the
     same value back is a no-op React bails out of, which is what stops this from
     being a loop: the effect depends on the resolved category, and the resolved
     category is what it writes. */
  useEffect(() => {
    setChosen(category.id)
    try {
      localStorage.setItem(CATEGORY_KEY, category.id)
    } catch {
      /* storage disabled — the choice still holds for this session */
    }
  }, [category.id])

  const choose = useCallback(
    (next) => {
      setChosen(next)
      setChosenAt(pathname)
    },
    [pathname],
  )
  return { category, choose }
}

function NavList({ items, collapsed, role, onNavigate, badgeFor, scope = 'rail' }) {
  /* One indicator for the whole list. It is a single absolutely-positioned pill
     that Framer moves between items with `layoutId`, so choosing a destination
     slides the highlight instead of fading one out and another in — and it moves
     with a transform, which costs no layout. The rail and the phone drawer get
     their own indicator: two lists are on screen at once on a phone, and a pill
     travelling between them would cross the drawer's edge. */
  const indicatorId = `nav-active-${role}-${scope}`
  return (
    <nav aria-label={`${role} navigation`} className="flex-1 min-h-0 overflow-y-auto scroll px-3 pt-1 pb-3">
      {items.map((group) => (
        <div key={group.group} className="mb-4 last:mb-1.5">
          {collapsed ? (
            <div className="h-px bg-[color:var(--color-line)] mx-1 mb-3" aria-hidden />
          ) : group.hideLabel ? null : (
            /* An administrator's rail has already named its category in the
               switcher directly above, so the list under it does not repeat the
               name: a label and a control saying the same thing two lines apart
               is noise rather than structure. */
            <p className="nav-group-label">{group.group}</p>
          )}
          <ul className="space-y-1 list-none m-0 p-0">
            {group.items.map((it) => {
              const link = (
                <NavLink
                  key={it.to}
                  to={it.to}
                  end={it.end}
                  className={({ isActive }) => `nav-item ${isActive ? 'is-active' : ''} ${collapsed ? 'justify-center px-0 w-full' : ''}`}
                  /* In the drawer a tap has to close it even when it lands on the
                     page already open, which is the one case a route change cannot
                     cover. On the desktop rail there is nothing to close. */
                  onClick={onNavigate}
                >
                  {({ isActive }) => (
                    <>
                      {isActive ? (
                        /* In the drawer the pill is a plain element. A phone drawer
                           closes the moment a destination is chosen, so a slide
                           would never be seen — and an element animating its layout
                           inside a subtree that is itself animating out is a
                           second animation for the reader to wait for and nothing
                           for them to look at. The rail, which never leaves, keeps
                           the shared pill. */
                        scope === 'drawer' ? (
                          <span className="nav-active" aria-hidden />
                        ) : (
                          <motion.span layoutId={indicatorId} className="nav-active" transition={SPRING_SNAPPY} aria-hidden />
                        )
                      ) : null}
                      <it.icon size={18} aria-hidden />
                      {collapsed ? null : <span className="truncate">{it.label}</span>}
                      {collapsed ? null : it.badge || (badgeFor && it.to.endsWith('/notifications')) ? (
                        <span className="badge ml-auto">{it.badge || badgeFor.notifications}</span>
                      ) : null}
                    </>
                  )}
                </NavLink>
              )
              return (
                <li key={it.to}>
                  {collapsed ? (
                    <Tooltip content={it.label} side="right" className="flex w-full">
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
  const { profile, demoOn, signOut, themePref, theme, chooseTheme, settings } = useApp()
  const go = useNavigate()
  const location = useLocation()
  const isAdmin = role === 'admin'
  const { category, choose } = useAdminCategory(location.pathname)
  const all = NAV[role] || []
  /* An administrator's rail shows one category at a time, plus the destination
     that belongs to none of them; every other role keeps its groups. */
  const items = isAdmin
    ? [
        { group: category.label, items: category.items, hideLabel: true },
        { group: 'ChronoConnect', items: ADMIN_SHARED },
      ]
    : all
  const iconOnly = collapsed && !mobile
  /* The school's name is its own record's business, never this file's. */
  const schoolName = settings?.school_name || 'School Name'
  /* One pill shared by the four tabs, so choosing a category slides. */
  const catPill = useId()
  /* The rail is the only place notifications live now, so it owns the count. */
  const { unread } = useNotifications(role)
  /* The install prompt is held here, in the rail's account menu, because the rail
     is the one surface every role and every width shares. */
  const { canInstall, install, iosHint } = useInstallPrompt()
  /* An administrator has no profile page of their own — the directory is the
     record, and the menu offers nothing it cannot open. */
  const hasProfile = all.some((g) => (g.items || []).some((it) => it.to === `/${role}/profile`))

  return (
    <aside
      className={
        mobile
          ? /* Inside a sheet the sidebar is transparent: the sheet is the
               material, and a second opaque panel inside it would be a panel
               floating on a panel. */
            'flex flex-col h-full w-full min-h-0'
          : /* The collapse transition is `.nav-rail`'s own, in the stylesheet,
               so its duration comes from the same scale as everything else. */
            `nav-rail shrink-0 flex flex-col border-r border-[color:var(--color-line)] ${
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

      {isAdmin ? (
        <div className={`shrink-0 px-3 pt-3 ${iconOnly ? 'pb-2' : 'pb-3'}`}>
          {/* Four tabs, not a menu behind a button. A switcher you have to open
              to see what it offers hides the answer to "where can I go from
              here" behind a click, and an administrator moving between shelves
              all day pays that click every time. The tabs name all four
              categories at once — whole words, wrapped rather than cut — and the
              one being shown slides its pill across instead of being repainted.
              This is a way of looking at the same destinations: it organises the
              list, and decides nothing about what anybody may do. */}
          <div className={`seg cat-tabs${iconOnly ? ' is-icon-only' : ''}`} role="group" aria-label="Navigation category">
            {ADMIN_CATEGORIES.map((c) => {
              const on = c.id === category.id
              const tab = (
                <button
                  type="button"
                  className={`seg-item cat-tab${on ? ' is-active' : ''}`}
                  aria-pressed={on}
                  aria-label={c.label}
                  title={c.label}
                  onClick={() => choose(c.id)}
                >
                  {on ? (
                    /* In the sheet the pill is a plain element, for the reason the
                       list below it gives: a phone sheet closes the moment a
                       destination is chosen, so a slide is never seen, and an
                       element animating its layout inside a subtree that is
                       itself animating out is a second animation to wait for and
                       nothing to look at. The rail, which never leaves, keeps the
                       shared pill and the slide with it. */
                    mobile ? (
                      <span className="seg-pill" aria-hidden />
                    ) : (
                      <motion.span layoutId={catPill} className="seg-pill" transition={SPRING_SNAPPY} aria-hidden />
                    )
                  ) : null}
                  <span className="cat-tab-face">
                    <c.icon size={15} aria-hidden />
                    {iconOnly ? null : <span className="cat-tab-label">{c.label}</span>}
                  </span>
                </button>
              )
              /* A 74px rail has no room for the words, so the words go into the
                 tooltip beside the icon — the same treatment the destinations
                 below it get, and the reason the tip is portalled out of the
                 rail rather than drawn inside it. */
              return iconOnly ? (
                <Tooltip key={c.id} content={c.label} side="right" className="flex min-w-0">
                  {tab}
                </Tooltip>
              ) : (
                <span key={c.id} className="flex min-w-0">{tab}</span>
              )
            })}
          </div>
        </div>
      ) : null}

      <NavList
        items={items}
        collapsed={collapsed && !mobile}
        role={role}
        onNavigate={mobile ? onNavigate : undefined}
        badgeFor={unread ? { notifications: unread } : undefined}
        scope={mobile ? 'drawer' : collapsed ? 'rail-collapsed' : 'rail'}
      />

      <div className="shrink-0 border-t border-[color:var(--color-line-soft)] p-3 space-y-2">
        {/* Whose school this is, at the foot of the navigation: the name comes
            from the school's own settings record and never from a constant in
            this file, so the card is right in any school that installs the app.
            It is the one identity in the shell that must not be shortened — an
            ellipsis on the name of the place you are logged into is the reader
            being asked to guess, so the name wraps and takes the lines it needs.
            Collapsed to 74px there is no room for the words, and the words go
            into the tooltip next to the mark instead. */}
        {iconOnly ? (
          <Tooltip content={schoolName} side="right" className="flex w-full justify-center">
            <span className="school-mark" aria-hidden>
              {settings?.logo_url ? <img src={settings.logo_url} alt="" className="school-logo" /> : <Building2 size={15} />}
            </span>
          </Tooltip>
        ) : (
          <div className="school-card">
            <span className="school-mark" aria-hidden>
              {settings?.logo_url ? <img src={settings.logo_url} alt="" className="school-logo" /> : <Building2 size={15} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="school-name">{schoolName}</span>
              {settings?.session_label ? <span className="school-meta">Session {settings.session_label}</span> : null}
            </span>
          </div>
        )}
        {/* The theme is a preference of the reader, not of the page, so it sits
            with the account rather than with the navigation: three controls for
            light, system and dark, the chosen one lit, the choice remembered.
            The row says what it changes before it is changed — a bare icon you
            have to guess at is a control that only works if you already knew
            what it did. This footer is the rail's and the sheet's — one
            component, so the choice is reachable on a phone exactly where it is
            on a desk. */}
        {iconOnly ? null : (
          <div className="theme-row" role="group" aria-label="Colour theme">
            <span
              className="theme-row-label"
              title={themePref === 'system' ? 'Following the system theme' : `Chosen for this device: ${themePref}`}
            >
              {theme === 'light' ? 'Light mode' : 'Dark mode'}
            </span>
            <span className="theme-row-choices">
              {[
                { id: 'light', icon: Sun, label: 'Light theme' },
                { id: 'system', icon: Monitor, label: 'Follow the system theme' },
                { id: 'dark', icon: Moon, label: 'Dark theme' },
              ].map((opt) => (
                <IconButton
                  key={opt.id}
                  label={opt.label}
                  icon={opt.icon}
                  size="sm"
                  active={themePref === opt.id}
                  onClick={() => chooseTheme(opt.id)}
                />
              ))}
            </span>
          </div>
        )}
        {demoOn && !iconOnly ? (
          <span className="demo-flag w-full justify-center" data-tone="warning" title="This build runs on seeded local demo data.">
            <span className="dot" aria-hidden /> Demo data
          </span>
        ) : null}
        <div className={`flex items-center gap-2.5 min-w-0 ${collapsed && !mobile ? 'justify-center' : ''}`}>
          {/* The account block opens a menu rather than being a dead label with a
              sign-out bolted beside it: it is the one place the shell can say who
              is signed in and offer the two destinations that belong to them and
              not to the navigation. Sign out stays a control of its own on the
              rail — in a build people hand to each other, burying the way out
              two clicks down is a cost, not a refinement. */}
          <Dropdown
            align="start"
            width="w-60"
            label="Account menu"
            trigger={({ open, toggle }) => (
              <button
                type="button"
                className="account-btn"
                aria-haspopup="menu"
                aria-expanded={open}
                aria-label="Account menu"
                onClick={toggle}
              >
                <Avatar name={profile?.full_name || 'Guest'} size="sm" tone="brand" />
                {collapsed && !mobile ? null : (
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block text-xs font-bold t1 truncate">{profile?.full_name || 'Not signed in'}</span>
                    <span className="block text-2xs t3 capitalize truncate">{profile?.role || 'guest'}</span>
                  </span>
                )}
              </button>
            )}
          >
            {({ close }) => (
              <>
                <p className="field-label px-1 pt-0.5 pb-1.5">{profile?.email || 'Signed in'}</p>
                <MenuItem
                  icon={Bell}
                  onClick={() => {
                    close()
                    go(`/${role}/notifications`)
                    onNavigate?.()
                  }}
                >
                  Notifications{unread ? ` · ${unread} unread` : ''}
                </MenuItem>
                {hasProfile ? (
                  <MenuItem
                    icon={User}
                    onClick={() => {
                      close()
                      go(`/${role}/profile`)
                      onNavigate?.()
                    }}
                  >
                    Your profile
                  </MenuItem>
                ) : null}
                {/* Chromium offers this app from the address bar, the three-dot
                    menu and a right-click on the page; this is the fourth door,
                    the one the app holds open itself. It exists only while the
                    browser is offering an install — a button that cannot work is
                    worse than none. */}
                {canInstall ? (
                  <MenuItem
                    icon={Download}
                    onClick={() => {
                      close()
                      install()
                    }}
                  >
                    Install app
                  </MenuItem>
                ) : null}
                {iosHint ? (
                  <p className="field-label px-1 pt-1.5">On this device: Share, then Add to Home Screen.</p>
                ) : null}
              </>
            )}
          </Dropdown>
          {collapsed && !mobile ? null : (
            <IconButton label="Sign out" icon={LogOut} size="sm" onClick={signOut} />
          )}
        </div>
      </div>
    </aside>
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
  const sheetRef = useRef(null)
  /* The sheet's drag is driven from its handle rather than listened for on the
     panel, so the controls handed to Framer and the one that starts them are
     declared together. */
  const sheetDrag = useDragControls()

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

  /* Focus goes into the sheet and comes back to whatever opened it, so the
     control that summoned it is where a keyboard lands when it closes. */
  useEffect(() => {
    if (!mobileMenu) return undefined
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null
    sheetRef.current?.focus?.()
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
      <div className="app-frame relative z-10">
        <div className="shell flex h-full overflow-hidden">
          {/* Tablet and up: the sidebar is a flex child of a box that does not
              scroll, which is what keeps it stationary — a full-height column,
              the mark pinned at the top, the account pinned at the bottom, and
              only the navigation between them scrolling when it runs out of room. */}
          <div className="hidden md:flex h-full min-h-0">
            <Sidebar role={role} collapsed={collapsed} onToggle={toggleRail} />
          </div>

          <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
            {/* The scroller is deliberately *not* keyed on the pathname. Keying it
                rebuilt the whole `<main>` on every navigation, which threw away
                its scroll position, remounted every child and restarted every
                entrance animation — the layout jump a transition exists to
                remove. `PageTransition` inside it now owns the page's arrival,
                and it owns the one thing the key used to buy: putting the new
                page back at the top. */}
            <main
              ref={shellRef}
              className="app-main scroll flex-1 min-w-0 min-h-0 px-4 sm:px-5 lg:px-6 pt-4 pb-[calc(var(--nav-bar-h)+24px)] md:pb-6 overflow-y-auto"
            >
              {/* One pool of brand light, for a pointer that can hover and a
                  reader who has not asked for less motion. It sits here — inside
                  the scroller, outside the page — for two reasons. The shell
                  paints an opaque canvas, so a light mounted beside the frame
                  would be behind it and never seen; and it has to be a sibling of
                  the page rather than a child of it, so it survives navigation and
                  is never remounted, and so it is never inside the transformed
                  wrapper a fixed position would otherwise be measured against. */}
              <AmbientGlow />

              {/* Page-level actions (the reference draws them top-right of the
                  header). Rendered in the flow so the shell stays topbar-free. */}
              {actions ? <div className="flex flex-wrap justify-end gap-2 mb-3">{actions}</div> : null}
              {children ?? <Outlet />}
            </main>
          </div>
        </div>
      </div>

      {/* Below `md` the same sidebar rises as a sheet over a frosted scrim,
          opened from the bar's More. It is the sidebar, not a second copy of it —
          and it sits outside the frame on purpose: the frame is a z-10 stacking
          context, so a dialog rendered inside it would paint *under* the fixed
          bottom bar (z-45) that summoned it. */}
      <AnimatePresence>
        {mobileMenu ? (
          <motion.div key="nav-sheet" className="fixed inset-0 z-[60] md:hidden">
            <motion.div className="scrim" onClick={() => setMobileMenu(false)} aria-hidden {...SCRIM} />
            <motion.div
              ref={sheetRef}
              className="nav-sheet"
              role="dialog"
              aria-modal="true"
              aria-labelledby="nav-sheet-title"
              tabIndex={-1}
              {...SHEET_UP}
              {...SHEET_DRAG}
              dragControls={sheetDrag}
              onDragEnd={(_, info) => {
                /* Either a deliberate pull or a flick dismisses; anything less
                   springs home, so a fumbled grip is not a closed menu. */
                if (info.offset.y > SHEET_DISMISS.distance || info.velocity.y > SHEET_DISMISS.velocity) {
                  setMobileMenu(false)
                }
              }}
              /* Out is quicker than in, and it is a tween rather than the spring
                 it arrived with: a reader who has chosen a destination is
                 already looking at the page it leads to, and a sheet that is
                 still settling behind them feels like it is lagging. */
              exit={{ y: '100%', transition: tween(0.2, EASE_SOFT) }}
            >
              {/* The handle owns the drag. Nothing else on the sheet does, so
                  every destination stays tappable and the list stays scrollable. */}
              <div className="sheet-grab" onPointerDown={(e) => sheetDrag.start(e)} aria-hidden />
              <h2 id="nav-sheet-title" className="sr-only">
                All sections
              </h2>
              <Sidebar role={role} mobile onNavigate={() => setMobileMenu(false)} />
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <MobileNav role={role} />

      {palette ? <CommandPalette onClose={() => setPalette(false)} /> : null}
    </ShellCtx.Provider>
  )
}
