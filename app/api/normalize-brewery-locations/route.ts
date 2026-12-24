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

        const message = await anthropic.messages.create({
          model: 'claude-sonnet-4-6',
          max_tokens: 1024,
          messages: [
            {
              role: 'user',
              content: `You are helping normalize brewery location labels for the "${region}" region of the Hoppenings craft beer app.

The app uses location labels to:
1. Group nearby breweries together for proximity-based recommendations
2. Power neighborhood crawl challenges (users earn rewards visiting all breweries in a neighborhood)

Here are the breweries with their addresses and coordinates:
${breweryList}

Assign each brewery a short, consistent neighborhood or district label (e.g. "RiNo", "LoHi", "Downtown", "Capitol Hill", "Uptown", "South Broadway", "Westside", etc.) that reflects the actual neighborhood or district the brewery is in.

Rules:
- Use well-known local neighborhood names, not street addresses
- Breweries within walking distance of each other should share the same label
- Keep labels short (1-3 words max)
- Use title case
- If a brewery is standalone / suburban, use the city or suburb name
- Return ONLY valid JSON: an object mapping brewery index (1-based, as a string) to the label, e.g. {"1": "RiNo", "2": "LoHi", ...}
- Include every brewery in the response`,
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
