import { NextRequest } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

export const maxDuration = 120

const ONTAP_URL = 'https://www.goatpatchbrewing.com/ontap'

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

export type GoatPatchOnTapEvent =
  | { type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error' }
  | { type: 'beer_added'; name: string }
  | { type: 'beer_skipped'; name: string; reason: string }
  | { type: 'done'; added: number; skipped: number }
  | { type: 'error'; message: string }

type ParsedBeer = {
  beer_name: string
  ABV: string | null
  Type: string | null
  description: string | null
}

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' }

/** Fetch page HTML and extract Untappd location ID from any reference in it. */
async function fetchPageHtml(): Promise<{ html: string; locationId: string | null }> {
  const res = await fetch(ONTAP_URL, { headers: HEADERS, signal: AbortSignal.timeout(15_000) })
  const html = res.ok ? await res.text() : ''
  const patterns = [
    /business\.untappd\.com\/locations\/(\d+)/,
    /data-location-id=["'](\d+)["']/,
    /location_id["'\s:]+(\d+)/,
    /"location_id"\s*:\s*(\d+)/,
  ]
  let locationId: string | null = null
  for (const p of patterns) {
    const m = html.match(p)
    if (m) { locationId = m[1]; break }
  }
  return { html, locationId }
}

/** Call the Untappd Business sections JSON API for a location. */
async function fetchUntappdSections(locationId: string): Promise<unknown[] | null> {
  const url = `https://business.untappd.com/locations/${locationId}/sections?force_refresh=false`
  try {
    const res = await fetch(url, {
      headers: { ...HEADERS, Accept: 'application/json', Referer: ONTAP_URL },
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) return null
    const json = await res.json() as Record<string, unknown>
    // Response shape: { sections: [...] } or { menus: [...] } or top-level array
    const sections: unknown = json?.sections ?? json?.menus ?? (Array.isArray(json) ? json : null)
    if (!Array.isArray(sections)) return null

    const items: unknown[] = []
    for (const section of sections) {
      const s = section as Record<string, unknown>
      const name = typeof s.name === 'string' ? s.name : ''
      if (/wine|cider|seltzer|snack|non.alcohol|water|soda/i.test(name)) continue
      const menuItems = s.items ?? s.menu_items
      if (Array.isArray(menuItems)) items.push(...menuItems)
    }
    return items.length > 0 ? items : null
  } catch {
    return null
  }
}

function parseBeerItems(items: unknown[]): ParsedBeer[] {
  const beers: ParsedBeer[] = []
  for (const item of items) {
    const it = item as Record<string, unknown>
    const name = typeof it.name === 'string' ? it.name.trim() : ''
    if (!name) continue
    const abv = typeof it.abv === 'string' || typeof it.abv === 'number'
      ? `${it.abv}%` : null
    const type = typeof it.style === 'string' ? it.style.trim() || null : null
    const description = typeof it.description === 'string' ? it.description.trim() || null : null
    beers.push({ beer_name: name, ABV: abv, Type: type, description })
  }
  return beers
}

async function extractBeers(
  locationId: string | null,
  pageHtml: string,
  anthropic: Anthropic,
  onLog: (msg: string) => void,
): Promise<ParsedBeer[]> {
  // 1. Try Untappd Business sections API
  if (locationId) {
    onLog(`  calling Untappd sections API (location ${locationId})…`)
    const items = await fetchUntappdSections(locationId)
    if (items && items.length > 0) {
      onLog(`  parsed ${items.length} item(s) from sections API`)
      return parseBeerItems(items)
    }
    onLog('  sections API returned no items, falling back to Claude…')
  } else {
    onLog('  no Untappd location ID found, falling back to Claude…')
  }

  // 2. Fallback: send page HTML to Claude Haiku
  const htmlSnippet = pageHtml.slice(0, 15_000)
  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5',
    max_tokens: 2000,
    messages: [{
      role: 'user',
      content:
        `The following is HTML from the Goat Patch Brewing on-tap page.\n` +
        `Extract all beers currently on tap. For each return:\n` +
        `{ "beer_name": string, "ABV": "X.X%" or null, "Type": style string or null, "description": string or null }\n` +
        `Exclude wine, ciders, seltzers, snacks, non-alcoholic items.\n` +
        `Return raw JSON array only.\n\n${htmlSnippet}`,
    }],
  })
  const raw = response.content[0]?.type === 'text' ? response.content[0].text.trim() : '[]'
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  try {
    const parsed = JSON.parse(cleaned)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const { breweryId } = (await req.json()) as { breweryId?: string }
  if (!breweryId?.trim()) return Response.json({ error: 'breweryId is required' }, { status: 400 })

  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    process.env.service_role ??
    process.env.SERVICE_ROLE

  if (!process.env.ANTHROPIC_API_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL || !serviceKey) {
    return Response.json({ error: 'Missing server env vars' }, { status: 500 })
  }

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      function send(event: GoatPatchOnTapEvent) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }

      try {
        const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })
        const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey!)
        const today = new Date().toISOString().slice(0, 10)

        // 1. Fetch page HTML and find Untappd location ID
        send({ type: 'text', text: `Fetching ${ONTAP_URL}…`, level: 'normal' })
        let pageHtml: string
        let locationId: string | null
        try {
          const result = await fetchPageHtml()
          pageHtml = result.html
          locationId = result.locationId
        } catch (err) {
          send({ type: 'error', message: `Failed to fetch page: ${String(err)}` })
          return
        }
        send({ type: 'text', text: locationId ? `  Untappd location ID: ${locationId}` : '  no location ID found, will use Claude fallback', level: 'muted' })

        // 2. Extract beers via sections API or Claude fallback
        send({ type: 'text', text: 'Extracting beers…', level: 'normal' })
        let beers: ParsedBeer[]
        try {
          beers = await extractBeers(locationId, pageHtml, anthropic, (msg) => send({ type: 'text', text: msg, level: 'muted' }))
        } catch (err) {
          send({ type: 'error', message: `Extraction failed: ${String(err)}` })
          return
        }
        send({ type: 'text', text: `  found ${beers.length} beer(s)`, level: beers.length > 0 ? 'success' : 'muted' })

        if (beers.length === 0) {
          send({ type: 'text', text: 'No beers found on the page.', level: 'muted' })
          send({ type: 'done', added: 0, skipped: 0 })
          return
        }

        // 3. Load existing releases for this brewery to deduplicate
        const { data: existing } = await supabase
          .from('beer_releases')
          .select('beer_name')
          .eq('brewery_id', breweryId)

        const existingNames = new Set(
          (existing ?? []).map(r => (r.beer_name as string).toLowerCase().trim())
        )

        // 4. Insert new releases
        let added = 0
        let skipped = 0

        for (const beer of beers) {
          const name = beer.beer_name?.trim()
          if (!name) {
            send({ type: 'beer_skipped', name: '(unnamed)', reason: 'no name' })
            skipped++
            continue
          }

          if (existingNames.has(name.toLowerCase())) {
            send({ type: 'beer_skipped', name, reason: 'already exists' })
            skipped++
            continue
          }

          const { error } = await supabase.from('beer_releases').insert({
            beer_name: name,
            ABV: beer.ABV ?? null,
            Type: beer.Type ?? null,
            description: beer.description ?? null,
            brewery_id: breweryId,
            release_date: today,
          })

          if (error) {
            send({ type: 'beer_skipped', name, reason: `DB error: ${error.message}` })
            skipped++
          } else {
            send({ type: 'beer_added', name })
            added++
            existingNames.add(name.toLowerCase())
          }
        }

        send({ type: 'done', added, skipped })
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
