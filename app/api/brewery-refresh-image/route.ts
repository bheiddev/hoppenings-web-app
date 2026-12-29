import { NextRequest } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import OpenAI, { toFile } from 'openai'
import sharp from 'sharp'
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

function buildImagePrompt(breweryName: string, neighborhood: string, region: string): string {
  return (
    `Redraw this photo as a bold flat graphic illustration — like a vintage screen print or retro travel poster. ` +
    `Preserve the building's exact architecture, proportions, layout, and any visible signage so the location is clearly recognizable. ` +
    `Simplify details into clean flat color-blocked shapes with strong graphic edges. ` +
    `Reduce the scene to 4–5 colors; deepen and saturate the palette while keeping it grounded in the original photo's tones. ` +
    `People and foliage become bold simplified silhouettes. Sky becomes a solid or two-tone flat field. ` +
    `Keep the same perspective and composition as the photo. ` +
    `No soft brushwork, no watercolor texture, no painterly strokes. ` +
    `Do not add fictional elements or replace any part of the scene with generic brewery imagery.`
  )
}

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

/** Download up to `count` Google Places photos as raw buffers. */
async function fetchPlacePhotoBuffers(placeId: string, apiKey: string, count = 6): Promise<Buffer[]> {
  const detailRes = await fetch(`https://places.googleapis.com/v1/places/${placeId}`, {
    headers: { 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': 'photos' },
    signal: AbortSignal.timeout(10_000),
  })
  if (!detailRes.ok) return []

  const detail = await detailRes.json() as { photos?: Array<{ name: string }> }
  const photoNames = (detail.photos ?? []).slice(0, count).map(p => p.name)

  const buffers: Buffer[] = []
  for (const photoName of photoNames) {
    try {
      const photoRes = await fetch(
        `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=1024&key=${apiKey}`,
        { redirect: 'follow', signal: AbortSignal.timeout(15_000) },
      )
      if (!photoRes.ok) continue
      buffers.push(Buffer.from(await photoRes.arrayBuffer()))
    } catch { /* skip */ }
  }
  return buffers
}

function detectMediaType(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' {
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png'
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg'
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) return 'image/webp'
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'image/gif'
  return 'image/jpeg'
}

/** Use Claude Haiku Vision to pick the best photo. */
async function selectBestPhoto(
  buffers: Buffer[],
  breweryName: string,
  anthropic: Anthropic,
  onLog: (text: string) => void,
): Promise<number> {
  const candidates = buffers.slice(0, 5)
  if (candidates.length === 1) return 0

  const labeledContent: Anthropic.ContentBlockParam[] = []
  for (let i = 0; i < candidates.length; i++) {
    labeledContent.push({ type: 'text', text: `Photo ${i + 1}:` })
    labeledContent.push({
      type: 'image',
      source: {
        type: 'base64',
        media_type: detectMediaType(candidates[i]),
        data: candidates[i].toString('base64'),
      },
    })
  }

  try {
    const response = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 200,
      messages: [{
        role: 'user',
        content: [
          ...labeledContent,
          {
            type: 'text',
            text: `These ${candidates.length} images are labeled Photo 1 through Photo ${candidates.length} — Google Places photos for "${breweryName}".\n\n` +
              `Pick the single most visually compelling photo using this priority:\n` +
              `1. BEST: Exterior shot showing the full building facade — especially with interesting architecture, signage, murals, or character.\n` +
              `2. GREAT: Interior bar shot showing the taproom, taps, bar counter, or the overall vibe.\n` +
              `3. OK: Any interior shot that clearly shows the space.\n` +
              `4. REJECT: food close-ups, beer glasses only, food trucks, logo/sign close-ups, menus, parking lots.\n\n` +
              `Reply with ONLY: PHOTO: [number]`,
          },
        ],
      }],
    })
    const text = response.content[0]?.type === 'text' ? response.content[0].text.trim() : ''
    onLog(`  Claude selected: ${text}`)
    const m = text.match(/PHOTO:\s*(\d+)/i)
    const idx = m ? parseInt(m[1], 10) - 1 : 0
    return idx >= 0 && idx < candidates.length ? idx : 0
  } catch (err) {
    onLog(`  photo selection failed: ${String(err)}`)
    return 0
  }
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
  if (!process.env.OPENAI_API_KEY) return Response.json({ error: 'OPENAI_API_KEY not set' }, { status: 500 })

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
        const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY!, timeout: 240_000 })

        // 1. Look up brewery
        const { data: brewery } = await admin
          .from('breweries')
          .select('name, address, location, Region')
          .eq('id', breweryId)
          .single()
        if (!brewery) { send({ type: 'error', message: 'Brewery not found' }); return }
        send({ type: 'text', text: `Finding ${brewery.name} on Google Places…`, level: 'normal' })

        // 2. Find place ID
        const placeId = await findPlaceId(brewery.name, brewery.address, apiKey)
        if (!placeId) { send({ type: 'error', message: 'No matching place found on Google Maps' }); return }
        send({ type: 'text', text: `  place ID: ${placeId}`, level: 'muted' })

        // 3. Download photos
        send({ type: 'text', text: 'Downloading photos from Google Places…', level: 'normal' })
        const buffers = await fetchPlacePhotoBuffers(placeId, apiKey, 6)
        if (buffers.length === 0) { send({ type: 'error', message: 'No photos found for this place' }); return }
        send({ type: 'text', text: `  downloaded ${buffers.length} photo(s)`, level: 'muted' })

        // 4. Claude picks best
        send({ type: 'text', text: `Asking Claude to pick best of ${buffers.length} photo(s)…`, level: 'normal' })
        const bestIdx = await selectBestPhoto(buffers, brewery.name, anthropic, (t) => send({ type: 'text', text: t, level: 'muted' }))
        const bestBuffer = buffers[bestIdx]
        send({ type: 'text', text: `  selected photo ${bestIdx + 1}`, level: 'muted' })

        // 5. Stylize with OpenAI images.edit
        const neighborhood = (brewery.location as string | null) ?? (brewery.Region as string | null) ?? ''
        const region = (brewery.Region as string | null) ?? ''
        const prompt = buildImagePrompt(brewery.name, neighborhood, region)
        send({ type: 'text', text: 'Generating stylized illustration…', level: 'normal' })

        const imageFile = await toFile(bestBuffer, 'brewery.jpg', { type: 'image/jpeg' })
        const gen = await openai.images.edit({
          model: 'gpt-image-2.6-flare' as 'dall-e-3',
          prompt,
          image: imageFile as never,
          n: 1,
          size: '1024x1024' as never,
        })

        const b64 = gen.data?.[0]?.b64_json
        const tempUrl = gen.data?.[0]?.url
        if (!b64 && !tempUrl) { send({ type: 'error', message: 'No image returned from OpenAI' }); return }

        const rawBuffer = b64
          ? Buffer.from(b64, 'base64')
          : Buffer.from(await (await fetch(tempUrl!)).arrayBuffer())

        send({ type: 'text', text: 'Converting to WebP…', level: 'muted' })
        const imgBuffer = await sharp(rawBuffer).webp({ quality: 90 }).toBuffer()

        // 6. Upload stylized image to storage
        send({ type: 'text', text: 'Uploading to storage…', level: 'normal' })
        const path = `${breweryId}/brewery-${Date.now()}.webp`
        const { error: uploadErr } = await admin.storage.from(BUCKET).upload(path, imgBuffer, {
          contentType: 'image/webp',
          upsert: true,
        })
        if (uploadErr) { send({ type: 'error', message: `Upload failed: ${uploadErr.message}` }); return }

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
