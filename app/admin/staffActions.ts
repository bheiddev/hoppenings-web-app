'use server'

import { assertCanAccessStaffBrewery } from '@/lib/auth/staffBreweryContext'
import { getProfileFromAccessToken } from '@/lib/auth/breweryEditorAccess'
import {
  emptyCouponsTapTrackersResult,
  getCouponsTapTrackersOverview,
} from '@/lib/adminCouponsTapTrackers'
import {
  emptyBreweryVisitsResult,
  getBreweryVisitsOverview,
  type BreweryVisitsResult,
} from '@/lib/adminBreweryVisits'
import {
  getBreweriesWithEvents,
  type BreweryWithData,
} from '@/lib/breweriesEventsRegions'
import {
  getBreweryMobileAnalyticsSummary,
  type BreweryMobileAnalyticsResult,
} from '@/lib/ga4'
import {
  getStaffSeoAnalyticsSummary,
  toSeoResultShape,
} from '@/lib/staffSeoAnalytics'
import type { SeoAnalyticsResult } from '@/lib/gsc'
import type { CouponsTapTrackersResult } from '@/lib/adminCouponsTapTrackers'
import {
  getServerActionClient,
  getServerReadClient,
  getServerUserClient,
} from '@/lib/supabaseServer'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { generateBrewerySlug } from '@/lib/slug'
import { sendAdminPushNotification } from '@/app/admin/actions'
import {
  brandingFromRow,
  emptyBreweryAdminBranding,
  normalizeHexColor,
  type BreweryAdminBranding,
} from '@/lib/breweryAdminBranding'

const BRAND_ASSETS_BUCKET = 'brand-assets'

async function requireToken(accessToken: string | null | undefined) {
  const access = await getProfileFromAccessToken(accessToken)
  if (!access.ok) return access
  return access
}

export async function fetchStaffBreweryVisits(opts: {
  accessToken: string
  breweryIds: string[]
}): Promise<BreweryVisitsResult> {
  const ids = [...new Set(opts.breweryIds.map((id) => id.trim()).filter(Boolean))]
  if (ids.length === 0) return emptyBreweryVisitsResult('No brewery selected')

  for (const breweryId of ids) {
    const gate = await assertCanAccessStaffBrewery(breweryId, opts.accessToken)
    if (!gate.ok) return emptyBreweryVisitsResult(gate.error)
  }

  return getBreweryVisitsOverview({
    breweryIds: ids,
    confirmedOnly: true,
  })
}

export async function fetchStaffMobileAnalytics(opts: {
  accessToken: string
  breweryId: string
}): Promise<BreweryMobileAnalyticsResult> {
  const gate = await assertCanAccessStaffBrewery(opts.breweryId, opts.accessToken)
  if (!gate.ok) return { ok: false, error: gate.error }

  const client = getServerReadClient()
  const { data: brewery, error } = await client
    .from('breweries')
    .select('name, location')
    .eq('id', opts.breweryId)
    .maybeSingle()

  if (error || !brewery?.name) {
    return { ok: false, error: error?.message || 'Brewery not found' }
  }

  return getBreweryMobileAnalyticsSummary(String(brewery.name), {
    location: (brewery.location as string | null) ?? null,
  })
}

export async function fetchStaffSeoAnalytics(opts: {
  accessToken: string
  breweryId: string
}): Promise<SeoAnalyticsResult & { note?: string }> {
  const gate = await assertCanAccessStaffBrewery(opts.breweryId, opts.accessToken)
  if (!gate.ok) return { ok: false, error: gate.error }

  const client = getServerReadClient()
  const { data: brewery, error } = await client
    .from('breweries')
    .select('id, name, Region, latitude, longitude, location')
    .eq('id', opts.breweryId)
    .maybeSingle()

  if (error || !brewery) {
    return { ok: false, error: error?.message || 'Brewery not found' }
  }

  const ref = {
    id: String(brewery.id),
    name: String(brewery.name || 'Brewery'),
    region: (brewery.Region as string | null) ?? null,
    latitude: (brewery.latitude as number | null) ?? null,
    longitude: (brewery.longitude as number | null) ?? null,
    slug: generateBrewerySlug(
      String(brewery.name || ''),
      (brewery.location as string | null) ?? null,
      String(brewery.id),
    ),
  }

  const staff = await getStaffSeoAnalyticsSummary(ref)
  const shaped = toSeoResultShape(staff)
  if (!shaped.ok) return shaped
  return { ...shaped, note: staff.ok ? staff.data.note : undefined }
}

