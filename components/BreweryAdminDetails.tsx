'use client'

import { useRef, useState, type ReactNode } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { Colors } from '@/lib/colors'
import { AdminButton, AdminSpinner } from '@/components/breweriesEventsAdminButtons'
import { supabase } from '@/lib/supabase'
import {
  BREWERY_DAYS,
  BreweryHoursFields,
  type BreweryDayHours,
  type BreweryDayKey,
} from '@/components/BreweryHoursFields'
import { ImageDropField } from '@/components/ImageDropField'
import { updateBrewery, upsertBreweryHours, deleteBrewery, type BreweryHoursPayload } from '@/app/admin/actions'
import {
  formatDays,
  formatInstagramHref,
  formatInstagramLabel,
  formatTime,
  groupHours,
  getBreweryAmenities,
} from '@/lib/breweryUtils'
import type { Brewery, BreweryHours } from '@/types/supabase'

const inputStyle = {
  borderColor: Colors.dividerLight,
  color: Colors.textDark,
  backgroundColor: Colors.surface,
} as const

function timeForInput(raw: string | null | undefined): string {
  if (!raw) return ''
  const m = String(raw).match(/^(\d{1,2}):(\d{2})/)
  if (!m) return ''
  return `${String(m[1]).padStart(2, '0')}:${m[2]}`
}

function ImagePreview({
  src,
  label,
  compact = false,
  fullWidth = false,
}: {
  src: string | null
  label: string
  compact?: boolean
  fullWidth?: boolean
}) {
  const wrapClass = fullWidth ? 'min-w-0 w-48' : compact ? 'min-w-0 w-full max-w-[200px]' : 'min-w-0 w-40'
  const aspectClass = 'aspect-square'
  const objClass = fullWidth ? 'object-contain' : 'object-cover'
  const sizes = fullWidth ? '192px' : compact ? '200px' : '160px'

  return (
    <div className={wrapClass}>
      {!compact ? (
        <p
          className="text-xs font-semibold uppercase tracking-wide mb-1.5"
          style={{ color: Colors.textSecondary }}
        >
          {label}
        </p>
      ) : null}
      {src ? (
        <div
          className={`relative w-full overflow-hidden border rounded-lg ${aspectClass}`}
          style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surfaceLight }}
        >
          <Image
            src={src}
            alt={label}
            fill
            className={objClass}
            sizes={sizes}
            unoptimized
          />
        </div>
      ) : (
        <div
          className={`flex items-center justify-center border rounded-lg text-sm ${aspectClass}`}
          style={{
            borderColor: Colors.dividerLight,
            backgroundColor: Colors.surfaceLight,
            color: Colors.textMuted,
          }}
        >
          No photo yet
        </div>
      )}
    </div>
  )
}

function DetailLine({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <div className="min-w-0">
      <p
        className="text-[11px] font-semibold uppercase tracking-wide"
        style={{ color: Colors.textMuted }}
      >
        {label}
      </p>
      <div className="mt-0.5 text-sm" style={{ color: Colors.textDark }}>
        {children}
      </div>
    </div>
  )
}

