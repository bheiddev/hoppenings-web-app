import { Colors } from '@/lib/colors'

export type BreweryAdminBranding = {
  breweryId: string
  primaryColor: string | null
  accentColor: string | null
  /** Logo for light backgrounds (header, cards). */
  logoUrl: string | null
  /** Logo for dark / primary fills. */
  logoOnDarkUrl: string | null
  updatedAt: string | null
}

export type StaffThemeColors = {
  primary: string
  primaryDark: string
  accent: string
  onPrimary: string
  background: string
  surface: string
  surfaceLight: string
  textDark: string
  textSecondary: string
  textMuted: string
  divider: string
  success: string
  error: string
  warning: string
}

export function emptyBreweryAdminBranding(breweryId: string): BreweryAdminBranding {
  return {
    breweryId,
    primaryColor: null,
    accentColor: null,
    logoUrl: null,
    logoOnDarkUrl: null,
    updatedAt: null,
  }
}

/** Accept `#RGB`, `#RRGGBB`, or the same without `#`. Returns `#RRGGBB` or null. */
export function normalizeHexColor(raw: string | null | undefined): string | null {
  if (!raw) return null
  let v = raw.trim().replace(/^#/, '').toUpperCase()
  if (/^[0-9A-F]{3}$/.test(v)) {
    v = v
      .split('')
      .map((c) => c + c)
      .join('')
  }
  if (!/^[0-9A-F]{6}$/.test(v)) return null
  return `#${v}`
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)))
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = hex.replace('#', '')
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  }
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((n) => clampByte(n).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  )
}

/** Darken a hex color toward black by `amount` (0–1). */
export function darkenHex(hex: string, amount: number): string {
  const { r, g, b } = hexToRgb(hex)
  const t = 1 - amount
  return rgbToHex(r * t, g * t, b * t)
}

/** Soft tint of primary into cream for secondary surfaces. */
function tintSurface(primary: string): string {
  const { r, g, b } = hexToRgb(primary)
  return rgbToHex(r * 0.08 + 242 * 0.92, g * 0.08 + 238 * 0.92, b * 0.08 + 233 * 0.92)
}

export function defaultStaffThemeColors(): StaffThemeColors {
  return {
    primary: Colors.primary,
    primaryDark: Colors.primaryDark,
    accent: Colors.accent,
    onPrimary: Colors.onPrimary,
    background: Colors.background,
    surface: Colors.surface,
    surfaceLight: Colors.surfaceLight,
    textDark: Colors.textDark,
    textSecondary: Colors.textSecondary,
    textMuted: Colors.textMuted,
    divider: Colors.dividerLight,
    success: Colors.success,
    error: Colors.error,
    warning: Colors.warning,
  }
}

export function staffThemeFromBranding(
  branding: BreweryAdminBranding | null | undefined,
): StaffThemeColors {
  const base = defaultStaffThemeColors()
  const primary = normalizeHexColor(branding?.primaryColor)
  const accent = normalizeHexColor(branding?.accentColor)
  if (!primary && !accent) return base

  const p = primary || base.primary
  return {
    ...base,
    primary: p,
    primaryDark: darkenHex(p, 0.28),
    accent: accent || base.accent,
    surfaceLight: tintSurface(p),
  }
}

export function brandingFromRow(row: Record<string, unknown>): BreweryAdminBranding {
  return {
    breweryId: String(row.brewery_id ?? ''),
    primaryColor: normalizeHexColor((row.primary_color as string | null) ?? null),
    accentColor: normalizeHexColor((row.accent_color as string | null) ?? null),
    logoUrl: (row.logo_url as string | null)?.trim() || null,
    logoOnDarkUrl: (row.logo_on_dark_url as string | null)?.trim() || null,
    updatedAt: (row.updated_at as string | null) ?? null,
  }
}

export function brandingHasVisuals(b: BreweryAdminBranding | null | undefined): boolean {
  if (!b) return false
  return Boolean(b.primaryColor || b.accentColor || b.logoUrl || b.logoOnDarkUrl)
}
