'use client'

import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { SlidePanelWidthContext } from '@/components/ui/SlidePanel'
import { SlidePanelCloseContext } from '@/components/ui/SlidePanelCloseContext'
import { useIsMobile } from '@/lib/useMediaQuery'
import { colors } from '@/lib/tokens'
import { DialogTitleContext } from '@/lib/useDialogLayer'
import { ProfileComposerCancelContext } from './ProfileComposerToolbar'

const ProfileComposingContext = createContext(false)

/** Hide redundant entry actions without unmounting the profile or its tabs. */
export function ProfileEntryActions({ children }: { children: ReactNode }) {
  const composing = useContext(ProfileComposingContext)
  return composing ? null : <>{children}</>
}

/** Two independently scrolling panes in one dialog. Hidden panes stay mounted. */
export function ProfileComposerLayout({ open, header, profile, composer, onCancel, onCloseWorkspace, mobileLayout, profileWidth = '50dvw' }: {
  onCloseWorkspace?: () => void
  mobileLayout?: boolean
  profileWidth?: string
  open: boolean; header: ReactNode; profile: ReactNode; composer: ReactNode; onCancel: () => void
}) {
  const defaultMobile = useIsMobile()
  const mobile = mobileLayout ?? defaultMobile
  const setWidth = useContext(SlidePanelWidthContext)
  const closePanel = useContext(SlidePanelCloseContext)
  const previousOpen = useRef(open)
  useEffect(() => {
    const closingComposer = previousOpen.current && !open
    previousOpen.current = open
    setWidth?.(mobile || open ? '100dvw' : profileWidth, { animate: !closingComposer })
    return () => setWidth?.(undefined)
  }, [mobile, open, setWidth, profileWidth])
  const pane = { flex: '1 1 0', minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' as const, overflow: 'hidden' }
  return <ProfileComposingContext.Provider value={open}>
    <SlidePanelCloseContext.Provider value={open ? onCloseWorkspace ?? onCancel : closePanel}>{header}</SlidePanelCloseContext.Provider>
    <div data-profile-composer-workspace style={{ display: 'flex', flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
    <section aria-label="Profile" hidden={mobile && open} style={{ ...pane, containerType: 'inline-size', display: mobile && open ? 'none' : 'flex' }}>{profile}</section>
    <section aria-label="Message composer" hidden={!open} style={{ ...pane, display: open ? 'flex' : 'none', borderLeft: !mobile && open ? `1px solid ${colors.border}` : undefined }}><DialogTitleContext.Provider value={undefined}><ProfileComposerCancelContext.Provider value={onCancel}>{composer}</ProfileComposerCancelContext.Provider></DialogTitleContext.Provider></section>
  </div>
  </ProfileComposingContext.Provider>
}