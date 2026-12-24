import { NextRequest } from 'next/server'
import { verifyAdmin, makeEventStream } from '@/lib/crawlerUtils'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

export const maxDuration = 120

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

function padTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`
}

async function findPlaceId(name: string, address: string, apiKey: string): Promise<string | null> {
  try {
    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'places.id,places.businessStatus',
      },
      body: JSON.stringify({ textQuery: `${name} ${address}`, maxResultCount: 1 }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) return null
    const data = await res.json() as { places?: Array<{ id: string; businessStatus?: string }> }
    const place = data.places?.[0]
    if (!place || place.businessStatus === 'CLOSED_PERMANENTLY') return null
    return place.id
  } catch {
    return null
  }
}

async function fetchPlaceHours(placeId: string, apiKey: string): Promise<Record<string, string | null> | null> {
  try {
    const res = await fetch(`https://places.googleapis.com/v1/places/${placeId}`, {
      headers: {
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'regularOpeningHours',
      },
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) return null
    const r = await res.json() as {
      regularOpeningHours?: {
        periods?: Array<{
          open: { day: number; hour: number; minute?: number }
          close?: { day: number; hour: number; minute?: number }
        }>
      }
    }

    const hours: Record<string, string | null> = {}
    for (const d of DAYS) { hours[`${d}_open`] = null; hours[`${d}_close`] = null }

    const periods = r.regularOpeningHours?.periods ?? []
    if (periods.length === 0) return null // no hours data returned

    for (const period of periods) {
      const dayName = DAYS[period.open.day]
      if (!dayName) continue
      hours[`${dayName}_open`] = padTime(period.open.hour, period.open.minute ?? 0)
      if (period.close) hours[`${dayName}_close`] = padTime(period.close.hour, period.close.minute ?? 0)
    }

    return hours
  } catch {
    return null
  }
}

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const apiKey = process.env.GOOGLE_PLACES_API_KEY
  if (!apiKey) return Response.json({ error: 'GOOGLE_PLACES_API_KEY not set' }, { status: 500 })

  const { regionLabel } = (await req.json()) as { regionLabel?: string }
  if (!regionLabel?.trim()) return Response.json({ error: 'regionLabel required' }, { status: 400 })

  const admin = getSupabaseAdmin()
  if (!admin) return Response.json({ error: 'Admin client unavailable' }, { status: 500 })

  return makeEventStream(async (send) => {
    // Fetch all breweries in region
    const { data: breweries, error } = await admin
      .from('breweries')
      .select('id, name, address')
      .ilike('Region', `%${regionLabel}%`)
      .order('name')

    if (error || !breweries) {
      send({ type: 'error', message: error?.message ?? 'Failed to load breweries' })
      send({ type: 'done', eventsAdded: 0, trucksAdded: 0, skipped: 0 })
      return
    }

    send({ type: 'text', text: `Syncing hours for ${breweries.length} breweries…`, level: 'normal' })

    let synced = 0
    let failed = 0

    for (const brewery of breweries) {
      send({ type: 'text', text: `${brewery.name}…`, level: 'muted' })

      const placeId = await findPlaceId(brewery.name, brewery.address, apiKey)
      if (!placeId) {
        send({ type: 'text', text: `  ✗ Not found on Google Places`, level: 'error' })
        failed++
        continue
      }

      const hours = await fetchPlaceHours(placeId, apiKey)
      if (!hours) {
        send({ type: 'text', text: `  ✗ No hours data available`, level: 'error' })
        failed++
        continue
      }

      await admin.from('brewery_hours').delete().eq('brewery_id', brewery.id)
      const { error: insertErr } = await admin.from('brewery_hours').insert({ brewery_id: brewery.id, ...hours })

      if (insertErr) {
        send({ type: 'text', text: `  ✗ Save failed: ${insertErr.message}`, level: 'error' })
        failed++
      } else {
        const openDays = DAYS.filter(d => hours[`${d}_open`] !== null).length
        send({ type: 'text', text: `  ✓ ${openDays} open day${openDays !== 1 ? 's' : ''} saved`, level: 'success' })
        synced++
      }

      // Brief pause to avoid rate-limiting Google Places API
      await new Promise(r => setTimeout(r, 200))
    }

    send({ type: 'text', text: `Done — ${synced} synced, ${failed} failed`, level: synced > 0 ? 'success' : 'normal' })
    send({ type: 'done', eventsAdded: synced, trucksAdded: 0, skipped: failed })
  })
}
