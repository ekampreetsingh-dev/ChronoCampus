import {
  BarChart3,
  Bell,
  BookOpen,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  ClipboardList,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  LayoutGrid,
  Layers,
  Network,
  NotebookPen,
  Printer,
  ScrollText,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Table2,
  User,
  Users,
} from 'lucide-react'

/**
 * One source of truth for navigation. Every entry points at a route that
 * actually renders — nothing is listed that has no page behind it.
 *
 * An administrator has seventeen destinations plus a community page, so theirs
 * are organised into four compact, labelled shelves that stay visible together. The
 * categories are *organisation*, not permission: every administrator reaches
 * every destination, and what a role may do is decided by the backend that
 * signed them in, never by which links a sidebar happens to be showing. Hiding
 * a link is not security, and nothing here is.
 */

export const ADMIN_CATEGORIES = [
  {
    id: 'operations',
    label: 'Academic Operations',
    icon: CalendarDays,
    items: [
      { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/admin/notifications', label: 'Notifications', icon: Bell },
      { to: '/admin/timetable', label: 'Master Timetable', icon: LayoutGrid },
      { to: '/admin/substitutes', label: 'Substitute Desk', icon: ClipboardList },
      { to: '/admin/workload', label: 'Workload Analytics', icon: BarChart3 },
      { to: '/admin/reports', label: 'Reports & Printing', icon: Printer },
    ],
  },
  {
    id: 'people',
    label: 'People',
    icon: Users,
    items: [
      { to: '/admin/staff', label: 'Administrators', icon: ShieldCheck },
      { to: '/admin/teachers', label: 'Teachers', icon: Users },
      { to: '/admin/students', label: 'Students', icon: GraduationCap },
    ],
  },
  {
    id: 'structure',
    label: 'Structure',
    icon: Network,
    items: [
      { to: '/admin/sections', label: 'Classes & Sections', icon: Layers },
      { to: '/admin/subjects', label: 'Subjects', icon: BookOpen },
      { to: '/admin/calendar', label: 'Academic Calendar', icon: CalendarDays },
      { to: '/admin/sessions', label: 'Academic Sessions', icon: CalendarRange },
      { to: '/admin/codes', label: 'Class Access Codes', icon: KeyRound },
    ],
  },
  {
    id: 'configuration',
    label: 'Configuration',
    icon: SlidersHorizontal,
    items: [
      { to: '/admin/schedules', label: 'Bell Timings', icon: CalendarClock },
      { to: '/admin/activity', label: 'Activity Log', icon: ScrollText },
      { to: '/admin/settings', label: 'School Settings', icon: Settings },
    ],
  },
]

/** One destination belongs to no category, and is therefore in all of them: a
    class group holds people, notices and academic content at once, so filing it
    under any one of the four would be a lie about what it is. It sits below the
    category's own links, always reachable, whatever the switcher says. */
export const ADMIN_SHARED = [{ to: '/admin/groups', label: 'Class Groups', icon: Users }]

/** The category that owns a path, or null when the path belongs to none. The
    route decides which category is open; the remembered choice only fills in
    where the route has no opinion. */
export const categoryForPath = (pathname) =>
  ADMIN_CATEGORIES.find((c) =>
    c.items.some((it) => (it.end ? it.to === pathname : pathname === it.to || pathname.startsWith(`${it.to}/`))),
  ) || null

export const NAV = {
  /* Derived from the categories rather than written beside them: two lists of
     the same seventeen destinations would drift, and a drift here is a
     destination the rail cannot reach. */
  admin: [
    ...ADMIN_CATEGORIES.slice(0, 2).map(({ label, items }) => ({ group: label, items })),
    { group: 'ChronoConnect', items: ADMIN_SHARED },
    ...ADMIN_CATEGORIES.slice(2).map(({ label, items }) => ({ group: label, items })),
  ],

  teacher: [
    {
      group: 'My week',
      items: [
        { to: '/teacher', label: 'Overview', icon: LayoutDashboard, end: true },
        { to: '/teacher/notifications', label: 'Notifications', icon: Bell },
        { to: '/teacher/timetable', label: 'My Timetable', icon: Table2 },
        { to: '/teacher/homework', label: 'Homework & Notes', icon: NotebookPen },
        { to: '/teacher/substitutions', label: 'Substitutions', icon: CalendarClock },
      ],
    },
    {
      group: 'ChronoConnect',
      items: [{ to: '/teacher/groups', label: 'My Class Groups', icon: Users }],
    },
    {
      group: 'Account',
      items: [{ to: '/teacher/profile', label: 'Profile', icon: User }],
    },
  ],

  student: [
    {
      group: 'My studies',
      items: [
        { to: '/student', label: 'Overview', icon: LayoutDashboard, end: true },
        { to: '/student/notifications', label: 'Notifications', icon: Bell },
        { to: '/student/timetable', label: 'My Timetable', icon: Table2 },
        { to: '/student/homework', label: 'Homework', icon: NotebookPen },
        { to: '/student/academic', label: 'Academic Record', icon: ShieldCheck },
      ],
    },
    {
      group: 'ChronoConnect',
      items: [{ to: '/student/groups', label: 'My Class Group', icon: Users }],
    },
    {
      group: 'Account',
      items: [{ to: '/student/profile', label: 'Profile', icon: User }],
    },
  ],
}

export const findCrumb = (role, pathname) => {
  const flat = []
  for (const g of NAV[role] || []) for (const it of g.items) flat.push({ ...it, group: g.group })
  const exact = flat.find((i) => (i.end ? i.to === pathname : pathname === i.to || pathname.startsWith(`${i.to}/`)))
  return exact || flat[0]
}
