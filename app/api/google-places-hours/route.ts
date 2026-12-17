import { NextRequest } from 'next/server'
import { revalidatePath } from 'next/cache'
import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

export const maxDuration = 30

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

async function verifyAdmin(token: string): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return false

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })

  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return false

  const admin = getSupabaseAdmin()
  if (!admin) return false

  const { data: profile } = await admin
    .from('profiles').select('admin').eq('id', user.id).single()

  return Boolean(profile?.admin)
}

function padTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`
}

/** Search for a place by name + address and return its Google place_id. */
async function findPlaceId(name: string, address: string, apiKey: string): Promise<string | null> {
  const query = `${name} ${address}`
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.businessStatus',
    },
    body: JSON.stringify({ textQuery: query, maxResultCount: 1 }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`Places searchText HTTP ${res.status}`)
  const data = await res.json() as { places?: Array<{ id: string; businessStatus?: string }> }
  const place = data.places?.[0]
  if (!place || place.businessStatus === 'CLOSED_PERMANENTLY') return null
  return place.id
}

/** Fetch opening hours for a place and return a brewery_hours-compatible row. */
async function fetchPlaceHours(placeId: string, apiKey: string): Promise<Record<string, string | null>> {
  const res = await fetch(`https://places.googleapis.com/v1/places/${placeId}`, {
    headers: {
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'regularOpeningHours',
    },
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`Place Details HTTP ${res.status}`)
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

  for (const period of r.regularOpeningHours?.periods ?? []) {
    const dayName = DAYS[period.open.day]
    if (!dayName) continue
    hours[`${dayName}_open`] = padTime(period.open.hour, period.open.minute ?? 0)
    if (period.close) hours[`${dayName}_close`] = padTime(period.close.hour, period.close.minute ?? 0)
  }

  return hours
}

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const { breweryId } = (await req.json()) as { breweryId?: string }
  if (!breweryId?.trim()) return Response.json({ error: 'breweryId is required' }, { status: 400 })

  const apiKey = process.env.GOOGLE_PLACES_API_KEY
  if (!apiKey) return Response.json({ error: 'GOOGLE_PLACES_API_KEY not set' }, { status: 500 })

  const admin = getSupabaseAdmin()
  if (!admin) return Response.json({ error: 'Admin client unavailable' }, { status: 500 })

  // Look up the brewery name + address
  const { data: brewery, error: breweryErr } = await admin
    .from('breweries').select('name, address').eq('id', breweryId).single()

  if (breweryErr || !brewery) return Response.json({ error: 'Brewery not found' }, { status: 404 })

  try {
    const placeId = await findPlaceId(brewery.name, brewery.address, apiKey)
    if (!placeId) return Response.json({ error: 'No matching place found on Google Maps' }, { status: 404 })

    const hours = await fetchPlaceHours(placeId, apiKey)

    const { data: existing } = await admin
      .from('brewery_hours').select('id').eq('brewery_id', breweryId).maybeSingle()

    const { error: upsertErr } = existing
      ? await admin.from('brewery_hours').update(hours).eq('brewery_id', breweryId)
      : await admin.from('brewery_hours').insert({ brewery_id: breweryId, ...hours })

    if (upsertErr) return Response.json({ error: upsertErr.message }, { status: 500 })

    revalidatePath('/admin')
    revalidatePath('/admin/[region]', 'page')
    return Response.json({ ok: true, hours })
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 500 })
  }
}
