'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Briefcase, Check, ChevronDown, FlaskConical, Globe, GraduationCap, Settings, Wallet } from 'lucide-react'
import { ControlButton } from '@/components/ui/ControlButton'
import { colors } from '@/lib/tokens'
import { getActiveTenantId } from '@/lib/tenant'
import { CONVERSATIONS_HOME_EVENT } from '@/lib/conversation-display'
import { activeNavigationGroup, activeNavigationLink, rememberedAreaHref, settingsLinks, workAreaForPath, workAreasForAccess, type NavigationAccess } from '@/lib/work-area-navigation'
import styles from './WorkAreaNavigation.module.css'

const icons = { operations: Briefcase, beta: FlaskConical, onboarding: GraduationCap, funding: Wallet, website: Globe }

export default function WorkAreaNavigation({ access, leadCount, leadCountError = false, conversationCount, onNavigate, switcherOnly = false, light = false, onBeforeNavigate }: {
  access: NavigationAccess; leadCount: number; leadCountError?: boolean; conversationCount: number; onNavigate: () => void; switcherOnly?: boolean; light?: boolean; onBeforeNavigate?: () => boolean
}) {
  const pathname = usePathname()
  const areaId = workAreaForPath(pathname)
  // A group opens itself when you are inside it, and you can override that per session.
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const areas = workAreasForAccess(access)
  const area = areas.find(item => item.id === areaId) ?? areas.find(item => item.id === 'operations')
  const links = areaId === 'settings' ? settingsLinks(access) : area?.links ?? []
  const [open, setOpen] = useState(false)
  const [remembered, setRemembered] = useState<Record<string, string>>({})
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const Icon = areaId === 'settings' ? Settings : icons[areaId as keyof typeof icons] ?? icons.operations
  // Settings is its own work area, so the switcher has to say so. It used to fall back to
  // Operations, which made the menu read "Operations" while you were in Settings.
  const areaLabel = areaId === 'settings' ? 'Settings' : area?.label || 'Settings'
  const tenant = getActiveTenantId()

  useEffect(() => {
    const next: Record<string, string> = {}
    for (const item of workAreasForAccess(access)) {
      try { next[item.id] = rememberedAreaHref(item, sessionStorage.getItem(`pulse:work-area:${tenant}:${item.id}`)) } catch { next[item.id] = item.links[0].href }
    }
    if (areaId !== 'settings' && workAreasForAccess(access).find(item => item.id === areaId)?.links.some(link => link.href === pathname)) {
      next[areaId] = pathname
      try { sessionStorage.setItem(`pulse:work-area:${tenant}:${areaId}`, pathname) } catch { /* Navigation remains available without storage. */ }
    }
    setRemembered(next)
    setOpen(false)
  }, [pathname, tenant, access, areaId])

  useEffect(() => {
    if (!open) return
    root.current?.querySelector<HTMLElement>('[data-area-option]')?.focus()
    const dismiss = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopImmediatePropagation(); setOpen(false); trigger.current?.focus() } }
    document.addEventListener('pointerdown', dismiss)
    window.addEventListener('keydown', escape, true)
    return () => { document.removeEventListener('pointerdown', dismiss); window.removeEventListener('keydown', escape, true) }
  }, [open])

  return <div className={styles.body} style={{ '--nav-border': colors.border, '--nav-paper': colors.surface, '--nav-secondary': colors.textSecondary, '--nav-focus': colors.teal, '--nav-alert': colors.crimson } as CSSProperties}>
    <div className={styles.switcher} ref={root}>
      <div className={styles.trigger} style={light ? { borderColor: colors.border } : undefined}><ControlButton inverse={!light} kind="row" ref={trigger} aria-expanded={open} aria-controls="work-area-options" onClick={() => setOpen(current => !current)}><span className={styles.title}><Icon size={17} />{areaLabel}</span><ChevronDown size={15} /></ControlButton></div>
      {open && <div className={styles.popover} id="work-area-options" role="group" aria-label="Choose a work area" onKeyDown={event => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const options = Array.from(event.currentTarget.querySelectorAll<HTMLAnchorElement>('[data-area-option]'))
        const index = options.indexOf(document.activeElement as HTMLAnchorElement)
        options[event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length]?.focus()
      }}>{areas.map(item => { const AreaIcon = icons[item.id as keyof typeof icons]; return <Link key={item.id} data-area-option href={rememberedAreaHref(item, remembered[item.id] || null)} onClick={event => { if (onBeforeNavigate && !onBeforeNavigate()) { event.preventDefault(); return }; setOpen(false); onNavigate() }} className={styles.title} style={{ padding: '12px 10px', borderRadius: 6, textDecoration: 'none', color: colors.text, background: item.id === areaId ? colors.surfaceMuted : undefined }}><AreaIcon size={18} /><span className={styles.areaText}><strong>{item.label}</strong><small>{item.description}</small></span>{item.id === areaId && <Check size={16} />}</Link> })}<Link data-area-option href="/dashboard/settings" className={styles.title} style={{ padding: '12px 10px', color: colors.text, textDecoration: 'none' }} onClick={event => { if (onBeforeNavigate && !onBeforeNavigate()) { event.preventDefault(); return }; setOpen(false); onNavigate() }}><Settings size={18} />Settings</Link></div>}
    </div>
    {!switcherOnly && <><nav className={styles.links} aria-label={areaLabel}>{links.flatMap((link, index) => {
      // A hairline separates each purpose group. No heading: the grouping is felt, not read.
      const divider = link.group && link.group !== links[index - 1]?.group && index > 0 ? [<div key={`group:${link.group}`} aria-hidden="true" className={styles.divider} />] : []
      const count = link.href === '/dashboard/leads' ? leadCount : link.href === '/dashboard/inbox' ? conversationCount : 0
      const badge = (hue: string, value: number) => value > 0 && <span className={styles.count} aria-label={`${value} ${hue}`}>{value}</span>
      if (link.children) {
        const active = activeNavigationGroup(link, pathname)
        const open = expanded[link.href] ?? active
        const childCount = (href: string) => href === '/dashboard/leads' ? leadCount : 0
        return [...divider, <div key={link.href} className={styles.group} data-open={open ? '' : undefined}>
          <div className={styles.groupRow}>
            <Link href={link.href} className={styles.link} aria-current={active ? 'page' : undefined} onClick={onNavigate}>
              {link.label}{badge(link.href === '/dashboard/leads' ? 'new leads' : 'unread messages', count)}
            </Link>
            <ControlButton kind="icon" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${link.label}`} onClick={() => setExpanded(current => ({ ...current, [link.href]: !open }))}><ChevronDown size={16} aria-hidden="true" /></ControlButton>
          </div>
          {open && <div className={styles.children}>{link.children.map(child => <Link key={child.href} href={child.href} className={styles.childLink}
            aria-current={activeNavigationLink(child.href.split('?')[0], pathname) && (child.href === '/dashboard/leads' || link.href === '/dashboard/calendar') ? 'page' : undefined} onClick={onNavigate}>
            {child.label}{badge('new leads', childCount(child.href))}
          </Link>)}</div>}
        </div>]
      }
      return [...divider, <Link key={link.href} href={link.href} className={styles.link} aria-current={activeNavigationLink(link.href, pathname) ? 'page' : undefined} onClick={event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        if (link.href === '/dashboard/inbox' && pathname === link.href) { event.preventDefault(); window.dispatchEvent(new CustomEvent(CONVERSATIONS_HOME_EVENT)) }
        onNavigate()
      }}>{link.label}{badge(link.href === '/dashboard/leads' ? 'new leads' : 'unread messages', count)}{link.href === '/dashboard/leads' && leadCountError && <span role="status" aria-label="Lead count unavailable" title="Lead count unavailable; open Leads to review inquiries">!</span>}</Link>]
    })}</nav>
    <div className={styles.footer}>
      <Link href="/odeon-demo?screen=calendar" aria-label="BETA academy preview" onClick={onNavigate} className={styles.link} style={{ justifyContent: 'space-between', background: colors.yellow, color: colors.espresso, fontWeight: 700 }}><span>BETA</span><span style={{ fontSize: 12, fontWeight: 500 }}>Academy preview</span></Link>
      <Link href="/dashboard/settings" className={styles.link} aria-current={areaId === 'settings' ? 'page' : undefined} onClick={onNavigate}><Settings size={16} />Settings</Link>
    </div></>}
  </div>
}