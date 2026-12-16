import { NextRequest } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

export const maxDuration = 120

const BUCKET = 'brewery-images'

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

export type BreweryRefreshImageEvent =
  | { type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error' }
  | { type: 'done'; imageUrl: string }
  | { type: 'error'; message: string }

/** Find Google Places ID for a brewery by name + address. */
async function findPlaceId(name: string, address: string, apiKey: string): Promise<string | null> {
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
  if (!res.ok) throw new Error(`Places searchText HTTP ${res.status}`)
  const data = await res.json() as { places?: Array<{ id: string; businessStatus?: string }> }
  const place = data.places?.[0]
  if (!place || place.businessStatus === 'CLOSED_PERMANENTLY') return null
  return place.id
}

/** Fetch the photo resource names for a place (up to maxPhotos). */
async function fetchPhotoNames(placeId: string, apiKey: string, maxPhotos: number): Promise<string[]> {
  const res = await fetch(`https://places.googleapis.com/v1/places/${placeId}`, {
    headers: {
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'photos',
    },
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`Place details HTTP ${res.status}`)
  const data = await res.json() as { photos?: Array<{ name: string }> }
  return (data.photos ?? []).slice(0, maxPhotos).map(p => p.name)
}

/** Download a Google Places photo and return its bytes + mime type. */
async function downloadPlacePhoto(
  photoName: string,
  apiKey: string,
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const url = `https://places.googleapis.com/v1/${photoName}/media?maxHeightPx=1600&maxWidthPx=1600&skipHttpRedirect=true&key=${apiKey}`
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) return null
  const json = await res.json() as { photoUri?: string }
  if (!json.photoUri) return null

  const imgRes = await fetch(json.photoUri, { signal: AbortSignal.timeout(15_000) })
  if (!imgRes.ok) return null
  const mimeType = imgRes.headers.get('content-type') ?? 'image/jpeg'
  const buffer = Buffer.from(await imgRes.arrayBuffer())
  return { buffer, mimeType }
}

/** Use Claude Vision to pick the index of the best brewery/taproom photo. */
async function pickBestPhoto(
  photos: Array<{ buffer: Buffer; mimeType: string }>,
  anthropic: Anthropic,
): Promise<number> {
  if (photos.length === 1) return 0

  const imageBlocks: Anthropic.ImageBlockParam[] = photos.map(p => ({
    type: 'image',
    source: {
      type: 'base64',
      media_type: p.mimeType as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
      data: p.buffer.toString('base64'),
    },
  }))

  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 100,
    messages: [{
      role: 'user',
      content: [
        ...imageBlocks,
        {
          type: 'text',
          text:
            `You are choosing the best hero photo for a brewery website. These are ${photos.length} Google Places photos numbered 1 to ${photos.length}.\n` +
            `Pick the single best one: prefer interior taproom shots or appealing exterior shots — good lighting, no people blocking the space, visually inviting. Avoid blurry, dark, or food-only shots.\n` +
            `Reply with ONLY the number (1–${photos.length}). Nothing else.`,
        },
      ],
    }],
  })

  const raw = response.content[0]?.type === 'text' ? response.content[0].text.trim() : '1'
  const picked = parseInt(raw, 10)
  if (Number.isNaN(picked) || picked < 1 || picked > photos.length) return 0
  return picked - 1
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
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ error: 'ANTHROPIC_API_KEY not set' }, { status: 500 })

  const admin = getSupabaseAdmin()
  if (!admin) return Response.json({ error: 'Admin client unavailable' }, { status: 500 })

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      function send(event: BreweryRefreshImageEvent) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }

      try {
        const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })

        // 1. Look up brewery
        const { data: brewery } = await admin.from('breweries').select('name, address').eq('id', breweryId).single()
        if (!brewery) { send({ type: 'error', message: 'Brewery not found' }); return }
        send({ type: 'text', text: `Finding ${brewery.name} on Google Places…`, level: 'normal' })

        // 2. Find place ID
        const placeId = await findPlaceId(brewery.name, brewery.address, apiKey)
        if (!placeId) { send({ type: 'error', message: 'No matching place found on Google Maps' }); return }
        send({ type: 'text', text: `  place ID: ${placeId}`, level: 'muted' })

        // 3. Get photo references (up to 5)
        send({ type: 'text', text: 'Fetching photo list…', level: 'normal' })
        const photoNames = await fetchPhotoNames(placeId, apiKey, 5)
        if (photoNames.length === 0) { send({ type: 'error', message: 'No photos found for this place' }); return }
        send({ type: 'text', text: `  found ${photoNames.length} photo(s)`, level: 'muted' })

        // 4. Download photos in parallel
        send({ type: 'text', text: 'Downloading photos…', level: 'normal' })
        const downloaded = await Promise.all(photoNames.map(n => downloadPlacePhoto(n, apiKey)))
        const photos = downloaded.filter((p): p is { buffer: Buffer; mimeType: string } => p !== null)
        if (photos.length === 0) { send({ type: 'error', message: 'Failed to download any photos' }); return }
        send({ type: 'text', text: `  downloaded ${photos.length} photo(s)`, level: 'muted' })

        // 5. Ask Claude to pick the best
        send({ type: 'text', text: `Asking Claude to pick the best of ${photos.length} photo(s)…`, level: 'normal' })
        const bestIdx = await pickBestPhoto(photos, anthropic)
        const best = photos[bestIdx]
        send({ type: 'text', text: `  selected photo ${bestIdx + 1}`, level: 'muted' })

        // 6. Upload to Supabase storage
        send({ type: 'text', text: 'Uploading to storage…', level: 'normal' })
        const ext = best.mimeType.includes('png') ? 'png' : best.mimeType.includes('webp') ? 'webp' : 'jpg'
        const path = `${breweryId}/google-${Date.now()}.${ext}`
        const { error: uploadErr } = await admin.storage.from(BUCKET).upload(path, best.buffer, {
          contentType: best.mimeType,
          upsert: true,
        })
        if (uploadErr) { send({ type: 'error', message: `Upload failed: ${uploadErr.message}` }); return }

        // Signed URL (1 year) since the bucket is private
        const { data: signed, error: signErr } = await admin.storage
          .from(BUCKET).createSignedUrl(path, 60 * 60 * 24 * 365)
        if (signErr || !signed?.signedUrl) {
          send({ type: 'error', message: `Could not sign URL: ${signErr?.message}` }); return
        }

        // 7. Update brewery record
        const { error: updateErr } = await admin.from('breweries')
          .update({ image_url: signed.signedUrl }).eq('id', breweryId)
        if (updateErr) { send({ type: 'error', message: `DB update failed: ${updateErr.message}` }); return }

        send({ type: 'text', text: 'Image updated!', level: 'success' })
        send({ type: 'done', imageUrl: signed.signedUrl })
      } catch (err) {
        send({ type: 'error', message: String(err) })
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' },
  })
}
