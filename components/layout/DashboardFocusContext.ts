'use client'

import { createContext } from 'react'

/** Lets a full-screen editor hide the navigation owned by the dashboard. */
export const DashboardFocusContext = createContext<((focused: boolean) => void) | null>(null)