function BrewerySettingsModal({
  brewery,
  hours,
  customerFacing,
  onClose,
  onSaved,
}: {
  brewery: Brewery
  hours: BreweryHours | null
  customerFacing: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const router = useRouter()
  const [name, setName] = useState(brewery.name)
  const [address, setAddress] = useState(brewery.address)
  const [phone, setPhone] = useState(brewery.phone)
  const [instagram, setInstagram] = useState(brewery.instagram ?? '')
  const [website, setWebsite] = useState(brewery.website ?? '')
  const [location, setLocation] = useState(brewery.location ?? brewery.Region ?? '')
  const [region, setRegion] = useState(brewery.Region ?? '')
  const [latitude, setLatitude] = useState(
    brewery.latitude != null ? String(brewery.latitude) : '',
  )
  const [longitude, setLongitude] = useState(
    brewery.longitude != null ? String(brewery.longitude) : '',
  )
  const [breweryImage, setBreweryImage] = useState<File | null>(null)
  const [dayHours, setDayHours] = useState<BreweryDayHours>(() => {
    const initial = {} as BreweryDayHours
    for (const day of BREWERY_DAYS) {
      initial[day] = {
        open: timeForInput(hours?.[`${day}_open` as keyof BreweryHours] as string | null),
        close: timeForInput(hours?.[`${day}_close` as keyof BreweryHours] as string | null),
      }
    }
    return initial
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  function setDayField(day: BreweryDayKey, field: 'open' | 'close', value: string) {
    setDayHours((prev) => ({ ...prev, [day]: { ...prev[day], [field]: value } }))
  }

  function copyHoursFromPreviousDay(day: BreweryDayKey) {
    const index = BREWERY_DAYS.indexOf(day)
    if (index <= 0) return
    const previousDay = BREWERY_DAYS[index - 1]
    setDayHours((prev) => ({
      ...prev,
      [day]: { open: prev[previousDay].open, close: prev[previousDay].close },
    }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSaving(true)
    try {
      const formData = new FormData()
      formData.set('brewery_id', brewery.id)
      formData.set('name', name)
      formData.set('address', address)
      formData.set('phone', phone)
      formData.set('instagram', instagram)
      formData.set('website', website)
      formData.set('region', customerFacing ? brewery.Region ?? region : region)
      formData.set('location', location)
      formData.set(
        'latitude',
        customerFacing
          ? brewery.latitude != null
            ? String(brewery.latitude)
            : ''
          : latitude,
      )
      formData.set(
        'longitude',
        customerFacing
          ? brewery.longitude != null
            ? String(brewery.longitude)
            : ''
          : longitude,
      )
      if (breweryImage) formData.set('brewery_image', breweryImage)

      const detailsResult = await updateBrewery(formData)
      if (!detailsResult?.ok) {
        setError(detailsResult?.error ?? 'Failed to update brewery')
        return
      }

      const hoursPayload = {} as BreweryHoursPayload
      for (const day of BREWERY_DAYS) {
        hoursPayload[`${day}_open`] = dayHours[day].open || null
        hoursPayload[`${day}_close`] = dayHours[day].close || null
      }

      const hoursResult = await upsertBreweryHours(brewery.id, hoursPayload)
      if (!hoursResult?.ok) {
        setError(hoursResult?.error ?? 'Details saved, but hours failed to update')
        return
      }

      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save brewery')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    setDeleting(true)
    setError(null)
    try {
      const result = await deleteBrewery(brewery.id)
      if (!result?.ok) {
        setError(result?.error ?? 'Failed to delete brewery')
        setConfirmDelete(false)
        return
      }
      onClose()
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete brewery')
      setConfirmDelete(false)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: Colors.overlay }}
      onClick={onClose}
    >
      <div
        className="rounded-lg shadow-lg max-w-2xl w-full max-h-[90vh] overflow-auto p-6"
        style={{ backgroundColor: Colors.surface }}
        onClick={(ev) => ev.stopPropagation()}
      >
        <h3
          className="text-xl font-bold mb-1"
          style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
        >
          {customerFacing ? 'Edit location info' : 'Edit brewery'}
        </h3>
        {customerFacing ? (
          <p className="text-sm mb-4" style={{ color: Colors.textSecondary }}>
            Update how customers find you — address, phone, Instagram, photo, and hours.
          </p>
        ) : (
          <div className="mb-4" />
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <section className="space-y-3">
            <p
              className="text-xs font-semibold uppercase tracking-wide"
              style={{ color: Colors.textSecondary }}
            >
              Details
            </p>
            <div>
              <label className="block text-sm font-medium mb-1" style={{ color: Colors.textDark }}>
                Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 border rounded"
                style={inputStyle}
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1" style={{ color: Colors.textDark }}>
                Address
              </label>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 border rounded"
                style={inputStyle}
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1" style={{ color: Colors.textDark }}>
                Phone
              </label>
              <input
                type="text"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 border rounded"
                style={inputStyle}
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1" style={{ color: Colors.textDark }}>
                Instagram
              </label>
              <input
                type="text"
                value={instagram}
                onChange={(e) => setInstagram(e.target.value)}
                placeholder="@handle or https://instagram.com/…"
                className="w-full px-3 py-2 border rounded"
                style={inputStyle}
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1" style={{ color: Colors.textDark }}>
                Website
              </label>
              <input
                type="text"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://example.com"
                className="w-full px-3 py-2 border rounded"
                style={inputStyle}
              />
            </div>
            {customerFacing ? (
              <div>
                <label className="block text-sm font-medium mb-1" style={{ color: Colors.textDark }}>
                  Location label
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Downtown, South, Star Ranch…"
                  className="w-full px-3 py-2 border rounded"
                  style={inputStyle}
                />
                <p className="mt-1 text-xs" style={{ color: Colors.textMuted }}>
                  Shown when you have more than one location.
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      className="block text-sm font-medium mb-1"
                      style={{ color: Colors.textDark }}
                    >
                      Region
                    </label>
                    <input
                      type="text"
                      value={region}
                      onChange={(e) => setRegion(e.target.value)}
                      className="w-full px-3 py-2 border rounded"
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label
                      className="block text-sm font-medium mb-1"
                      style={{ color: Colors.textDark }}
                    >
                      Location label
                    </label>
                    <input
                      type="text"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      className="w-full px-3 py-2 border rounded"
                      style={inputStyle}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      className="block text-sm font-medium mb-1"
                      style={{ color: Colors.textDark }}
                    >
                      Latitude
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={latitude}
                      onChange={(e) => setLatitude(e.target.value)}
                      className="w-full px-3 py-2 border rounded"
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label
                      className="block text-sm font-medium mb-1"
                      style={{ color: Colors.textDark }}
                    >
                      Longitude
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={longitude}
                      onChange={(e) => setLongitude(e.target.value)}
                      className="w-full px-3 py-2 border rounded"
                      style={inputStyle}
                    />
                  </div>
                </div>
              </>
            )}
            <div className="flex flex-wrap gap-4">
              <ImageDropField
                label="Brewery photo"
                bucketHint="brewery-images"
                file={breweryImage}
                onFileChange={setBreweryImage}
                existingSrc={brewery.image_url}
                disabled={saving}
              />
            </div>
          </section>

          <section className="space-y-3">
            <p
              className="text-xs font-semibold uppercase tracking-wide"
              style={{ color: Colors.textSecondary }}
            >
              Hours
            </p>
            <p className="text-xs" style={{ color: Colors.textMuted }}>
              Leave open/close blank for closed days. Use Copy to match the previous day.
            </p>
            <BreweryHoursFields
              dayHours={dayHours}
              onChange={setDayField}
              onCopyFromPrevious={copyHoursFromPreviousDay}
              disabled={saving}
            />
          </section>

          {error ? (
            <p className="text-sm" style={{ color: Colors.error }}>
              {error}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <AdminButton variant="cancel" type="button" onClick={onClose} disabled={saving || deleting}>
              Cancel
            </AdminButton>
            <AdminButton variant="save" type="submit" loading={saving} disabled={deleting}>
              Save
            </AdminButton>
          </div>
        </form>

        {!customerFacing && (
          <div
            className="mt-6 pt-5 border-t"
            style={{ borderColor: Colors.dividerLight }}
          >
            {confirmDelete ? (
              <div className="space-y-3">
                <p className="text-sm font-medium" style={{ color: Colors.error }}>
                  Delete <strong>{brewery.name}</strong>? This will permanently remove the brewery,
                  all its events, beer releases, hours, food trucks, and tap list. This cannot be undone.
                </p>
                <div className="flex gap-2">
                  <AdminButton
                    variant="cancel"
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    disabled={deleting}
                  >
                    Keep brewery
                  </AdminButton>
                  <AdminButton
                    variant="delete"
                    type="button"
                    loading={deleting}
                    onClick={handleDelete}
                  >
                    Yes, delete permanently
                  </AdminButton>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="text-sm underline"
                style={{ color: Colors.error }}
              >
                Delete brewery…
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export function BreweryAdminDetails({
  brewery,
  hours,
  customerFacing = false,
}: {
  brewery: Brewery
  hours: BreweryHours | null
  /** Staff brewery admin: hide UUIDs/coords and non-editable description/amenities. */
  customerFacing?: boolean
}) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [syncingHours, setSyncingHours] = useState(false)
  const [syncHoursMsg, setSyncHoursMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [refreshingImage, setRefreshingImage] = useState(false)
  const [imageLog, setImageLog] = useState<string[]>([])
  const imageLogRef = useRef<HTMLDivElement>(null)
  const amenities = getBreweryAmenities(brewery).filter((a) => a.isAvailable)

  async function handleSyncHoursFromGoogle() {
    setSyncingHours(true)
    setSyncHoursMsg(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) {
        setSyncHoursMsg({ ok: false, text: 'Not authenticated.' })
        return
      }
      const res = await fetch('/api/google-places-hours', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ breweryId: brewery.id }),
      })
      const json = await res.json() as { ok?: boolean; error?: string }
      if (!res.ok || !json.ok) {
        setSyncHoursMsg({ ok: false, text: json.error ?? `HTTP ${res.status}` })
      } else {
        setSyncHoursMsg({ ok: true, text: 'Hours synced from Google.' })
        router.refresh()
      }
    } catch (err) {
      setSyncHoursMsg({ ok: false, text: String(err) })
    } finally {
      setSyncingHours(false)
    }
  }

  async function handleRefreshImage() {
    setRefreshingImage(true)
    setImageLog([])
    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) {
      setImageLog(['Not authenticated.'])
      setRefreshingImage(false)
      return
    }
    try {
      const res = await fetch('/api/brewery-refresh-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ breweryId: brewery.id }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` })) as { error?: string }
        setImageLog([`Error: ${err.error ?? res.status}`])
        return
      }
      const reader = res.body!.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const event = JSON.parse(line.slice(6)) as { type: string; text?: string; level?: string; message?: string }
            if (event.type === 'text') {
              setImageLog(prev => [...prev, event.text ?? ''])
              setTimeout(() => { if (imageLogRef.current) imageLogRef.current.scrollTop = imageLogRef.current.scrollHeight }, 30)
            } else if (event.type === 'done') {
              router.refresh()
            } else if (event.type === 'error') {
              setImageLog(prev => [...prev, `Error: ${event.message}`])
            }
          } catch { /* malformed */ }
        }
      }
    } catch (err) {
      setImageLog(prev => [...prev, `Error: ${String(err)}`])
    } finally {
      setRefreshingImage(false)
    }
  }

  const hourGroups = hours ? groupHours(hours) : []
  const instagramLabel = formatInstagramLabel(brewery.instagram)
  const instagramHref = formatInstagramHref(brewery.instagram)
  const locationLabel = brewery.location?.trim() || null

  if (customerFacing) {
    return (
      <>
        <div
          className="rounded-xl border overflow-hidden"
          style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
        >
          <div className="flex flex-col sm:flex-row gap-5 p-4 sm:p-5">
            <ImagePreview src={brewery.image_url} label="Brewery photo" compact />

            <div className="min-w-0 flex-1 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  {locationLabel ? (
                    <p
                      className="text-xs font-semibold uppercase tracking-wide"
                      style={{ color: Colors.textMuted }}
                    >
                      {locationLabel}
                    </p>
                  ) : null}
                  <p
                    className="text-lg font-semibold"
                    style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
                  >
                    Location details
                  </p>
                </div>
                <AdminButton variant="edit" onClick={() => setEditing(true)}>
                  Edit details & hours
                </AdminButton>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <DetailLine label="Address">{brewery.address || 'Not set'}</DetailLine>
                <DetailLine label="Phone">
                  {brewery.phone ? (
                    <a
                      href={`tel:${brewery.phone.replace(/[^\d+]/g, '')}`}
                      className="hover:underline"
                      style={{ color: Colors.primaryDark }}
                    >
                      {brewery.phone}
                    </a>
                  ) : (
                    'Not set'
                  )}
                </DetailLine>
                <DetailLine label="Instagram">
                  {instagramHref && instagramLabel ? (
                    <a
                      href={instagramHref}
                      target="_blank"
                      rel="noreferrer"
                      className="underline hover:opacity-80"
                      style={{ color: Colors.primaryDark }}
                    >
                      {instagramLabel}
                    </a>
                  ) : (
                    <span style={{ color: Colors.textMuted }}>Not set</span>
                  )}
                </DetailLine>
              </div>

              <div>
                <p
                  className="text-[11px] font-semibold uppercase tracking-wide mb-1.5"
                  style={{ color: Colors.textMuted }}
                >
                  Hours
                </p>
                {hourGroups.length === 0 ? (
                  <p className="text-sm" style={{ color: Colors.textMuted }}>
                    No hours set yet.
                  </p>
                ) : (
                  <ul className="text-sm space-y-1" style={{ color: Colors.textDark }}>
                    {hourGroups.map((group) => (
                      <li
                        key={group.days.join('-')}
                        className="flex flex-wrap items-baseline gap-x-2"
                      >
                        <span className="font-medium" style={{ color: Colors.textSecondary }}>
                          {formatDays(group.days)}
                        </span>
                        <span>
                          {group.open || group.close
                            ? `${formatTime(group.open)} – ${formatTime(group.close)}`
                            : 'Closed'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>

        {editing ? (
          <BrewerySettingsModal
            brewery={brewery}
            hours={hours}
            customerFacing
            onClose={() => setEditing(false)}
            onSaved={() => {
              setEditing(false)
              router.refresh()
            }}
          />
        ) : null}
      </>
    )
  }

  return (
    <>
      <div
        className="border rounded-lg p-4 space-y-3"
        style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p
              className="text-xs font-mono"
              style={{ color: Colors.textSecondary }}
              title="Brewery UUID"
            >
              <span style={{ color: Colors.textMuted }}>UUID · </span>
              {brewery.id}
            </p>
            <p className="text-sm" style={{ color: Colors.textDark }}>
              <span style={{ color: Colors.textSecondary }}>Address · </span>
              {brewery.address}
            </p>
            <p className="text-sm" style={{ color: Colors.textDark }}>
              <span style={{ color: Colors.textSecondary }}>Phone · </span>
              {brewery.phone}
            </p>
            <p className="text-sm" style={{ color: Colors.textDark }}>
              <span style={{ color: Colors.textSecondary }}>Instagram · </span>
              {instagramHref && instagramLabel ? (
                <a
                  href={instagramHref}
                  target="_blank"
                  rel="noreferrer"
                  className="underline hover:opacity-80"
                  style={{ color: Colors.primaryDark }}
                >
                  {instagramLabel}
                </a>
              ) : (
                <span style={{ color: Colors.textMuted }}>Not set</span>
              )}
            </p>
            <p className="text-sm" style={{ color: Colors.textDark }}>
              <span style={{ color: Colors.textSecondary }}>Website · </span>
              {brewery.website ? (
                <a
                  href={brewery.website}
                  target="_blank"
                  rel="noreferrer"
                  className="underline hover:opacity-80"
                  style={{ color: Colors.primaryDark }}
                >
                  {brewery.website}
                </a>
              ) : (
                <span style={{ color: Colors.textMuted }}>Not set</span>
              )}
            </p>
            {brewery.Region ? (
              <p className="text-sm" style={{ color: Colors.textDark }}>
                <span style={{ color: Colors.textSecondary }}>Region · </span>
                {brewery.Region}
              </p>
            ) : null}
            {brewery.latitude != null && brewery.longitude != null ? (
              <p className="text-sm tabular-nums" style={{ color: Colors.textDark }}>
                <span style={{ color: Colors.textSecondary }}>Coords · </span>
                {brewery.latitude}, {brewery.longitude}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <AdminButton variant="edit" onClick={() => setEditing(true)}>
              Edit details & hours
            </AdminButton>
            <AdminButton
              variant="add"
              loading={syncingHours}
              disabled={syncingHours || refreshingImage}
              onClick={handleSyncHoursFromGoogle}
            >
              {syncingHours ? (
                <span className="flex items-center gap-1.5"><AdminSpinner className="h-3 w-3" />Syncing…</span>
              ) : 'Sync hours from Google'}
            </AdminButton>
            <AdminButton
              variant="add"
              loading={refreshingImage}
              disabled={syncingHours || refreshingImage}
              onClick={handleRefreshImage}
            >
              {refreshingImage ? (
                <span className="flex items-center gap-1.5"><AdminSpinner className="h-3 w-3" />Refreshing…</span>
              ) : 'Refresh image from Google'}
            </AdminButton>
          </div>
        </div>
        {syncHoursMsg ? (
          <p className="text-xs" style={{ color: syncHoursMsg.ok ? '#4ade80' : Colors.error }}>
            {syncHoursMsg.text}
          </p>
        ) : null}

        {imageLog.length > 0 && (
          <div
            ref={imageLogRef}
            className="rounded border overflow-y-auto text-xs font-mono"
            style={{
              borderColor: Colors.dividerLight,
              backgroundColor: '#1A1A1A',
              maxHeight: 160,
              padding: '8px 10px',
            }}
          >
            {imageLog.map((line, i) => (
              <div
                key={i}
                style={{ color: line.startsWith('Error') ? '#f87171' : line.includes('updated') ? '#4ade80' : '#d4d4d4' }}
                className="leading-5"
              >
                {line}
              </div>
            ))}
            {refreshingImage && (
              <div className="flex items-center gap-2 mt-1" style={{ color: '#888' }}>
                <AdminSpinner className="h-3 w-3" /><span>working…</span>
              </div>
            )}
          </div>
        )}

        <ImagePreview src={brewery.image_url} label="Brewery image" fullWidth />

        {brewery.description ? (
          <p className="text-sm leading-relaxed" style={{ color: Colors.textSecondary }}>
            {brewery.description}
          </p>
        ) : null}

        {amenities.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {amenities.map((a) => (
              <span
                key={a.key}
                className="text-xs px-2 py-1 border"
                style={{
                  borderColor: Colors.dividerLight,
                  color: Colors.textDark,
                  backgroundColor: Colors.surfaceLight,
                }}
              >
                {a.label}
              </span>
            ))}
          </div>
        ) : null}

        <div>
          <p
            className="text-xs font-semibold uppercase tracking-wide mb-1.5"
            style={{ color: Colors.textSecondary }}
          >
            Hours
          </p>
          {hourGroups.length === 0 ? (
            <p className="text-sm" style={{ color: Colors.textMuted }}>
              No hours set yet.
            </p>
          ) : (
            <ul className="text-sm space-y-0.5" style={{ color: Colors.textDark }}>
              {hourGroups.map((group) => (
                <li key={group.days.join('-')}>
                  <span style={{ color: Colors.textSecondary }}>{formatDays(group.days)} · </span>
                  {group.open || group.close
                    ? `${formatTime(group.open)} – ${formatTime(group.close)}`
                    : 'Closed'}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {editing ? (
        <BrewerySettingsModal
          brewery={brewery}
          hours={hours}
          customerFacing={false}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            router.refresh()
          }}
        />
      ) : null}
    </>
  )
}
