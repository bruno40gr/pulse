'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useDialogLayer } from '@/lib/useDialogLayer'
import { pauseForLogout, watchWorkspace, type PauseState } from '@/lib/workspace-session'
import { Button } from '@/components/ui/Button'
import LoginForm, { pageStyle } from './LoginForm'

export default function SessionPause() {
  const [state, setState] = useState<PauseState>('active')
  const [expected, setExpected] = useState<string>()
  const session = useRef<ReturnType<typeof watchWorkspace> | null>(null)
  const layer = useDialogLayer(state !== 'active', undefined, false)
  useEffect(() => {
    const controller = watchWorkspace((next, workspace) => { setExpected(workspace); setState(next) })
    session.current = controller
    return () => controller.dispose()
  }, [])

  if (!layer.mounted || state === 'active') return null
  return createPortal(
    <div ref={layer.rootRef} style={{ position: 'fixed', inset: 0, overflow: 'auto', background: pageStyle.background }}>
      <div ref={layer.dialogRef} role="dialog" aria-label="Sign in to continue" tabIndex={-1}>
        {state === 'locked' ? <LoginForm paused expectedWorkspace={expected} onSuccess={() => session.current?.resume()} /> : (
          <div style={pageStyle} role="status">
            {state === 'failed' ? <Button onClick={pauseForLogout}>Could not log out. Retry</Button> : 'Logging out…'}
          </div>
        )}
      </div>
    </div>, document.body,
  )
}
