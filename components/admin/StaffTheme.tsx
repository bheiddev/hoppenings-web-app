'use client'

import { createContext, useContext, type ReactNode } from 'react'
import {
  defaultStaffThemeColors,
  type BreweryAdminBranding,
  type StaffThemeColors,
  staffThemeFromBranding,
} from '@/lib/breweryAdminBranding'

export type StaffThemeValue = {
  colors: StaffThemeColors
  branding: BreweryAdminBranding | null
  logoUrl: string | null
  logoOnDarkUrl: string | null
}

const StaffThemeContext = createContext<StaffThemeValue>({
  colors: defaultStaffThemeColors(),
  branding: null,
  logoUrl: null,
  logoOnDarkUrl: null,
})

export function StaffThemeProvider({
  branding,
  children,
}: {
  branding: BreweryAdminBranding | null
  children: ReactNode
}) {
  const colors = staffThemeFromBranding(branding)
  const value: StaffThemeValue = {
    colors,
    branding,
    logoUrl: branding?.logoUrl ?? null,
    logoOnDarkUrl: branding?.logoOnDarkUrl ?? null,
  }
  return (
    <StaffThemeContext.Provider value={value}>
      <div
        style={{
          ['--staff-primary' as string]: colors.primary,
          ['--staff-primary-dark' as string]: colors.primaryDark,
          ['--staff-secondary' as string]: colors.secondary,
          ['--staff-accent' as string]: colors.accent,
          ['--staff-highlight' as string]: colors.highlight,
          ['--staff-surface-light' as string]: colors.surfaceLight,
          ['--staff-btn-primary' as string]: colors.primaryDark,
          ['--staff-btn-secondary' as string]: colors.secondary,
        }}
      >
        {children}
      </div>
    </StaffThemeContext.Provider>
  )
}

export function useStaffTheme(): StaffThemeValue {
  return useContext(StaffThemeContext)
}
