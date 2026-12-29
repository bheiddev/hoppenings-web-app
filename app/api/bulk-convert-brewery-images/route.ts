import { NextRequest } from 'next/server'
import sharp from 'sharp'
import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

export const maxDuration = 120

const BUCKET = 'brewery-images'

export type ConvertEvent =
  | { type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error' }
  | { type: 'done'; converted: number; skipped: number }
  | { type: 'error'; message: string }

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
  const { data: profile } = await admin.from('profiles').select('admin').eq('id', user.id).single()
  return Boolean(profile?.admin)
}

/** Extract the storage object path from a Supabase signed URL.
 *  Signed URL format: .../storage/v1/object/sign/{bucket}/{path}?token=...
 *  Public URL format: .../storage/v1/object/public/{bucket}/{path}
 */
function extractStoragePath(url: string): string | null {
  const signedMatch = url.match(/\/object\/sign\/[^/]+\/(.+?)(?:\?|$)/)
  if (signedMatch) return decodeURIComponent(signedMatch[1])
  const publicMatch = url.match(/\/object\/public\/[^/]+\/(.+?)(?:\?|$)/)
  if (publicMatch) return decodeURIComponent(publicMatch[1])
  return null
}

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const { breweryIds } = (await req.json()) as { breweryIds?: string[] }
  if (!breweryIds?.length) return Response.json({ error: 'breweryIds is required' }, { status: 400 })

  const admin = getSupabaseAdmin()
  if (!admin) return Response.json({ error: 'Admin client unavailable' }, { status: 500 })

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      function send(event: ConvertEvent) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }

      try {
        // Load breweries with their current image URLs
        const { data: breweries, error: fetchErr } = await admin
          .from('breweries')
          .select('id, name, image_url')
          .in('id', breweryIds)
        if (fetchErr) throw new Error(fetchErr.message)

        const pngBreweries = (breweries ?? []).filter(
          b => b.image_url && /\.png(\?|$)/i.test(b.image_url)
        )

        send({ type: 'text', text: `${breweries?.length ?? 0} breweries checked — ${pngBreweries.length} PNG(s) found`, level: 'normal' })

        if (pngBreweries.length === 0) {
          send({ type: 'text', text: 'Nothing to convert.', level: 'muted' })
          send({ type: 'done', converted: 0, skipped: (breweries?.length ?? 0) })
          return
        }

        let converted = 0
        let skipped = 0

        for (const brewery of pngBreweries) {
          send({ type: 'text', text: `Converting ${brewery.name}…`, level: 'normal' })
          try {
            // Download the existing PNG
            const res = await fetch(brewery.image_url!, { signal: AbortSignal.timeout(20_000) })
            if (!res.ok) {
              send({ type: 'text', text: `  ✗ Download failed (HTTP ${res.status})`, level: 'error' })
              skipped++
              continue
            }
            const pngBuffer = Buffer.from(await res.arrayBuffer())

            // Convert to WebP
            const webpBuffer = await sharp(pngBuffer).webp({ quality: 90 }).toBuffer()

            // Upload new WebP — derive path from existing path or use breweryId
            const existingPath = extractStoragePath(brewery.image_url!)
            const newPath = existingPath
              ? existingPath.replace(/\.png$/i, '.webp')
              : `${brewery.id}/brewery-${Date.now()}.webp`

            const { error: uploadErr } = await admin.storage
              .from(BUCKET)
              .upload(newPath, webpBuffer, { contentType: 'image/webp', upsert: true })
            if (uploadErr) {
              send({ type: 'text', text: `  ✗ Upload failed: ${uploadErr.message}`, level: 'error' })
              skipped++
              continue
            }

            // Create new signed URL (1 year)
            const { data: signed, error: signErr } = await admin.storage
              .from(BUCKET)
              .createSignedUrl(newPath, 60 * 60 * 24 * 365)
            if (signErr || !signed?.signedUrl) {
              send({ type: 'text', text: `  ✗ Could not sign URL`, level: 'error' })
              skipped++
              continue
            }

            // Update brewery record
            const { error: updateErr } = await admin
              .from('breweries')
              .update({ image_url: signed.signedUrl })
              .eq('id', brewery.id)
            if (updateErr) {
              send({ type: 'text', text: `  ✗ DB update failed: ${updateErr.message}`, level: 'error' })
              skipped++
              continue
            }

            // Delete old PNG from storage (best-effort)
            if (existingPath && existingPath !== newPath) {
              await admin.storage.from(BUCKET).remove([existingPath])
            }

            const savedKB = Math.round((pngBuffer.length - webpBuffer.length) / 1024)
            send({ type: 'text', text: `  ✓ ${brewery.name} — saved ~${savedKB} KB`, level: 'success' })
            converted++
          } catch (err) {
            send({ type: 'text', text: `  ✗ ${brewery.name}: ${String(err)}`, level: 'error' })
            skipped++
          }
        }

        send({ type: 'text', text: `Done — ${converted} converted, ${skipped} failed/skipped`, level: 'success' })
        send({ type: 'done', converted, skipped })
      } catch (err) {
        send({ type: 'error', message: String(err) })
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  })
}
