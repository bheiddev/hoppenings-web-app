import { Colors } from '@/lib/colors'
import {
  DEFAULT_BRAND_COLORS,
  type BrandColors,
  type BrandProfile,
} from '@/lib/socialAdmin'

export type BreweryAdminBranding = {
  breweryId: string
  primaryColor: string | null
  secondaryColor: string | null
  accentColor: string | null
  highlightColor: string | null
  /** Logo for light backgrounds (cards, panels). */
  logoUrl: string | null
  /** Logo for dark / primary fills (site header). */
  logoOnDarkUrl: string | null
  updatedAt: string | null
}

export type StaffThemeColors = {
  primary: string
  primaryDark: string
  secondary: string
  accent: string
  highlight: string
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
    secondaryColor: null,
    accentColor: null,
    highlightColor: null,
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
    secondary: Colors.primary,
    accent: Colors.accent,
    highlight: Colors.info,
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
  const secondary = normalizeHexColor(branding?.secondaryColor)
  const accent = normalizeHexColor(branding?.accentColor)
  const highlight = normalizeHexColor(branding?.highlightColor)
  if (!primary && !secondary && !accent && !highlight) return base

  const p = primary || base.primary
  return {
    ...base,
    primary: p,
    // Use the chosen primary for header / primary buttons (exact brand color).
    primaryDark: primary || base.primaryDark,
    secondary: secondary || p,
    accent: accent || base.accent,
    highlight: highlight || base.highlight,
    surfaceLight: primary ? tintSurface(p) : base.surfaceLight,
  }
}

export function brandingFromRow(row: Record<string, unknown>): BreweryAdminBranding {
  return {
    breweryId: String(row.brewery_id ?? ''),
    primaryColor: normalizeHexColor((row.primary_color as string | null) ?? null),
    secondaryColor: normalizeHexColor((row.secondary_color as string | null) ?? null),
    accentColor: normalizeHexColor((row.accent_color as string | null) ?? null),
    highlightColor: normalizeHexColor((row.highlight_color as string | null) ?? null),
    logoUrl: (row.logo_url as string | null)?.trim() || null,
    logoOnDarkUrl: (row.logo_on_dark_url as string | null)?.trim() || null,
    updatedAt: (row.updated_at as string | null) ?? null,
  }
}

export function brandingHasVisuals(b: BreweryAdminBranding | null | undefined): boolean {
  if (!b) return false
  return Boolean(
    b.primaryColor ||
      b.secondaryColor ||
      b.accentColor ||
      b.highlightColor ||
      b.logoUrl ||
      b.logoOnDarkUrl,
  )
}

/** Map brewery portal branding into a social BrandProfile for reels / carousel preview. */
export function brandProfileFromBreweryAdmin(
  branding: BreweryAdminBranding | null | undefined,
  opts: { name: string; breweryId?: string | null },
): BrandProfile {
  const name = opts.name.trim() || 'Brewery'
  const primary =
    normalizeHexColor(branding?.primaryColor) || DEFAULT_BRAND_COLORS.primary
  const secondary = normalizeHexColor(branding?.secondaryColor)
  const accent =
    normalizeHexColor(branding?.accentColor) || DEFAULT_BRAND_COLORS.accent
  const highlight = normalizeHexColor(branding?.highlightColor)

  const colors: BrandColors = {
    ...DEFAULT_BRAND_COLORS,
    primary,
    primary_dark: secondary || darkenHex(primary, 0.28),
    accent: highlight || accent,
  }

  const logoLight = branding?.logoUrl?.trim() || null
  const logoDark = branding?.logoOnDarkUrl?.trim() || null

  return {
    id: opts.breweryId || branding?.breweryId || 'brewery-brand',
    slug: 'brewery',
    name,
    colors,
    fonts: {},
    logo_url: logoDark || logoLight,
    logo_light_url: logoLight || logoDark,
    app_image_url: null,
    reel_audio_url: null,
    handle: name,
    cta_text: `Visit ${name}`,
    is_default: false,
  }
}
