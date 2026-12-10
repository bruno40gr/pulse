'use client'

import { createContext, useContext, useEffect, type Dispatch, type SetStateAction } from 'react'

export const FocusedWorkspaceContext = createContext<Dispatch<SetStateAction<boolean>> | null>(null)

/** Let an embedded task use the dashboard's existing navigation-free layout. */
export function FocusedWorkspace({ children }: { children: React.ReactNode }) {
  const setFocused = useContext(FocusedWorkspaceContext)
  useEffect(() => {
    setFocused?.(true)
    return () => setFocused?.(false)
  }, [setFocused])
  return children
}