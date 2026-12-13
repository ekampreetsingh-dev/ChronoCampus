import { useMemo, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { BellOff, BookOpenText, CalendarClock, CheckCheck, Megaphone, Trash2, Users } from 'lucide-react'
import { Button, Card, CardHead, Chip, EmptyState, IconButton, Tabs } from '../components/ui/primitives'
import { coverTag, useNotifications } from '../components/shell/NotificationPanel'
import { useApp } from '../context/AppContext'
import { db } from '../lib/supabase'
import { dateKeyOf, formatDateTimeInZone, formatKey, formatTimeInZone, relativeLabel, zoneLabel } from '../lib/schoolTime'

const KIND = {
  substitution: { icon: CalendarClock, tone: 'warning', label: 'Cover' },
  absence: { icon: CalendarClock, tone: 'warning', label: 'Register' },
  enrollment: { icon: Users, tone: 'info', label: 'Enrolment' },
  homework: { icon: BookOpenText, tone: 'brand', label: 'Homework' },
  announcement: { icon: Megaphone, tone: 'accent', label: 'Announcement' },
}

/**
 * The notice feed as a page. The reference draws notifications as a rail entry
 * with a badge, not a bell in a bar; the rail and this page read the same
 * `useNotifications` hook, so a count and a row can never disagree, and marking
 * read here clears the rail badge on the same store write.
 */
export default function NotificationsPage({ role }) {
  const { settings, now } = useApp()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { items, unread, loading, reload } = useNotifications(role)
  const [tab, setTab] = useState('all')
  const [busy, setBusy] = useState(false)
  const tz = settings?.timezone || 'Asia/Kolkata'
  const todayKey = dateKeyOf(now)
  const title = pathname.startsWith('/admin') ? 'School notifications' : pathname.startsWith('/teacher') ? 'Your notifications' : 'Notices for you'

  const rows = useMemo(() => {
    const sorted = [...items].sort((a, b) => (a.at < b.at ? 1 : -1))
    if (tab === 'unread') return sorted.filter((n) => !n.read)
    if (tab === 'read') return sorted.filter((n) => n.read)
    return sorted
  }, [items, tab])

  const counts = useMemo(
    () => ({
      all: items.length,
      unread: items.filter((n) => !n.read).length,
      read: items.filter((n) => n.read).length,
    }),
    [items],
  )

  const markAllRead = async () => {
    setBusy(true)
    try {
      await db.markAllNotifications(role)
      reload()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="display text-lg sm:text-xl font-extrabold t1 leading-tight">{title}</h1>
          <p className="text-sm t3 mt-1" title={`Every time below is read in ${tz}`}>
            {items.length} addressed to you · {unread} unread · newest first · Times in {zoneLabel(tz)}
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          icon={CheckCheck}
          onClick={markAllRead}
          disabled={!unread || busy}
          title={unread ? `Mark your ${unread} unread notice${unread === 1 ? '' : 's'} as read — notices addressed to other people are left alone` : 'Nothing unread'}
        >
          Mark all as read
        </Button>
      </div>

      <Card>
        <CardHead
          title="Inbox"
          sub={`Everything the school sent to you · times in ${zoneLabel(tz)}`}
          icon={Megaphone}
          right={<Chip tone={unread ? 'brand' : 'neutral'} dot>{unread} unread</Chip>}
        />
        <div className="px-4 pb-4">
          <Tabs
            label="Notification filters"
            value={tab}
            onChange={setTab}
            items={[
              { id: 'all', label: 'Inbox', count: counts.all },
              { id: 'unread', label: 'Unread', count: counts.unread, tone: counts.unread ? 'danger' : 'neutral' },
              { id: 'read', label: 'Read', count: counts.read },
            ]}
          />
          {loading ? (
            <p className="text-sm t3 py-6">Loading your notices…</p>
          ) : rows.length ? (
            <ul className="list-none m-0 p-0 space-y-2 mt-3">
              {rows.map((n) => {
                const k = KIND[String(n.kind || '').toLowerCase()] || KIND.announcement
                const tag = coverTag(n, { now, todayKey })
                const open = () => {
                  if (!n.read) db.markNotification(n.id, true).then(reload)
                  if (n.link) navigate(n.link)
                }
                return (
                  <li key={n.id} className="card-flat px-3.5 py-3 min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <k.icon size={14} className="t3 shrink-0" aria-hidden />
                      {n.link ? (
                        <button type="button" onClick={open} className="text-sm font-bold t1 truncate hover:underline text-left">
                          {n.title} <span className="meta font-normal">Open record →</span>
                        </button>
                      ) : (
                        <p className="text-sm font-bold t1 truncate">{n.title}</p>
                      )}
                      <Chip tone={k.tone}>{k.label}</Chip>
                      {tag ? <Chip tone={tag.tone} title={tag.title}>{tag.label}</Chip> : null}
                      {!n.read ? <Chip tone="brand" dot>unread</Chip> : null}
                      <span className="meta ml-auto shrink-0">
                        {n.at ? <span className="mr-1">· {relativeLabel(n.at)}</span> : null}
                        <time dateTime={n.at || undefined} title={n.at ? formatDateTimeInZone(n.at, tz) : 'This notice carries no timestamp'}>
                          {n.at ? `${formatKey(dateKeyOf(n.at))} ${formatTimeInZone(n.at, tz)}` : '—'}
                        </time>
                      </span>
                    </div>
                    {n.body ? <p className="text-sm t2 mt-1">{n.body}</p> : null}
                    <div className="mt-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={async () => {
                          await db.markNotification(n.id, !n.read)
                          reload()
                        }}
                      >
                        {n.read ? 'Mark unread' : 'Mark read'}
                      </Button>
                      <IconButton
                        label="Delete notification"
                        icon={Trash2}
                        size="sm"
                        onClick={async () => {
                          await db.deleteNotification(n.id)
                          reload()
                        }}
                      />
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : (
            <EmptyState
              icon={BellOff}
              title={tab === 'unread' ? 'Nothing unread' : 'No notifications'}
              hint="Notices appear when a timetable, group or enrolment changes, and when the office assigns you cover."
            />
          )}
        </div>
      </Card>
    </div>
  )
}
