'use client'

import { useEffect, useState } from 'react'
import { AdminButton } from '@/components/breweriesEventsAdminButtons'
import { useStaffTheme } from '@/components/admin/StaffTheme'
import { getSupabaseBrowser } from '@/lib/supabaseBrowser'
import {
  brandingFromRow,
  emptyBreweryAdminBranding,
  normalizeHexColor,
  type BreweryAdminBranding,
} from '@/lib/breweryAdminBranding'

type ToastFn = (kind: 'success' | 'error' | 'warning', message: string) => void

const BRAND_ASSETS_BUCKET = 'brand-assets'

function rlsHint(message: string): string {
  if (/row-level security|rls|policy/i.test(message)) {
    return 'Permissions blocked this save. Re-run sql/brewery_admin_branding.sql in the Supabase SQL editor (local project).'
  }
  return message
}

export function StaffBreweryBrandingPanel({
  breweryId,
  branding,
  onSaved,
  toast,
}: {
  breweryId: string
  branding: BreweryAdminBranding | null
  onSaved: (next: BreweryAdminBranding) => void
  toast: ToastFn
}) {
  const { colors } = useStaffTheme()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<BreweryAdminBranding>(
    () => branding ?? emptyBreweryAdminBranding(breweryId),
  )
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState<'logo' | 'logoDark' | null>(null)
  const [primaryHex, setPrimaryHex] = useState(branding?.primaryColor ?? '')
  const [accentHex, setAccentHex] = useState(branding?.accentColor ?? '')

  useEffect(() => {
    const next = branding ?? emptyBreweryAdminBranding(breweryId)
    setDraft(next)
    setPrimaryHex(next.primaryColor ?? '')
    setAccentHex(next.accentColor ?? '')
  }, [branding, breweryId])

  function applyHex(
    field: 'primaryColor' | 'accentColor',
    raw: string,
    setText: (v: string) => void,
  ) {
    setText(raw)
    const normalized = normalizeHexColor(raw)
    if (normalized || raw.trim() === '') {
      setDraft((prev) => ({ ...prev, [field]: normalized }))
    }
  }

  function commitHex(
    field: 'primaryColor' | 'accentColor',
    raw: string,
    setText: (v: string) => void,
  ) {
    const normalized = normalizeHexColor(raw)
    if (raw.trim() === '') {
      setDraft((prev) => ({ ...prev, [field]: null }))
      setText('')
      return
    }
    if (!normalized) {
      toast('warning', 'Use a hex color like #5D2525')
      setText(draft[field] ?? '')
      return
    }
    setDraft((prev) => ({ ...prev, [field]: normalized }))
    setText(normalized)
  }

  async function uploadLogo(
    file: File,
    slot: 'logo' | 'logoDark',
  ): Promise<string | null> {
    setUploading(slot)
    try {
      const name = file.name.toLowerCase()
      const type = (file.type || '').toLowerCase()
      if (
        type !== 'image/png' &&
        type !== 'image/svg+xml' &&
        type !== 'image/jpeg' &&
        type !== 'image/jpg' &&
        !/\.(png|svg|jpe?g)$/.test(name)
      ) {
        toast('error', 'Logos must be PNG, SVG, or JPEG')
        return null
      }
      if (file.size > 2.5 * 1024 * 1024) {
        toast('error', 'Logo must be under 2.5 MB')
        return null
      }

      const ext = name.endsWith('.svg')
        ? 'svg'
        : name.endsWith('.png') || type === 'image/png'
          ? 'png'
          : 'jpg'
      const path = `brewery-admin/${breweryId}/${slot}-${Date.now()}.${ext}`
      const contentType =
        type ||
        (ext === 'svg' ? 'image/svg+xml' : ext === 'png' ? 'image/png' : 'image/jpeg')

      const supabase = getSupabaseBrowser()
      const { error } = await supabase.storage.from(BRAND_ASSETS_BUCKET).upload(path, file, {
        upsert: false,
        contentType,
      })
      if (error) {
        toast('error', rlsHint(error.message))
        return null
      }
      const { data } = supabase.storage.from(BRAND_ASSETS_BUCKET).getPublicUrl(path)
      return data.publicUrl
    } finally {
      setUploading(null)
    }
  }

  async function handleSave() {
    if (saving) return
    const primaryColor = normalizeHexColor(primaryHex)
    const accentColor = normalizeHexColor(accentHex)
    if (primaryHex.trim() && !primaryColor) {
      toast('warning', 'Primary color needs a hex like #5D2525')
      return
    }
    if (accentHex.trim() && !accentColor) {
      toast('warning', 'Accent color needs a hex like #F8C701')
      return
    }
    setSaving(true)
    try {
      const supabase = getSupabaseBrowser()
      const {
        data: { session },
      } = await supabase.auth.getSession()
      if (!session?.access_token) {
        toast('error', 'Please sign in again')
        return
      }

      const payload = {
        brewery_id: breweryId,
        primary_color: primaryColor,
        accent_color: accentColor,
        logo_url: draft.logoUrl?.trim() || null,
        logo_on_dark_url: draft.logoOnDarkUrl?.trim() || null,
        updated_at: new Date().toISOString(),
      }

      // Browser session so auth.uid() is set for RLS (no service role required).
      const { data, error } = await supabase
        .from('brewery_admin_branding')
        .upsert(payload, { onConflict: 'brewery_id' })
        .select('*')
        .single()

      if (error) {
        if (/does not exist|schema cache/i.test(error.message)) {
          toast(
            'error',
            'Brand table missing. Run sql/brewery_admin_branding.sql in the Supabase SQL editor.',
          )
          return
        }
        toast('error', rlsHint(error.message))
        return
      }

      const next = data
        ? brandingFromRow(data as Record<string, unknown>)
        : {
            breweryId,
            primaryColor,
            accentColor,
            logoUrl: payload.logo_url,
            logoOnDarkUrl: payload.logo_on_dark_url,
            updatedAt: payload.updated_at,
          }
      onSaved(next)
      toast('success', 'Brand saved')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="rounded-lg border overflow-hidden"
      style={{ borderColor: colors.divider, backgroundColor: colors.surface }}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between px-4 py-3 text-left"
      >
        <div>
          <p
            className="font-semibold"
            style={{ color: colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            Your brand
          </p>
          <p className="text-xs mt-0.5" style={{ color: colors.textMuted }}>
            Logos and colors for this admin portal
          </p>
        </div>
        <span className="text-sm" style={{ color: colors.textSecondary }}>
          {open ? 'Hide' : 'Edit'}
        </span>
      </button>

      {open ? (
        <div
          className="px-4 pb-4 space-y-5 border-t"
          style={{ borderColor: colors.divider }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4">
            <label className="space-y-1.5">
              <span
                className="block text-xs font-semibold uppercase tracking-wide"
                style={{ color: colors.textSecondary }}
              >
                Primary color
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={draft.primaryColor || '#5D2525'}
                  onChange={(e) => {
                    const hex = normalizeHexColor(e.target.value)
                    setDraft((prev) => ({ ...prev, primaryColor: hex }))
                    setPrimaryHex(hex ?? '')
                  }}
                  className="h-10 w-12 shrink-0 cursor-pointer rounded border"
                  style={{ borderColor: colors.divider }}
                  aria-label="Primary color picker"
                />
                <input
                  type="text"
                  inputMode="text"
                  spellCheck={false}
                  placeholder="#5D2525"
                  value={primaryHex}
                  onChange={(e) => applyHex('primaryColor', e.target.value, setPrimaryHex)}
                  onBlur={(e) => commitHex('primaryColor', e.target.value, setPrimaryHex)}
                  className="flex-1 min-w-0 px-3 py-2 border rounded text-sm font-mono uppercase"
                  style={{
                    borderColor: colors.divider,
                    color: colors.textDark,
                    backgroundColor: colors.surface,
                  }}
                />
                <button
                  type="button"
                  className="text-xs underline shrink-0"
                  style={{ color: colors.textMuted }}
                  onClick={() => {
                    setDraft((prev) => ({ ...prev, primaryColor: null }))
                    setPrimaryHex('')
                  }}
                >
                  Clear
                </button>
              </div>
            </label>
            <label className="space-y-1.5">
              <span
                className="block text-xs font-semibold uppercase tracking-wide"
                style={{ color: colors.textSecondary }}
              >
                Accent color
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={draft.accentColor || '#F8C701'}
                  onChange={(e) => {
                    const hex = normalizeHexColor(e.target.value)
                    setDraft((prev) => ({ ...prev, accentColor: hex }))
                    setAccentHex(hex ?? '')
                  }}
                  className="h-10 w-12 shrink-0 cursor-pointer rounded border"
                  style={{ borderColor: colors.divider }}
                  aria-label="Accent color picker"
                />
                <input
                  type="text"
                  inputMode="text"
                  spellCheck={false}
                  placeholder="#F8C701"
                  value={accentHex}
                  onChange={(e) => applyHex('accentColor', e.target.value, setAccentHex)}
                  onBlur={(e) => commitHex('accentColor', e.target.value, setAccentHex)}
                  className="flex-1 min-w-0 px-3 py-2 border rounded text-sm font-mono uppercase"
                  style={{
                    borderColor: colors.divider,
                    color: colors.textDark,
                    backgroundColor: colors.surface,
                  }}
                />
                <button
                  type="button"
                  className="text-xs underline shrink-0"
                  style={{ color: colors.textMuted }}
                  onClick={() => {
                    setDraft((prev) => ({ ...prev, accentColor: null }))
                    setAccentHex('')
                  }}
                >
                  Clear
                </button>
              </div>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {(
              [
                {
                  key: 'logo' as const,
                  label: 'Logo on light',
                  hint: 'Header and light backgrounds',
                  value: draft.logoUrl,
                  set: (url: string | null) => setDraft({ ...draft, logoUrl: url }),
                },
                {
                  key: 'logoDark' as const,
                  label: 'Logo on dark',
                  hint: 'Dark or brand-colored backgrounds',
                  value: draft.logoOnDarkUrl,
                  set: (url: string | null) => setDraft({ ...draft, logoOnDarkUrl: url }),
                },
              ] as const
            ).map((slot) => (
              <div key={slot.key} className="space-y-2">
                <p
                  className="text-xs font-semibold uppercase tracking-wide"
                  style={{ color: colors.textSecondary }}
                >
                  {slot.label}
                </p>
                <p className="text-[11px]" style={{ color: colors.textMuted }}>
                  {slot.hint}
                </p>
                <div
                  className="h-16 rounded border flex items-center justify-center overflow-hidden"
                  style={{
                    borderColor: colors.divider,
                    backgroundColor:
                      slot.key === 'logoDark' ? colors.primaryDark : colors.surfaceLight,
                  }}
                >
                  {slot.value ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={slot.value} alt="" className="max-h-12 max-w-[80%] object-contain" />
                  ) : (
                    <span className="text-[11px]" style={{ color: colors.textMuted }}>
                      No logo yet
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id={`staff-brand-${slot.key}`}
                    type="file"
                    accept=".png,.svg,.jpg,.jpeg,image/png,image/svg+xml,image/jpeg"
                    disabled={uploading === slot.key}
                    className="sr-only"
                    onChange={async (e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ''
                      if (!file) return
                      const url = await uploadLogo(file, slot.key)
                      if (url) slot.set(url)
                    }}
                  />
                  <AdminButton
                    variant="edit"
                    loading={uploading === slot.key}
                    disabled={uploading != null}
                    onClick={() => {
                      document.getElementById(`staff-brand-${slot.key}`)?.click()
                    }}
                  >
                    {uploading === slot.key ? 'Uploading…' : 'Choose file'}
                  </AdminButton>
                  {slot.value ? (
                    <button
                      type="button"
                      className="text-xs underline"
                      style={{ color: colors.textMuted }}
                      onClick={() => slot.set(null)}
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          <AdminButton
            variant="save"
            loading={saving}
            disabled={saving || uploading != null}
            onClick={() => void handleSave()}
          >
            Save brand
          </AdminButton>
        </div>
      ) : null}
    </div>
  )
}
