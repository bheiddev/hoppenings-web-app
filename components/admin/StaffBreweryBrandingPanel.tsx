'use client'

import { useEffect, useState } from 'react'
import { AdminButton } from '@/components/breweriesEventsAdminButtons'
import { useStaffTheme } from '@/components/admin/StaffTheme'
import { getSupabaseBrowser } from '@/lib/supabaseBrowser'
import {
  emptyBreweryAdminBranding,
  normalizeHexColor,
  type BreweryAdminBranding,
} from '@/lib/breweryAdminBranding'

type ToastFn = (kind: 'success' | 'error' | 'warning', message: string) => void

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

  useEffect(() => {
    setDraft(branding ?? emptyBreweryAdminBranding(breweryId))
  }, [branding, breweryId])

  async function uploadLogo(
    file: File,
    slot: 'logo' | 'logoDark',
  ): Promise<string | null> {
    setUploading(slot)
    try {
      const supabase = getSupabaseBrowser()
      const {
        data: { session },
      } = await supabase.auth.getSession()
      const token = session?.access_token
      if (!token) {
        toast('error', 'Please sign in again')
        return null
      }

      const bytes = new Uint8Array(await file.arrayBuffer())
      let binary = ''
      const chunk = 0x8000
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
      }
      const bytesBase64 = btoa(binary)
      const { uploadStaffBreweryBrandLogo } = await import('@/app/admin/staffActions')
      const result = await uploadStaffBreweryBrandLogo({
        accessToken: token,
        breweryId,
        slot,
        fileName: file.name,
        contentType: file.type || '',
        bytesBase64,
      })
      if (!result.ok) {
        toast('error', result.error)
        return null
      }
      return result.url
    } finally {
      setUploading(null)
    }
  }

  async function handleSave() {
    if (saving) return
    setSaving(true)
    try {
      const supabase = getSupabaseBrowser()
      const {
        data: { session },
      } = await supabase.auth.getSession()
      const token = session?.access_token
      if (!token) {
        toast('error', 'Please sign in again')
        return
      }
      const { saveStaffBreweryBranding } = await import('@/app/admin/staffActions')
      const result = await saveStaffBreweryBranding({
        accessToken: token,
        breweryId,
        primaryColor: draft.primaryColor,
        accentColor: draft.accentColor,
        logoUrl: draft.logoUrl,
        logoOnDarkUrl: draft.logoOnDarkUrl,
      })
      if (!result.ok) {
        toast('error', result.error)
        return
      }
      onSaved(result.branding)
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
          <div className="grid grid-cols-2 gap-4 pt-4">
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
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      primaryColor: normalizeHexColor(e.target.value),
                    })
                  }
                  className="h-10 w-14 cursor-pointer rounded border"
                  style={{ borderColor: colors.divider }}
                />
                <button
                  type="button"
                  className="text-xs underline"
                  style={{ color: colors.textMuted }}
                  onClick={() => setDraft({ ...draft, primaryColor: null })}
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
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      accentColor: normalizeHexColor(e.target.value),
                    })
                  }
                  className="h-10 w-14 cursor-pointer rounded border"
                  style={{ borderColor: colors.divider }}
                />
                <button
                  type="button"
                  className="text-xs underline"
                  style={{ color: colors.textMuted }}
                  onClick={() => setDraft({ ...draft, accentColor: null })}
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
                    type="file"
                    accept=".png,.svg,.jpg,.jpeg,image/png,image/svg+xml,image/jpeg"
                    disabled={uploading === slot.key}
                    onChange={async (e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ''
                      if (!file) return
                      const url = await uploadLogo(file, slot.key)
                      if (url) slot.set(url)
                    }}
                    className="text-xs max-w-full"
                  />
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