export async function fetchStaffCouponsTapTrackers(opts: {
  accessToken: string
  /** One or more staff locations — use all assigned ids for an aggregated “All” view. */
  breweryIds: string[]
}): Promise<CouponsTapTrackersResult> {
  const ids = [...new Set(opts.breweryIds.map((id) => id.trim()).filter(Boolean))]
  if (ids.length === 0) return emptyCouponsTapTrackersResult('No brewery selected')

  for (const breweryId of ids) {
    const gate = await assertCanAccessStaffBrewery(breweryId, opts.accessToken)
    if (!gate.ok) return emptyCouponsTapTrackersResult(gate.error)
  }

  return getCouponsTapTrackersOverview(ids)
}

export async function fetchStaffBreweryContent(opts: {
  accessToken: string
  breweryIds: string[]
}): Promise<{ rows: BreweryWithData[]; error: string | null }> {
  const ids = [...new Set(opts.breweryIds.map((id) => id.trim()).filter(Boolean))]
  if (ids.length === 0) return { rows: [], error: 'No brewery selected' }

  for (const breweryId of ids) {
    const gate = await assertCanAccessStaffBrewery(breweryId, opts.accessToken)
    if (!gate.ok) return { rows: [], error: gate.error }
  }

  try {
    const rows = await getBreweriesWithEvents({ breweryIds: ids })
    return { rows, error: null }
  } catch (err) {
    return {
      rows: [],
      error: err instanceof Error ? err.message : 'Failed to load brewery content',
    }
  }
}

export type PushRequestRow = {
  id: string
  breweryId: string
  breweryName: string
  title: string
  body: string
  status: string
  requestedBy: string
  requesterEmail: string | null
  reviewedBy: string | null
  reviewedAt: string | null
  reviewNote: string | null
  sendError: string | null
  createdAt: string
}

