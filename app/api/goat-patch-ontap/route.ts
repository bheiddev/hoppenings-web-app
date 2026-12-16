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

/** Fetch the page HTML and extract the Untappd Business theme JS URL. */
async function fetchUntappdScriptUrl(): Promise<string | null> {
  const res = await fetch(ONTAP_URL, { headers: HEADERS, signal: AbortSignal.timeout(15_000) })
  if (!res.ok) return null
  const html = await res.text()
  const m = html.match(/https:\/\/business\.untappd\.com\/locations\/\d+\/themes\/\d+\/js/)
  return m ? m[0] : null
}

/** Fetch the Untappd Business theme JS and extract menu JSON from it. */
async function fetchMenuFromThemeJs(scriptUrl: string): Promise<unknown[] | null> {
  const res = await fetch(scriptUrl, {
    headers: { ...HEADERS, Accept: 'application/javascript' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) return null
  const js = await res.text()

  // The theme JS embeds the menu data as a JSON argument. Find the largest {...} block
  // that contains a "menus" key — this is the location/menu data object.
  const menusIdx = js.indexOf('"menus"')
  if (menusIdx === -1) return null

  // Walk backward from "menus" to find the opening { of the data object
  let depth = 0
  let start = -1
  for (let i = menusIdx; i >= 0; i--) {
    if (js[i] === '}') depth++
    if (js[i] === '{') {
      if (depth === 0) { start = i; break }
      depth--
    }
  }
  if (start === -1) return null

  // Walk forward to find the matching closing }
  depth = 0
  let end = -1
  for (let i = start; i < js.length; i++) {
    if (js[i] === '{') depth++
    if (js[i] === '}') {
      depth--
      if (depth === 0) { end = i + 1; break }
    }
  }
  if (end === -1) return null

  try {
    const data = JSON.parse(js.slice(start, end)) as Record<string, unknown>
    const menus = data.menus
    if (!Array.isArray(menus)) return null

    // Flatten all menu_items across all sections (Flagships + Seasonals + etc.)
    const items: unknown[] = []
    for (const menu of menus) {
      const m = menu as Record<string, unknown>
      const section = typeof m.name === 'string' ? m.name : ''
      // Skip non-beer sections
      if (/wine|cider|seltzer|snack|non.alcohol|water|soda/i.test(section)) continue
      const menuItems = m.menu_items
      if (Array.isArray(menuItems)) items.push(...menuItems)
    }
    return items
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

async function extractBeers(scriptUrl: string, anthropic: Anthropic, onLog: (msg: string) => void): Promise<ParsedBeer[]> {
  // Try structured parse from theme JS first (no Claude needed)
  onLog('  fetching Untappd theme JS…')
  const items = await fetchMenuFromThemeJs(scriptUrl)
  if (items && items.length > 0) {
    onLog(`  parsed ${items.length} item(s) from theme JS`)
    return parseBeerItems(items)
  }

  // Fallback: send raw JS text to Claude Haiku
  onLog('  structured parse failed — falling back to Claude…')
  const res = await fetch(scriptUrl, { headers: HEADERS, signal: AbortSignal.timeout(20_000) })
  const jsText = (await res.text()).slice(0, 15_000)

  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5',
    max_tokens: 2000,
    messages: [{
      role: 'user',
      content:
        `The following is a JavaScript file from the Goat Patch Brewing on-tap Untappd widget.\n` +
        `Extract all beers. For each return:\n` +
        `{ "beer_name": string, "ABV": "X.X%" or null, "Type": style string or null, "description": string or null }\n` +
        `Exclude wine, ciders, seltzers, snacks, non-alcoholic items.\n` +
        `Return raw JSON array only.\n\n${jsText}`,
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

        // 1. Find the Untappd theme JS URL from the page HTML
        send({ type: 'text', text: `Fetching ${ONTAP_URL} for Untappd script URL…`, level: 'normal' })
        let scriptUrl: string | null
        try {
          scriptUrl = await fetchUntappdScriptUrl()
        } catch (err) {
          send({ type: 'error', message: `Failed to fetch page: ${String(err)}` })
          return
        }
        if (!scriptUrl) {
          send({ type: 'error', message: 'Could not find Untappd Business script URL in page HTML.' })
          return
        }
        send({ type: 'text', text: `  found script: ${scriptUrl}`, level: 'muted' })

        // 2. Extract beers from theme JS (or Claude fallback)
        send({ type: 'text', text: 'Extracting beers…', level: 'normal' })
        let beers: ParsedBeer[]
        try {
          beers = await extractBeers(scriptUrl, anthropic, (msg) => send({ type: 'text', text: msg, level: 'muted' }))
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
