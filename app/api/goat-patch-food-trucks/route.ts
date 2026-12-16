import { NextRequest } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

export const maxDuration = 120

const GOAT_PATCH_BASE = 'https://www.goatpatchbrewing.com'
const GOAT_PATCH_PAGE = `${GOAT_PATCH_BASE}/events-food-trucks`
const COLLECTION_ID = '6adf9cc4bb3ded75c3a4f312'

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

export type GoatPatchFoodTruckEvent =
  | { type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error' }
  | { type: 'truck_added'; name: string; date: string }
  | { type: 'truck_skipped'; name: string; date: string; reason: string }
  | { type: 'done'; added: number; skipped: number }
  | { type: 'error'; message: string }

/** Map location hint to Goat Patch title prefix. */
function locationPrefix(hint: string): string {
  const h = hint.toLowerCase()
  if (h.includes('lincoln')) return 'LC |'
  if (h.includes('northgate') || h.includes('north gate')) return 'NG |'
  if (h.includes('monument') || h.includes('mnmt') || h.includes('mon')) return 'MNMT |'
  return ''
}

/** Returns true if this event title looks like a food truck listing. */
function isFoodTruck(title: string): boolean {
  return /\bfood.?truck/i.test(title)
}

/** Extract the truck name from a title like "Bubba's BBQ Food Truck" → "Bubba's BBQ". */
function extractTruckName(title: string): string {
  return title
    .replace(/\bfood.?truck[s]?\b/gi, '')
    .replace(/^[\s:\-–—]+/, '')
    .replace(/[\s:\-–—]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    || title.trim()
}

async function fetchCrumb(): Promise<string | null> {
  try {
    const res = await fetch(GOAT_PATCH_PAGE, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' },
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) return null
    const html = await res.text()
    const m = html.match(/"crumb"\s*:\s*"([^"]+)"/)
    if (m) return m[1]
    const a = html.match(/data-crumb="([^"]+)"/)
    return a ? a[1] : null
  } catch {
    return null
  }
}

async function fetchMonthItems(monthStr: string, crumb: string | null): Promise<unknown[]> {
  const params = new URLSearchParams({ month: monthStr, collectionId: COLLECTION_ID })
  if (crumb) params.set('crumb', crumb)
  const res = await fetch(`${GOAT_PATCH_BASE}/api/open/GetItemsByMonth?${params}`, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)',
      Accept: 'application/json',
      Referer: GOAT_PATCH_PAGE,
    },
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const json = await res.json()
  return Array.isArray(json) ? json : (json?.upcoming ?? json?.items ?? [])
}

function parseDateMT(ms: number): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Denver',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(ms))
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '00'
  return `${get('year')}-${get('month')}-${get('day')}`
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
}

type ParsedTruck = { name: string; date: string }

function parseItems(items: unknown[], prefix: string, today: string): ParsedTruck[] {
  const results: ParsedTruck[] = []
  for (const item of items) {
    const it = item as Record<string, unknown>
    const rawTitle = typeof it.title === 'string' ? it.title.trim() : ''
    if (!rawTitle.startsWith(prefix)) continue

    const title = decodeEntities(rawTitle.slice(prefix.length).trim())
    if (!isFoodTruck(title)) continue

    const sc = it.structuredContent as Record<string, unknown> | undefined
    const startMs = typeof sc?.startDate === 'number' ? sc.startDate : null
    if (!startMs) continue

    const date = parseDateMT(startMs)
    if (date < today) continue

    const name = extractTruckName(title)
    if (!name) continue

    results.push({ name, date })
  }
  return results
}

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const { breweryId, locationHint } = (await req.json()) as {
    breweryId?: string
    locationHint?: string
  }
  if (!breweryId?.trim()) return Response.json({ error: 'breweryId is required' }, { status: 400 })

  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    process.env.service_role ??
    process.env.SERVICE_ROLE

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !serviceKey) {
    return Response.json({ error: 'Missing server env vars' }, { status: 500 })
  }

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      function send(event: GoatPatchFoodTruckEvent) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }

      try {
        const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey!)
        const today = new Date().toISOString().slice(0, 10)
        const locationLabel = locationHint?.trim() || 'this location'
        const prefix = locationPrefix(locationLabel)

        if (!prefix) {
          send({ type: 'error', message: `Unknown location hint "${locationLabel}"` })
          return
        }

        // 1. Get crumb
        send({ type: 'text', text: 'Fetching crumb token…', level: 'normal' })
        const crumb = await fetchCrumb().catch(() => null)
        send({ type: 'text', text: crumb ? `  crumb: ${crumb.slice(0, 20)}…` : '  no crumb, trying without', level: 'muted' })

        // 2. Fetch 3 months from Squarespace API
        const now = new Date()
        let allItems: unknown[] = []
        for (let offset = 0; offset <= 2; offset++) {
          const d = new Date(now.getFullYear(), now.getMonth() + offset, 1)
          const mm = String(d.getMonth() + 1).padStart(2, '0')
          const monthStr = `${mm}-${d.getFullYear()}`
          send({ type: 'text', text: `Fetching ${monthStr}…`, level: 'normal' })
          try {
            const items = await fetchMonthItems(monthStr, crumb)
            send({ type: 'text', text: `  got ${items.length} item(s)`, level: 'muted' })
            allItems = allItems.concat(items)
          } catch (err) {
            send({ type: 'text', text: `  failed: ${String(err)}`, level: 'muted' })
          }
        }

        // 3. Filter for food truck items
        const trucks = parseItems(allItems, prefix, today)
        send({ type: 'text', text: `Found ${trucks.length} upcoming food truck(s) for "${locationLabel}"`, level: trucks.length > 0 ? 'success' : 'muted' })

        if (trucks.length === 0) {
          send({ type: 'done', added: 0, skipped: 0 })
          return
        }

        // 4. Load existing food trucks to deduplicate
        const { data: existing } = await supabase
          .from('food_trucks')
          .select('name, date')
          .eq('brewery_id', breweryId)

        const existingSet = new Set(
          (existing ?? []).map(r => `${(r.name as string ?? '').toLowerCase()}|${r.date as string}`)
        )

        // 5. Insert new food trucks
        let added = 0
        let skipped = 0

        for (const truck of trucks) {
          const key = `${truck.name.toLowerCase()}|${truck.date}`
          if (existingSet.has(key)) {
            send({ type: 'truck_skipped', name: truck.name, date: truck.date, reason: 'already exists' })
            skipped++
            continue
          }

          const { error } = await supabase.from('food_trucks').insert({
            brewery_id: breweryId,
            name: truck.name,
            date: truck.date,
            permanent: false,
          })

          if (error) {
            send({ type: 'truck_skipped', name: truck.name, date: truck.date, reason: `DB error: ${error.message}` })
            skipped++
          } else {
            send({ type: 'truck_added', name: truck.name, date: truck.date })
            added++
            existingSet.add(key)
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
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' },
  })
}
