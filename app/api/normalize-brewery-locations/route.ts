import { NextRequest } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import Anthropic from '@anthropic-ai/sdk'

export const maxDuration = 120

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

export type NormalizeLocationsEvent =
  | { type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error' }
  | { type: 'brewery_updated'; name: string; oldLocation: string | null; newLocation: string }
  | { type: 'done'; updated: number }
  | { type: 'error'; message: string }

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const { region } = (await req.json()) as { region?: string }
  if (!region?.trim()) return Response.json({ error: 'region is required' }, { status: 400 })

  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    process.env.service_role ??
    process.env.SERVICE_ROLE
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anthropicKey = process.env.ANTHROPIC_API_KEY

  if (!supabaseUrl || !serviceKey) {
    return Response.json({ error: 'Missing Supabase env vars' }, { status: 500 })
  }
  if (!anthropicKey) {
    return Response.json({ error: 'Missing ANTHROPIC_API_KEY' }, { status: 500 })
  }

  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      function send(event: NormalizeLocationsEvent) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }

      try {
        const db = createClient(supabaseUrl, serviceKey)

        const { data: breweries, error: fetchError } = await db
          .from('breweries')
          .select('id, name, location, address, latitude, longitude')
          .eq('Region', region)
          .order('name')

        if (fetchError) throw new Error(fetchError.message)
        if (!breweries || breweries.length === 0) {
          send({ type: 'text', text: `No breweries found in ${region}.`, level: 'muted' })
          send({ type: 'done', updated: 0 })
          return
        }

        send({ type: 'text', text: `Found ${breweries.length} breweries in ${region}.`, level: 'normal' })
        send({ type: 'text', text: `Asking Claude to assign neighborhood labels…`, level: 'muted' })

        // Build a list for Claude
        const breweryList = breweries.map((b, i) => {
          const parts: string[] = [`${i + 1}. "${b.name}"`]
          if (b.address) parts.push(`address: ${b.address}`)
          if (b.latitude != null && b.longitude != null) {
            parts.push(`coords: (${b.latitude}, ${b.longitude})`)
          }
          if (b.location) parts.push(`current label: "${b.location}"`)
          return parts.join(', ')
        }).join('\n')

        const anthropic = new Anthropic({ apiKey: anthropicKey })

        const totalBreweries = breweries.length
        // Target 6–12 locations, each with 4–20 breweries
        const targetLocations = Math.min(12, Math.max(6, Math.round(totalBreweries / 6)))

        const message = await anthropic.messages.create({
          model: 'claude-sonnet-4-6',
          max_tokens: 2048,
          messages: [
            {
              role: 'user',
              content: `You are helping normalize brewery location labels for the "${region}" region of the Hoppenings craft beer app.

The app uses location labels to group breweries into neighborhoods for crawl challenges — users earn rewards by visiting all breweries in an area. The goal is a small set of broad, meaningful labels that naturally cluster breweries together.

Here are all ${totalBreweries} breweries in this region with their addresses and coordinates:
${breweryList}

TARGET: Produce between 6 and 12 distinct location labels for this region, with each label covering between 4 and 20 breweries. Currently there are ${totalBreweries} breweries.

LABELING STRATEGY (in priority order):
1. Use well-known local neighborhood or district names when a cluster of 4+ breweries shares one (e.g. "RiNo", "LoDo", "Old Colorado City", "Manitou Springs", "Briargate").
2. Broaden when needed — if a neighborhood has fewer than 4 breweries, merge it into an adjacent broader area or the nearest named district rather than creating a tiny group.
3. Use cardinal + area for breweries in suburban/unclassified zones that share a general part of the city (e.g. "North Colorado Springs", "Southeast Denver", "West Side"). Prefer these over hyper-specific street-level names.
4. Never leave a brewery as its own solo location unless the region has fewer than 20 total breweries and the brewery is genuinely isolated (e.g. a suburb 15+ miles away).
5. Suburban satellite cities should use the city name alone (e.g. "Pueblo", "Fountain", "Monument") if they have enough breweries; otherwise merge into the nearest cardinal zone.

FORMAT RULES:
- Short labels, 1-3 words, title case
- No street names, no "Brewery District" generic labels
- Return ONLY valid JSON mapping 1-based index strings to labels
- Include every brewery: {"1": "RiNo", "2": "Downtown", ...}`,
            },
          ],
        })

        const responseText =
          message.content[0].type === 'text' ? message.content[0].text.trim() : ''

        // Extract JSON from response (may be wrapped in markdown code block)
        const jsonMatch = responseText.match(/\{[\s\S]*\}/)
        if (!jsonMatch) {
          throw new Error(`Claude returned unexpected response: ${responseText.slice(0, 200)}`)
        }

        const labelMap = JSON.parse(jsonMatch[0]) as Record<string, string>

        send({ type: 'text', text: `Got labels, applying updates…`, level: 'muted' })

        let updated = 0
        for (let i = 0; i < breweries.length; i++) {
          const brewery = breweries[i]
          const newLocation = labelMap[String(i + 1)]
          if (!newLocation) {
            send({ type: 'text', text: `  — ${brewery.name}: no label returned, skipping`, level: 'muted' })
            continue
          }

          const oldLocation = brewery.location as string | null
          if (oldLocation === newLocation) {
            send({ type: 'text', text: `  — ${brewery.name}: already "${newLocation}"`, level: 'muted' })
            continue
          }

          const { error: updateError } = await db
            .from('breweries')
            .update({ location: newLocation })
            .eq('id', brewery.id)

          if (updateError) {
            send({ type: 'text', text: `  ✗ ${brewery.name}: ${updateError.message}`, level: 'error' })
          } else {
            updated++
            send({ type: 'brewery_updated', name: brewery.name, oldLocation, newLocation })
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
