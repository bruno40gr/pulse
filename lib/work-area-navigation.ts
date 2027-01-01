import { bandWorkspaceEnabled } from './band-feature'

export type NavigationAccess = {
  roleKey?: string
  canAccessDesignSystem?: boolean
  canManageIntegrations?: boolean
  canManageBrand?: boolean
  canManageRoles?: boolean
  canReadReporting?: boolean
}

export type WorkAreaId = 'operations' | 'onboarding' | 'funding' | 'website' | 'settings'
export type NavigationLink = { href: string; label: string; /** A parent links to its first child; the caret reveals the rest. */ children?: { href: string; label: string }[]; /** Purpose groups keep a workspace ordered the same way for every role. */ group?: string }
export type WorkArea = { id: WorkAreaId; label: string; description: string; links: NavigationLink[] }

export const websiteStudioHref = '/dashboard/website-content/studio'
export const websiteViews = [
  { slug: 'studio', kind: 'design', label: 'Studio', singular: 'design' },
  { slug: 'events', kind: 'event', label: 'Event highlights', singular: 'event' },
  { slug: 'deadlines', kind: 'deadline', label: 'Deadlines', singular: 'deadline' },
  { slug: 'announcements', kind: 'announcement', label: 'Announcements', singular: 'announcement' },
  { slug: 'articles', kind: 'article', label: 'Articles', singular: 'article' },
] as const
export type WebsiteViewKind = typeof websiteViews[number]['kind']

export function canUseAgent(access: NavigationAccess) {
  if (process.env.NEXT_PUBLIC_ODEON_AGENT === 'pilot') return access.roleKey === 'owner'
  return access.roleKey === 'owner' || (access.roleKey === 'admin' && access.canReadReporting === true)
}

export function workAreasForAccess(access: NavigationAccess): WorkArea[] {
  return [
    { id: 'operations', label: 'Operations', description: 'Run your day-to-day work', links: [
      ...((process.env.NEXT_PUBLIC_ODEON_AGENT === '1' || process.env.NEXT_PUBLIC_ODEON_AGENT === 'pilot') && canUseAgent(access)
        ? [{ group: 'Daily work', href: '/dashboard/agent', label: 'Agent' }] : []),
      // Daily work first: what everyone opens before anything else.
      { group: 'Daily work', href: '/dashboard/teacher', label: 'My day' },
      { group: 'Daily work', href: '/dashboard/notes', label: 'Notes' },
      { group: 'Daily work', href: '/dashboard/calendar', label: 'Calendar', children: [
        { href: '/dashboard/calendar', label: 'Academy Calendar' },
        { href: '/dashboard/admin-duties', label: 'Administrative Calendar' },
      ] },
      { group: 'Daily work', href: '/dashboard/inbox', label: 'Communications', children: [
        { href: '/dashboard/inbox?channel=sms', label: 'SMS' },
        { href: '/dashboard/inbox?channel=email', label: 'Emails' },
        { href: '/dashboard/history', label: 'Campaigns' },
      ] },
      // School operations: the records the school runs on.
      { group: 'School operations', href: '/dashboard/contacts', label: 'Contacts', children: [
        { href: '/dashboard/contacts', label: 'Members' },
        { href: '/dashboard/leads', label: 'Prospects' },
      ] },
      // Enrolments and the bookings they create; everyone signed in reaches it.
      { group: 'School operations', href: '/dashboard/enrollment', label: 'Enrolments & bookings' },
      { group: 'School operations', href: '/dashboard/events', label: 'Events' },
      ...(bandWorkspaceEnabled() ? [{ group: 'School operations', href: '/dashboard/bands', label: 'BandOS' }] : []),
      // Management: for the people who run the school, kept last.
      { group: 'Management', href: '/dashboard/staff', label: 'Teachers & staff' },
      ...(access.canReadReporting || access.roleKey === 'owner' ? [{
        group: 'Management',
        href: '/dashboard/reporting/payments',
        label: 'Reporting',
        children: [
          { href: '/dashboard/reporting/payments', label: 'Payments' },
          { href: '/dashboard/reporting/income', label: 'Income' },
          { href: '/dashboard/reporting/makeups', label: 'Makeups' },
          { href: '/dashboard/reporting/payroll', label: 'Staff hours' },
        ],
      }] : []),
      { group: 'Management', href: '/dashboard', label: 'Insights' },
    ] },
    { id: 'onboarding', label: 'School onboarding', description: 'Set up your school', links: [
      { href: '/school-setup', label: 'School onboarding' },
    ] },
    { id: 'funding', label: 'Funding', description: 'Manage funded students and programs', links: [
      { href: '/dashboard/funding/students', label: 'Funded students' },
      { href: '/dashboard/funding/programs', label: 'Funding programs' },
    ] },
    { id: 'website', label: 'Content & Creative', description: 'Create, publish and keep the school on brand', links: [
      // Creation: where the work starts.
      ...(access.canAccessDesignSystem ? [{ group: 'Creation', href: websiteStudioHref, label: 'Studio', children: [
        { href: `${websiteStudioHref}/image`, label: 'Image Editor' },
        { href: `${websiteStudioHref}/video`, label: 'Video Editor' },
      ] }] : []),
      { group: 'Creation', href: '/dashboard/website-content', label: 'All content' },
      // Publishing: what goes out to the public.
      ...websiteViews.filter(view => view.kind !== 'design').map(view => ({ group: 'Publishing', href: `/dashboard/website-content/${view.slug}`, label: view.label })),
      { group: 'Publishing', href: '/dashboard/community', label: 'Community posts' },
      // Creative resources: the school's identity and the media that carries it.
      ...(access.canManageBrand ? [
        { group: 'Creative resources', href: '/dashboard/content/brand', label: 'Brand' },
        { group: 'Creative resources', href: '/dashboard/content/assets', label: 'Asset library' },
      ] : []),
    ] },
  ]
}

