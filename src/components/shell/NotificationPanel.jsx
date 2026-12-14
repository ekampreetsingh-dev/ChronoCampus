import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, CheckCheck, Inbox, MailOpen, Trash2 } from 'lucide-react'
import { db } from '../../lib/supabase'
import { useApp } from '../../context/AppContext'
import { pitchStore } from '../../lib/pitchStore'
import { minutesOfDay, occurrenceOf, slotWindow } from '../../lib/schoolClock'
import { formatDateTimeInZone, formatKey, formatTimeInZone, zoneLabel } from '../../lib/schoolTime'
import { Avatar, Button, Chip, EmptyState, IconButton, Skeleton, Tabs } from '../ui/primitives'
import { Stagger, StaggerItem } from '../ui/motion'

const KIND_TONE = {
  timetable: 'brand',
  substitution: 'warning',
  homework: 'accent',
  group: 'sage',
  enrollment: 'info',
  approval: 'success',
  system: 'neutral',
  absence: 'danger',
  calendar: 'violet',
}

const KIND_LABEL = {
  timetable: 'Timetable',
  substitution: 'Cover',
  homework: 'Homework',
  group: 'Group',
  enrollment: 'Enrollment',
  approval: 'Approval',
  system: 'System',
  absence: 'Staff availability',
  calendar: 'Calendar',
}

const TABS = [
  { id: 'all', label: 'Inbox', icon: Inbox },
  { id: 'unread', label: 'Unread' },
  { id: 'read', label: 'Read' },
]

export function useNotifications(role, { enabled = true } = {}) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    if (!role) return
    setLoading(true)
    try {
      setItems(await db.listNotifications(role, { limit: 60, tab: 'all' }))
    } finally {
      setLoading(false)
    }
  }, [role])

  useEffect(() => {
    if (!enabled) return undefined
    load()
  }, [load, enabled])

  useEffect(() => {
    if (!enabled) return undefined
    return pitchStore.subscribe(load)
  }, [load, enabled])

  const unread = useMemo(() => items.filter((n) => !n.read).length, [items])
  return { items, unread, loading, reload: load }
}

/**
 * What a cover notice is worth now. A substitution notice used to read the same
 * whether the period was still ahead or had been taught three hours ago, so the
 * panel promised cover that had already happened. The status is derived from the
 * record the notice carries (its day, period and class) against the school clock
 * — never from the wording of the title.
 */
export function coverTag(n, { now, todayKey }) {
  if (n.kind !== 'substitution') return null
  const day = n.payload?.day
  const period = n.payload?.period
  if (!day || period === undefined || period === null) return null
  const w = slotWindow({ class_section: n.payload?.class_section, period })
  if (String(n.payload?.status || '').toLowerCase() === 'cancelled') {
    return { label: 'Cover released', tone: 'neutral', title: 'The office took this cover back.' }
  }
  const occ = occurrenceOf(day, todayKey)
  if (occ.when === 'earlier') return { label: `Covered · ${day.slice(0, 3)} ${w.label}`, tone: 'success', title: `This cover fell on ${formatKey(occ.dateKey)}, earlier this week.` }
  if (occ.when === 'later') return { label: `Upcoming · ${day.slice(0, 3)} ${w.label}`, tone: 'warning', title: `Still to come on ${day} ${formatKey(occ.dateKey)} at ${w.start || '—'}.` }
  const mins = minutesOfDay(now)
  if (w.startMinutes === null) return { label: `Cover · ${day.slice(0, 3)} ${w.label}`, tone: 'warning', title: `${day} ${w.label} — this class has no such bell on its schedule.` }
  if (mins >= w.endMinutes) return { label: `Covered today · ${w.label}`, tone: 'success', title: `The bell ended at ${w.end}.` }
  if (mins >= w.startMinutes) return { label: `Running now · ${w.label}`, tone: 'accent', title: `${w.time} — this period is on right now.` }
  return { label: `Upcoming today · ${w.label} at ${w.start}`, tone: 'warning', title: `Starts at ${w.start} and ends at ${w.end}.` }
}

