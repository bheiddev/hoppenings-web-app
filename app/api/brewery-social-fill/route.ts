import { NextRequest } from 'next/server'

export const maxDuration = 300

import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

/** Verify the bearer token belongs to a platform admin. */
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
    .from('profiles')
    .select('admin')
    .eq('id', user.id)
    .single()

  return Boolean(profile?.admin)
}

// ── Google Places helpers ──────────────────────────────────────────────────────

async function searchPlaceByName(
  name: string,
  region: string,
  googleKey: string,
): Promise<string | null> {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': googleKey,
      'X-Goog-FieldMask': 'places.id,places.displayName,places.businessStatus',
    },
    body: JSON.stringify({
      textQuery: `${name} brewery ${region}`,
      maxResultCount: 3,
    }),
  })
  if (!res.ok) return null
  const data = (await res.json()) as {
    places?: Array<{ id: string; displayName?: { text: string }; businessStatus?: string }>
  }
  const place = (data.places ?? []).find(p => p.businessStatus !== 'CLOSED_PERMANENTLY')
  return place?.id ?? null
}

async function getPlaceWebsite(placeId: string, googleKey: string): Promise<string | null> {
  const res = await fetch(`https://places.googleapis.com/v1/places/${placeId}`, {
    headers: {
      'X-Goog-Api-Key': googleKey,
      'X-Goog-FieldMask': 'websiteUri',
    },
  })
  if (!res.ok) return null
  const data = (await res.json()) as { websiteUri?: string }
  return data.websiteUri ?? null
}

async function fetchInstagramFromPage(url: string): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10_000)
  let res: Response
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' },
      redirect: 'follow',
      signal: controller.signal,
    })
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
  if (!res.ok) return null
  const html = await res.text()
  const igMatches = [...html.matchAll(/instagram\.com\/([A-Za-z0-9_.]{1,30})\b/g)]
  const handles = [
    ...new Set(
      igMatches
        .map(m => m[1])
        .filter(h => !['p', 'reel', 'stories', 'explore', 'accounts', 'shoppingbag'].includes(h)),
    ),
  ]
  return handles[0] ?? null
}

export type SocialFillEvent =
  | { type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error' }
  | { type: 'brewery_updated'; name: string; instagram: string | null; website: string | null }
  | { type: 'done'; updated: number }
  | { type: 'error'; message: string }

export async function POST(req: NextRequest) {
  // ── Auth ──────────────────────────────────────────────────────────────────
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  // ── Parse body ────────────────────────────────────────────────────────────
  const { region } = (await req.json()) as { region?: string }
  if (!region?.trim()) return Response.json({ error: 'region is required' }, { status: 400 })

  // ── Env check ─────────────────────────────────────────────────────────────
  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    process.env.service_role ??
    process.env.SERVICE_ROLE

  const googleKey = process.env.GOOGLE_PLACES_API_KEY
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL

  if (!googleKey || !supabaseUrl || !serviceKey) {
    return Response.json({ error: 'Missing server env vars' }, { status: 500 })
  }

  // ── SSE stream ────────────────────────────────────────────────────────────
  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      function send(event: SocialFillEvent) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }

      try {
        const supabase = createClient(supabaseUrl, serviceKey)

        // Fetch breweries in region with null instagram OR null website
        const { data: breweries, error: fetchError } = await supabase
          .from('breweries')
          .select('id, name, instagram, website')
          .eq('Region', region)
          .or('instagram.is.null,website.is.null')
          .order('name')

        if (fetchError) throw new Error(fetchError.message)
        if (!breweries || breweries.length === 0) {
          send({ type: 'text', text: `No breweries in ${region} with missing instagram or website.`, level: 'muted' })
          send({ type: 'done', updated: 0 })
          return
        }

        send({ type: 'text', text: `Found ${breweries.length} breweries with missing social data in ${region}.`, level: 'normal' })

        let updated = 0

        for (const brewery of breweries) {
          const name = brewery.name as string
          const id = brewery.id as string
          const hasInstagram = brewery.instagram !== null
          const hasWebsite = brewery.website !== null

          send({ type: 'text', text: `→ ${name}`, level: 'normal' })

          // Find the place
          const placeId = await searchPlaceByName(name, region, googleKey)
          if (!placeId) {
            send({ type: 'text', text: `  ✗ No Google Place found`, level: 'muted' })
            continue
          }

          let newWebsite: string | null = hasWebsite ? (brewery.website as string) : null
          let newInstagram: string | null = hasInstagram ? (brewery.instagram as string) : null

          // Get website if missing
          if (!hasWebsite) {
            const website = await getPlaceWebsite(placeId, googleKey)
            if (website) {
              newWebsite = website
              send({ type: 'text', text: `  ✓ website: ${website}`, level: 'success' })
            } else {
              send({ type: 'text', text: `  ✗ no website found`, level: 'muted' })
            }
          }

          // Get Instagram from website if missing
          if (!hasInstagram && newWebsite) {
            const handle = await fetchInstagramFromPage(newWebsite)
            if (!handle) {
              // Try /contact and /about subpages
              const base = newWebsite.replace(/\/$/, '')
              for (const path of ['/contact', '/about']) {
                const ig = await fetchInstagramFromPage(base + path)
                if (ig) {
                  newInstagram = `@${ig}`
                  break
                }
              }
            } else {
              newInstagram = `@${handle}`
            }
            if (newInstagram) {
              send({ type: 'text', text: `  ✓ instagram: ${newInstagram}`, level: 'success' })
            } else {
              send({ type: 'text', text: `  ✗ no instagram found`, level: 'muted' })
            }
          }

          // Only update if we found something new
          const patch: Record<string, string | null> = {}
          if (!hasWebsite && newWebsite !== null) patch.website = newWebsite
          if (!hasInstagram && newInstagram !== null) patch.instagram = newInstagram

          if (Object.keys(patch).length > 0) {
            const { error: updateError } = await supabase
              .from('breweries')
              .update(patch)
              .eq('id', id)
            if (updateError) {
              send({ type: 'text', text: `  ✗ DB update failed: ${updateError.message}`, level: 'error' })
            } else {
              updated++
              send({
                type: 'brewery_updated',
                name,
                instagram: patch.instagram ?? null,
                website: patch.website ?? null,
              })
            }
          } else {
            send({ type: 'text', text: `  — nothing new found`, level: 'muted' })
          }
        }

        send({ type: 'done', updated })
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
