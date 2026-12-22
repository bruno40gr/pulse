'use client'


import { ControlButton } from '@/components/ui/ControlButton'
import { LogOut } from 'lucide-react'
import { pauseForLogout } from '@/lib/workspace-session'
import { requestSchoolNavigation } from '@/lib/school-navigation'

export default function LogoutButton({ onLogout }: { onLogout?: () => void }) {
  const handleLogout = () => {
    if (!requestSchoolNavigation()) return
    pauseForLogout()
    onLogout?.()
  }

  return (
    <ControlButton kind="navigation" inverse
      type="button"
      onClick={handleLogout}
      style={{ width: '100%' }}
    >
      <LogOut size={16} />
      Log out
    </ControlButton>
  )
}