export function settingsLinks(access: NavigationAccess): NavigationLink[] {
  return [
    { href: '/dashboard/settings', label: 'Account settings' },
    ...(access.canManageIntegrations ? [{ href: '/dashboard/settings/integrations', label: 'Integrations' }] : []),
    ...(access.canManageRoles ? [{ href: '/dashboard/settings/roles', label: 'Roles & permissions' }] : []),
    ...(access.canManageRoles ? [{ href: '/dashboard/settings/data', label: 'Data management' }] : []),
  ]
}

export function workAreaForPath(pathname: string): WorkAreaId {
  if (pathname === '/school-setup') return 'onboarding'
  if (pathname === '/dashboard/settings' || pathname.startsWith('/dashboard/settings/')) return 'settings'
  if (pathname.startsWith('/dashboard/funding/') || pathname === '/dashboard/funded-cases') return 'funding'
  if (pathname === '/dashboard/community' || pathname.startsWith('/dashboard/community/') || pathname === '/dashboard/website-content' || pathname.startsWith('/dashboard/website-content/') || pathname === '/dashboard/content' || pathname.startsWith('/dashboard/content/')) return 'website'
  return 'operations'
}

export function activeNavigationLink(href: string, pathname: string) {
  if (href === '/dashboard' || href === '/dashboard/settings' || href === '/dashboard/website-content') return pathname === href
  return pathname === href || pathname.startsWith(`${href}/`)
}

/** A group is active when any of its children is the page in view, so the parent stays highlighted. */
export function activeNavigationGroup(link: NavigationLink, pathname: string) {
  return activeNavigationLink(link.href, pathname) || (link.children || []).some(child => activeNavigationLink(child.href.split('?')[0], pathname))
}

/** Memory is scoped by tenant and only points at currently authorized destinations. */
export function rememberedAreaHref(area: WorkArea, saved: string | null) {
  return area.links.some(link => link.href === saved) ? saved! : area.links[0].href
}