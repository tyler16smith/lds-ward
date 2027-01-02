import {
  BellRing,
  Cake,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarSync,
  Church,
  ClipboardList,
  ClipboardPen,
  DoorOpen,
  HandHeart,
  HeartHandshake,
  House,
  Image,
  Inbox,
  KeyRound,
  Lock,
  Megaphone,
  MessageSquare,
  MessageSquareLock,
  Send,
  Settings,
  ShieldAlert,
  Smile,
  Sparkles,
  Users,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import { can, type Permission, type Role } from '../../shared/permissions.ts'

export type NavItem = {
  to: string
  label: string
  icon: LucideIcon
  /** Pages reached from this one. The menu highlights this item on them too. */
  also?: string[]
  /** A text color for the icon, like "text-pine". */
  color?: string
}
export type NavGroup = { title?: string; items: NavItem[] }

export function isCurrent({ to, also = [] }: NavItem, pathname: string) {
  return pathname === to || also.includes(pathname)
}

/** The member menu. Phones show the first group in the bottom bar and the rest under More. */
export const memberMenu: NavGroup[] = [
  {
    items: [
      { to: '/', label: 'Home', icon: House },
      { to: '/calendar', label: 'Calendar', icon: CalendarDays },
      { to: '/sunday', label: 'Sunday', icon: Church, also: ['/musical', '/prayer'] },
      { to: '/appt', label: 'Appointments', icon: CalendarCheck, also: ['/appt/change'] },
    ],
  },
  {
    title: 'Get involved',
    items: [
      {
        to: '/activities',
        label: 'Activities',
        icon: Sparkles,
        also: ['/rsvp', '/datenight', '/rideshare', '/photos'],
      },
      { to: '/hegroups', label: 'Home evening', icon: UsersRound },
      { to: '/callings', label: 'Ward leaders', icon: HeartHandshake },
      { to: '/welcome', label: 'New here?', icon: DoorOpen, also: ['/survey', '/texts'] },
    ],
  },
]

/** Each part of the portal. PortalPage has a screen for every one. */
export type PortalSlug =
  | 'accounts'
  | 'announcements'
  | 'appointments'
  | 'calendar'
  | 'hegroups'
  | 'leaders'
  | 'members'
  | 'messages'
  | 'my-alerts'
  | 'my-calendar'
  | 'outreach'
  | 'password'
  | 'photos'
  | 'prayers'
  | 'review'
  | 'sacrament'
  | 'schedules'
  | 'settings'
  | 'signups'
  | 'survey'
  | 'text-safety'
  | 'text-wards'

/**
 * `needs` lists who sees it: any one of these is enough. The server checks again on every request.
 * `texting` is for pages that only make sense in a ward that can text.
 */
type LeaderItem = NavItem & { needs?: Permission[]; texting?: boolean }

const portal = (slug: PortalSlug, label: string, icon: LucideIcon, ...needs: Permission[]): LeaderItem => ({
  to: `/portal/${slug}`,
  label,
  icon,
  needs: needs.length > 0 ? needs : undefined,
})

const leaderGroups: { title?: string; items: LeaderItem[] }[] = [
  {
    items: [
      portal('review', 'To review', Inbox, 'members', 'photos'),
      { ...portal('messages', 'Messages', MessageSquare, 'messages'), texting: true },
      { ...portal('outreach', 'Text a list', Send, 'messages'), texting: true },
    ],
  },
  {
    title: 'Publish',
    items: [
      portal('calendar', 'Calendar', CalendarDays, 'events'),
      portal('announcements', 'Announcements', Megaphone, 'announcements'),
      portal('sacrament', 'Sunday programs', Church, 'sacrament'),
      portal('photos', 'Photos', Image, 'photos'),
    ],
  },
  {
    title: 'People',
    items: [
      portal('appointments', 'Appointments', CalendarCheck, 'appointments'),
      portal('schedules', 'Schedules', CalendarClock, 'schedules'),
      portal('members', 'Members', Users, 'members'),
      portal('signups', 'Signups', ClipboardList, 'signups'),
      portal('hegroups', 'Home evening', UsersRound, 'members'),
      portal('prayers', 'Prayer list', HandHeart, 'prayers'),
      portal('leaders', 'Leaders and callings', HeartHandshake, 'leaders'),
      { to: '/birthdays', label: 'Birthdays', icon: Cake, needs: ['members'] },
      { to: '/flashcards', label: 'Name That Face', icon: Smile, needs: ['members'] },
    ],
  },
  {
    title: 'Settings',
    items: [
      portal('settings', 'Site settings', Settings, 'settings'),
      portal('survey', 'Ward survey', ClipboardPen, 'settings'),
      portal('text-wards', 'Wards that text', MessageSquareLock, 'text_wards'),
      portal('text-safety', 'Texting safety', ShieldAlert, 'text_wards'),
      portal('accounts', 'Portal accounts', KeyRound, 'accounts'),
      { ...portal('my-alerts', 'Your text alerts', BellRing, 'messages'), texting: true },
      portal('my-calendar', 'Your calendar', CalendarSync, 'appointments'),
      portal('password', 'Your password', Lock),
    ],
  },
]

/** The leader menu, with only what this person may open. */
export function leaderMenu({ role, texting }: { role: Role; texting: boolean }): NavGroup[] {
  return leaderGroups
    .map(({ title, items }) => ({
      title,
      items: items.filter(
        (item) =>
          (texting || !item.texting) &&
          // They only ever sign in with Google.
          !(role === 'site_owner' && item.to === '/portal/password') &&
          (!item.needs || item.needs.some((permission) => can(role, permission))),
      ),
    }))
    .filter((group) => group.items.length > 0)
}

/** Pages that show the leader menu to someone who is signed in. */
export function isLeaderPage(pathname: string) {
  return /^\/(portal|birthdays|flashcards)(\/|$)/.test(pathname)
}