/**
 * Floating glass notification panel — inbox, unread and read filters,
 * per-item read, mark-all, and a jump to the record the notice came from.
 *
 * Every timestamp is read in the school's timezone: a notice written at 23:40 IST
 * belongs to that school day for the office and for a teacher travelling, and the
 * relative label is kept beside the absolute one so "2h ago" can always be
 * checked against a real clock time.
 */
export default function NotificationPanel({ role, onClose, onCountChange }) {
  const navigate = useNavigate()
  const { now, todayKey, settings, pushToast } = useApp()
  const { items, unread, loading, reload } = useNotifications(role)
  const [tab, setTab] = useState('all')
  const [busy, setBusy] = useState(null)
  const box = useRef(null)
  const tz = settings?.timezone || 'Asia/Kolkata'

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.()
    const onDown = (e) => {
      if (box.current && !box.current.contains(e.target)) onClose?.()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [onClose])

  const shown = useMemo(
    () => (tab === 'unread' ? items.filter((n) => !n.read) : tab === 'read' ? items.filter((n) => n.read) : items),
    [items, tab],
  )

  const counts = useMemo(
    () => ({ all: items.length, unread, read: items.length - unread }),
    [items.length, unread],
  )

  /** One wrapper so a refused write is reported instead of silently doing nothing. */
  const run = async (id, fn, failTitle) => {
    setBusy(id)
    try {
      await fn()
      await reload()
      onCountChange?.()
    } catch (err) {
      pushToast?.({ tone: 'error', title: failTitle, message: err?.message || 'The school refused that change.' })
    } finally {
      setBusy(null)
    }
  }

  const open = async (n) => {
    if (!n.read) await run(n.id, () => db.markNotification(n.id, true), 'Could not mark that as read')
    if (n.link) {
      onClose?.()
      navigate(n.link)
    } else {
      pushToast?.({
        tone: 'info',
        title: 'Nothing to open',
        message: 'This notice records an event; it does not point at a single record.',
      })
    }
  }

  return (
    <div
      ref={box}
      role="dialog"
      aria-label="Notifications"
      className="pop absolute right-0 top-[calc(100%+10px)] z-50 w-[min(420px,calc(100vw-24px))] overflow-hidden"
    >
      <header className="flex items-center justify-between gap-3 px-4 pt-4 pb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Bell size={17} className="text-[color:var(--color-brand-strong)] shrink-0" aria-hidden />
          <h2 className="display text-md font-bold truncate">Notification</h2>
          <span className="meta shrink-0 hidden sm:inline" title={`Every time below is read in ${tz}`}>
            · {zoneLabel(tz)}
          </span>
        </div>
        <Button
          variant="ghost"
          size="sm"
          icon={CheckCheck}
          onClick={() => run('all', () => db.markAllNotifications(role), 'Could not mark those as read')}
          disabled={!unread || busy === 'all'}
          title={unread ? `Mark your ${unread} unread notice${unread === 1 ? '' : 's'} as read — notices addressed to other people are left alone` : 'Nothing unread'}
        >
          Mark all as read
        </Button>
      </header>

      <div className="px-4">
        <Tabs
          label="Notification filters"
          value={tab}
          onChange={setTab}
          items={TABS.map((t) => ({ ...t, count: counts[t.id], tone: t.id === 'unread' ? 'danger' : 'neutral' }))}
        />
      </div>

      <div className="scroll max-h-[min(460px,60vh)] overflow-y-auto px-3 py-3">
        {loading ? (
          <div className="space-y-2.5" aria-hidden>
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-16 rounded-sm" />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <EmptyState
            icon={tab === 'unread' ? MailOpen : Bell}
            title={tab === 'unread' ? 'Nothing unread' : tab === 'read' ? 'Nothing read yet' : 'No notifications'}
            hint={
              tab === 'all'
                ? 'Notices appear here when a timetable, group or enrollment changes, and when the office assigns you cover.'
                : 'This filter has no entries right now.'
            }
            className="py-8"
          />
        ) : (
          /* The panel drops from a bell, so its rows arrive after it — one after
             another, on the schedule the rest of the app uses. `as` keeps it a
             list: a stagger that could only be a div would have traded the
             semantics for the animation. */
          <Stagger as="ul" className="space-y-1.5 list-none m-0 p-0">
            {shown.map((n) => {
              const tag = coverTag(n, { now, todayKey })
              return (
                <StaggerItem as="li" key={n.id}>
                  <div
                    data-tone={KIND_TONE[n.kind] || 'neutral'}
                    className={`group flex gap-3 rounded-sm border p-3 transition-colors ${
                      n.read ? 'border-transparent' : 'border-[color:var(--tone-line)] bg-[color:var(--tone-soft)]'
                    } hover:bg-[color:var(--hovered)]`}
                  >
                    {/* The avatar reads the kind as a person would: "Cover", not
                        the raw `substitution` key the record stores. */}
                    <Avatar name={KIND_LABEL[n.kind] || n.kind || 'System'} size="sm" className="mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="meta uppercase tracking-[0.07em]" style={{ color: 'var(--tone-ink)' }}>
                          {KIND_LABEL[n.kind] || n.kind || 'system'}
                        </span>
                        <span className="meta">·</span>
                        <time
                          className="meta"
                          dateTime={n.at || undefined}
                          title={n.at ? formatDateTimeInZone(n.at, tz) : 'This notice carries no timestamp'}
                        >
                          {n.when}
                          {n.at ? ` · ${formatKey(n.at.slice(0, 10))} ${formatTimeInZone(n.at, tz)}` : ''}
                        </time>
                        {!n.read ? <span className="dot" aria-label="Unread" /> : null}
                      </div>
                      <button
                        type="button"
                        className="block text-left w-full mt-1 bg-transparent border-0 p-0 cursor-pointer"
                        onClick={() => open(n)}
                        title={n.link ? 'Open the record this notice is about' : 'This notice does not point at a record'}
                      >
                        <span className="block text-sm font-bold t1 leading-snug">{n.title}</span>
                        {n.body ? <span className="block text-xs t2 mt-1 line-clamp-3">{n.body}</span> : null}
                        {tag ? (
                          <span className="block mt-1.5">
                            <Chip tone={tag.tone} title={tag.title}>
                              {tag.label}
                            </Chip>
                          </span>
                        ) : null}
                        <span className="block text-2xs font-bold mt-1.5" style={{ color: 'var(--tone-ink)' }}>
                          {n.link ? 'Open record →' : 'No record to open'}
                        </span>
                      </button>
                    </div>
                    <div className="flex flex-col items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      {!n.read ? (
                        <IconButton
                          label="Mark as read"
                          icon={MailOpen}
                          size="sm"
                          disabled={busy === n.id}
                          onClick={() => run(n.id, () => db.markNotification(n.id, true), 'Could not mark that as read')}
                        />
                      ) : null}
                      <IconButton
                        label="Delete notification"
                        icon={Trash2}
                        size="sm"
                        disabled={busy === n.id}
                        onClick={() => run(n.id, () => db.deleteNotification(n.id), 'Could not delete that notice')}
                      />
                    </div>
                  </div>
                </StaggerItem>
              )
            })}
          </Stagger>
        )}
      </div>

      <footer className="px-4 py-2.5 border-t border-[color:var(--color-line-soft)] meta flex items-center gap-2 flex-wrap">
        <span>
          {items.length} addressed to you · {unread} unread
        </span>
        <span className="ml-auto" title={`Timestamps are read in ${tz}, the school's own timezone`}>
          Times in {zoneLabel(tz)}
        </span>
      </footer>
    </div>
  )
}
