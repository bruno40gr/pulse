// One controller per mounted staff workspace. Never queue or replay a save.
export type PauseState = 'active' | 'leaving' | 'failed' | 'locked'
const logoutEvent = 'pulse:workspace-logout'
export function pauseForLogout() {
  window.dispatchEvent(new Event(logoutEvent))
}

export function watchWorkspace(render: (state: PauseState, workspace?: string) => void) {
  const original = window.fetch
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(logoutEvent) : null
  let workspace: string | undefined
  let state: PauseState = 'active'
  let revision = 0
  let deadline: number | undefined
  let checking = false
  let disposed = false

  function transition(next: PauseState) {
    if (disposed) return
    window.clearTimeout(deadline)
    revision++
    state = next
    render(next, workspace)
  }

  function lock() {
    if (state === 'active') transition('locked')
  }

  async function logout() {
    if (state === 'leaving') return
    transition('leaving')
    try {
      const response = await original.call(window, '/api/access/logout', { method: 'POST' })
      if (!response.ok) throw new Error('Logout failed')
      if (disposed) return
      channel?.postMessage('logout')
      transition('locked')
    } catch {
      transition('failed')
    }
  }

  async function check(resuming = false) {
    const start = revision
    const response = await original.call(window, '/api/account/session', { cache: 'no-store' })
    if (disposed || start !== revision) return
    if (response.status === 401) lock()
    if (!response.ok) throw new Error('Could not verify your session. Try again.')
    const data = await response.json()
    if (disposed || start !== revision) return
    if (workspace && workspace !== data.workspace) {
      lock()
      throw new Error('Sign in with the account that opened this workspace.')
    }
    if (resuming) {
      // With no verified original identity (e.g. expiry during first load),
      // start a clean document rather than expose an unknown user's draft.
      if (!workspace) return window.location.reload()
      transition('active')
    }
    workspace = data.workspace || undefined
    window.clearTimeout(deadline)
    if (typeof data.expiresAt === 'number') {
      deadline = window.setTimeout(lock, Math.max(0, data.expiresAt - Date.now()))
    }
  }

  function refresh() {
    if (state !== 'active' || checking || document.hidden) return
    checking = true
    // A transport failure alone is not evidence of sign-out.
    void check().catch(() => {}).finally(() => { checking = false })
  }

  const guarded: typeof window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href)
    if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/') || url.pathname.startsWith('/api/access/')) {
      return original.call(window, input, init)
    }
    if (state !== 'active') return Response.json({ error: 'Sign in to continue.' }, { status: 401 })
    const start = revision
    if (workspace) {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
      headers.set('X-Pulse-Workspace', workspace)
      init = { ...init, headers }
    }
    const response = await original.call(window, input, init)
    if (start === revision && response.status === 401 && response.headers.get('X-Pulse-Session') === 'required') lock()
    return response
  }
  window.fetch = guarded
  window.addEventListener(logoutEvent, logout)
  window.addEventListener('focus', refresh)
  window.addEventListener('pageshow', refresh)
  document.addEventListener('visibilitychange', refresh)
  if (channel) channel.onmessage = lock
  refresh()
  return {
    resume: () => check(true),
    dispose() {
      disposed = true
      window.clearTimeout(deadline)
      if (window.fetch === guarded) window.fetch = original
      channel?.close()
      window.removeEventListener(logoutEvent, logout)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
      document.removeEventListener('visibilitychange', refresh)
    },
  }
}