export async function submitStaffPushRequest(opts: {
  accessToken: string
  breweryId: string
  title: string
  body: string
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const gate = await assertCanAccessStaffBrewery(opts.breweryId, opts.accessToken)
  if (!gate.ok) return { ok: false, error: gate.error }
  if (gate.isContentAdmin) {
    // Platform admins should use the immediate send UI; still allow insert if desired.
  }

  const title = opts.title.trim()
  const body = opts.body.trim()
  if (!title) return { ok: false, error: 'Title is required' }
  if (!body) return { ok: false, error: 'Body is required' }

  const client = getServerActionClient(opts.accessToken)
  const { data, error } = await client
    .from('push_notification_requests')
    .insert({
      brewery_id: opts.breweryId,
      title,
      body,
      status: 'pending',
      requested_by: gate.userId,
    })
    .select('id')
    .single()

  if (error) return { ok: false, error: error.message }
  return { ok: true, id: String(data.id) }
}

export async function listPushNotificationRequests(opts: {
  accessToken: string
  breweryId?: string | null
  pendingOnly?: boolean
}): Promise<{ rows: PushRequestRow[]; error: string | null }> {
  const access = await requireToken(opts.accessToken)
  if (!access.ok) return { rows: [], error: access.error }

  const client = getServerActionClient(opts.accessToken)
  let query = client
    .from('push_notification_requests')
    .select(
      `
      id,
      brewery_id,
      title,
      body,
      status,
      requested_by,
      reviewed_by,
      reviewed_at,
      review_note,
      send_error,
      created_at,
      breweries ( name ),
      requester:profiles!push_notification_requests_requested_by_fkey ( email )
    `,
    )
    .order('created_at', { ascending: false })
    .limit(100)

  if (opts.pendingOnly) query = query.eq('status', 'pending')
  if (opts.breweryId) query = query.eq('brewery_id', opts.breweryId)

  if (!access.profile.admin) {
    if (!access.profile.brewery_admin) {
      return { rows: [], error: 'Not authorized' }
    }
    if (opts.breweryId) {
      const gate = await assertCanAccessStaffBrewery(opts.breweryId, opts.accessToken)
      if (!gate.ok) return { rows: [], error: gate.error }
    } else if (access.profile.staff_brewery_id) {
      query = query.eq('brewery_id', access.profile.staff_brewery_id)
    }
  }

  const { data, error } = await query
  if (error) return { rows: [], error: error.message }

  const rows: PushRequestRow[] = (data ?? []).map((row) => {
    const brewery = row.breweries as { name?: string } | { name?: string }[] | null
    const breweryName = Array.isArray(brewery)
      ? brewery[0]?.name
      : brewery?.name
    const requester = row.requester as { email?: string } | { email?: string }[] | null
    const requesterEmail = Array.isArray(requester)
      ? requester[0]?.email ?? null
      : requester?.email ?? null

    return {
      id: String(row.id),
      breweryId: String(row.brewery_id),
      breweryName: breweryName || 'Brewery',
      title: String(row.title),
      body: String(row.body),
      status: String(row.status),
      requestedBy: String(row.requested_by),
      requesterEmail,
      reviewedBy: row.reviewed_by ? String(row.reviewed_by) : null,
      reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
      reviewNote: row.review_note ? String(row.review_note) : null,
      sendError: row.send_error ? String(row.send_error) : null,
      createdAt: String(row.created_at),
    }
  })

  return { rows, error: null }
}

export async function reviewPushNotificationRequest(opts: {
  accessToken: string
  requestId: string
  decision: 'approve' | 'reject'
  reviewNote?: string
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const access = await requireToken(opts.accessToken)
  if (!access.ok) return { ok: false, error: access.error }
  if (!access.profile.admin) return { ok: false, error: 'Only platform admins can review push requests' }

  const client = getServerActionClient(opts.accessToken)
  const { data: row, error: loadError } = await client
    .from('push_notification_requests')
    .select('id, title, body, status')
    .eq('id', opts.requestId)
    .maybeSingle()

  if (loadError || !row) return { ok: false, error: loadError?.message || 'Request not found' }
  if (row.status !== 'pending') return { ok: false, error: 'Request is not pending' }

  if (opts.decision === 'reject') {
    const { error } = await client
      .from('push_notification_requests')
      .update({
        status: 'rejected',
        reviewed_by: access.userId,
        reviewed_at: new Date().toISOString(),
        review_note: opts.reviewNote?.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', opts.requestId)
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  }

  const send = await sendAdminPushNotification({
    title: String(row.title),
    body: String(row.body),
  })

  const { error } = await client
    .from('push_notification_requests')
    .update({
      status: send.ok ? 'sent' : 'failed',
      reviewed_by: access.userId,
      reviewed_at: new Date().toISOString(),
      review_note: opts.reviewNote?.trim() || null,
      send_error: send.ok ? null : send.error,
      updated_at: new Date().toISOString(),
    })
    .eq('id', opts.requestId)

  if (error) return { ok: false, error: error.message }
  if (!send.ok) return { ok: false, error: send.error || 'Push send failed' }
  return { ok: true }
}

export async function fetchStaffBreweryBranding(opts: {
  accessToken: string
  breweryId: string
}): Promise<{ ok: true; branding: BreweryAdminBranding } | { ok: false; error: string }> {
  const gate = await assertCanAccessStaffBrewery(opts.breweryId, opts.accessToken)
  if (!gate.ok) return { ok: false, error: gate.error }

  const client = getServerReadClient()
  const { data, error } = await client
    .from('brewery_admin_branding')
    .select('*')
    .eq('brewery_id', opts.breweryId)
    .maybeSingle()

  if (error) {
    // Table may not be applied yet — treat as empty brand so the UI still works.
    if (/does not exist|schema cache/i.test(error.message)) {
      return { ok: true, branding: emptyBreweryAdminBranding(opts.breweryId) }
    }
    return { ok: false, error: error.message }
  }

  return {
    ok: true,
    branding: data
      ? brandingFromRow(data as Record<string, unknown>)
      : emptyBreweryAdminBranding(opts.breweryId),
  }
}

export async function saveStaffBreweryBranding(opts: {
  accessToken: string
  breweryId: string
  primaryColor: string | null
  secondaryColor: string | null
  accentColor: string | null
  highlightColor: string | null
  logoUrl: string | null
  logoOnDarkUrl: string | null
}): Promise<{ ok: true; branding: BreweryAdminBranding } | { ok: false; error: string }> {
  const gate = await assertCanAccessStaffBrewery(opts.breweryId, opts.accessToken)
  if (!gate.ok) return { ok: false, error: gate.error }

  const primaryColor = normalizeHexColor(opts.primaryColor)
  const secondaryColor = normalizeHexColor(opts.secondaryColor)
  const accentColor = normalizeHexColor(opts.accentColor)
  const highlightColor = normalizeHexColor(opts.highlightColor)
  const logoUrl = opts.logoUrl?.trim() || null
  const logoOnDarkUrl = opts.logoOnDarkUrl?.trim() || null

  // Prefer service role; else caller's JWT so auth.uid() works with RLS.
  const client = getSupabaseAdmin() ?? getServerUserClient(opts.accessToken)
  const payload = {
    brewery_id: opts.breweryId,
    primary_color: primaryColor,
    secondary_color: secondaryColor,
    accent_color: accentColor,
    highlight_color: highlightColor,
    logo_url: logoUrl,
    logo_on_dark_url: logoOnDarkUrl,
    updated_at: new Date().toISOString(),
  }

  const { data, error } = await client
    .from('brewery_admin_branding')
    .upsert(payload, { onConflict: 'brewery_id' })
    .select('*')
    .single()

  if (error) {
    if (/does not exist|schema cache/i.test(error.message)) {
      return {
        ok: false,
        error: 'Brand saving isn’t available yet. Please contact Hoppenings support.',
      }
    }
    if (/row-level security|rls/i.test(error.message)) {
      return {
        ok: false,
        error:
          'Couldn’t save brand (permissions). Re-run sql/brewery_admin_branding.sql in Supabase, or set SUPABASE_SERVICE_ROLE_KEY locally.',
      }
    }
    return { ok: false, error: error.message }
  }

  return {
    ok: true,
    branding: data
      ? brandingFromRow(data as Record<string, unknown>)
      : {
          breweryId: opts.breweryId,
          primaryColor,
          secondaryColor,
          accentColor,
          highlightColor,
          logoUrl,
          logoOnDarkUrl,
          updatedAt: payload.updated_at,
        },
  }
}

/** Upload a brewery-admin logo (service role when available, else caller JWT + storage RLS). */
export async function uploadStaffBreweryBrandLogo(opts: {
  accessToken: string
  breweryId: string
  slot: 'logo' | 'logoDark'
  fileName: string
  contentType: string
  bytesBase64: string
}): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const gate = await assertCanAccessStaffBrewery(opts.breweryId, opts.accessToken)
  if (!gate.ok) return { ok: false, error: gate.error }

  const name = opts.fileName.toLowerCase()
  const type = (opts.contentType || '').toLowerCase()
  if (
    type !== 'image/png' &&
    type !== 'image/svg+xml' &&
    type !== 'image/jpeg' &&
    type !== 'image/jpg' &&
    !/\.(png|svg|jpe?g)$/.test(name)
  ) {
    return { ok: false, error: 'Logos must be PNG, SVG, or JPEG' }
  }

  const ext = name.endsWith('.svg')
    ? 'svg'
    : name.endsWith('.png') || type === 'image/png'
      ? 'png'
      : 'jpg'
  const path = `brewery-admin/${opts.breweryId}/${opts.slot}-${Date.now()}.${ext}`
  const bytes = Buffer.from(opts.bytesBase64, 'base64')
  if (bytes.length > 2.5 * 1024 * 1024) {
    return { ok: false, error: 'Logo must be under 2.5 MB' }
  }

  const contentType =
    type ||
    (ext === 'svg' ? 'image/svg+xml' : ext === 'png' ? 'image/png' : 'image/jpeg')

  const client = getSupabaseAdmin() ?? getServerUserClient(opts.accessToken)
  const { error } = await client.storage.from(BRAND_ASSETS_BUCKET).upload(path, bytes, {
    contentType,
    upsert: false,
  })
  if (error) {
    if (/row-level security|rls|policy/i.test(error.message)) {
      return {
        ok: false,
        error:
          'Couldn’t upload logo (storage permissions). Re-run sql/brewery_admin_branding.sql in Supabase, or set SUPABASE_SERVICE_ROLE_KEY locally.',
      }
    }
    return { ok: false, error: error.message }
  }

  const { data } = client.storage.from(BRAND_ASSETS_BUCKET).getPublicUrl(path)
  return { ok: true, url: data.publicUrl }
}
