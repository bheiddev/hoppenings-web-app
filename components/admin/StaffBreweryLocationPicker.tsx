'use client'

import type { StaffBreweryOption } from '@/lib/auth/staffBreweryContext'
import { useStaffTheme } from '@/components/admin/StaffTheme'

export function staffBreweryOptionLabel(b: StaffBreweryOption): string {
  const loc = b.location?.trim()
  return loc ? `${b.name} · ${loc}` : b.name
}

export function StaffBreweryLocationPicker({
  breweries,
  value,
  onChange,
  label = 'Location',
  allowAll = false,
  allLabel = 'All locations',
}: {
  breweries: StaffBreweryOption[]
  value: string | null
  onChange: (breweryId: string) => void
  label?: string
  /** When true, include an All option (value `"all"`). */
  allowAll?: boolean
  allLabel?: string
}) {
  const { colors } = useStaffTheme()

  if (breweries.length === 0) return null

  if (breweries.length === 1 && !allowAll) {
    const only = breweries[0]
    return (
      <p className="text-sm font-medium" style={{ color: colors.textDark }}>
        {staffBreweryOptionLabel(only)}
      </p>
    )
  }

  return (
    <label className="block text-sm">
      <span className="block mb-1 text-xs font-medium" style={{ color: colors.textSecondary }}>
        {label}
      </span>
      <select
        value={value ?? (allowAll ? 'all' : '')}
        onChange={(e) => onChange(e.target.value)}
        className="px-3 py-2 border rounded min-w-[220px] text-sm"
        style={{
          borderColor: colors.divider,
          color: colors.textDark,
          backgroundColor: colors.surface,
        }}
      >
        {allowAll ? <option value="all">{allLabel}</option> : null}
        {breweries.map((b) => (
          <option key={b.id} value={b.id}>
            {staffBreweryOptionLabel(b)}
          </option>
        ))}
      </select>
    </label>
  )
}
