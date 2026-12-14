import { NextRequest } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

export const maxDuration = 120

const GOAT_PATCH_BASE = 'https://www.goatpatchbrewing.com'
const GOAT_PATCH_PAGE = `${GOAT_PATCH_BASE}/events-food-trucks`
const COLLECTION_ID = '6adf9cc4bb3ded75c3a4f312'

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

export type GoatPatchEvent = {
  type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error'
} | {
  type: 'event_added'; title: string; date: string
} | {
  type: 'event_skipped'; title: string; date: string; reason: string
} | {
  type: 'done'; added: number; skipped: number
} | {
  type: 'error'; message: string
}

type ParsedEvent = {
  title: string
  date: string        // YYYY-MM-DD
  start_time: string | null  // HH:MM:SS
  end_time: string | null    // HH:MM:SS
  cost: number | null
  description: string | null
}

/** Extract the Squarespace crumb token from the page HTML. */
async function fetchCrumb(): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15_000)
  try {
    const res = await fetch(GOAT_PATCH_PAGE, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' },
      redirect: 'follow',
      signal: controller.signal,
    })
    if (!res.ok) return null
    const html = await res.text()
    // Squarespace embeds the crumb in a <meta> tag or window.Static.SQUARESPACE_CONTEXT
    const metaMatch = html.match(/"crumb"\s*:\s*"([^"]+)"/)
    if (metaMatch) return metaMatch[1]
    // fallback: look for data-crumb attribute
    const attrMatch = html.match(/data-crumb="([^"]+)"/)
    return attrMatch ? attrMatch[1] : null
  } finally {
    clearTimeout(timer)
  }
}

/** Fetch events for a given month (MM-YYYY) from the Squarespace API. */
async function fetchMonthEvents(monthStr: string, crumb: string | null): Promise<unknown[]> {
  const params = new URLSearchParams({
    month: monthStr,
    collectionId: COLLECTION_ID,
  })
  if (crumb) params.set('crumb', crumb)

  const url = `${GOAT_PATCH_BASE}/api/open/GetItemsByMonth?${params}`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15_000)
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)',
        'Accept': 'application/json',
        'Referer': GOAT_PATCH_PAGE,
      },
      redirect: 'follow',
      signal: controller.signal,
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const json = await res.json()
    return Array.isArray(json) ? json : (json?.upcoming ?? json?.items ?? [])
  } finally {
    clearTimeout(timer)
  }
}

/** Map location hint to the event title prefix used by Goat Patch. */
function locationPrefix(hint: string): string {
  const h = hint.toLowerCase()
  if (h.includes('lincoln')) return 'LC |'
  if (h.includes('northgate') || h.includes('north gate') || h.includes('ng')) return 'NG |'
  if (h.includes('monument') || h.includes('mnmt') || h.includes('mon')) return 'MNMT |'
  return ''
}

/** Convert a Unix-ms timestamp to YYYY-MM-DD and HH:MM:SS (local mountain time isn't
 *  needed here — we just need the date and wall-clock time embedded in the ts). */
function tsToDateAndTime(ms: number): { date: string; time: string } {
  // Squarespace stores timestamps as local-midnight values in ms, so we treat as UTC
  // to avoid timezone shifts (they appear to already encode the local date).
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
  const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
  return { date, time }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseSquarespaceItems(items: unknown[], prefix: string, today: string): ParsedEvent[] {
  const results: ParsedEvent[] = []
  for (const item of items) {
    const it = item as Record<string, unknown>
    const rawTitle = typeof it.title === 'string' ? it.title.trim() : ''
    if (!rawTitle.startsWith(prefix)) continue

    const title = rawTitle.slice(prefix.length).trim()
    const sc = it.structuredContent as Record<string, unknown> | undefined
    const startMs = typeof sc?.startDate === 'number' ? sc.startDate : null
    const endMs = typeof sc?.endDate === 'number' ? sc.endDate : null

    if (!startMs) continue

    const { date, time: start_time } = tsToDateAndTime(startMs)
    const end_time = endMs ? tsToDateAndTime(endMs).time : null

    if (date < today) continue // skip past events

    results.push({
      title,
      date,
      start_time,
      end_time,
      cost: null,
      description: typeof it.excerpt === 'string' ? it.excerpt.trim() || null : null,
    })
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
      function send(event: GoatPatchEvent) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }

      try {
        const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey!)
        const today = new Date().toISOString().slice(0, 10)
        const locationLabel = locationHint?.trim() || 'this location'
        const prefix = locationPrefix(locationLabel)

        if (!prefix) {
          send({ type: 'error', message: `Unknown location hint "${locationLabel}" — expected Lincoln Center, Northgate, or Monument.` })
          return
        }

        // 1. Get crumb token from the page
        send({ type: 'text', text: 'Fetching crumb token…', level: 'normal' })
        let crumb: string | null = null
        try {
          crumb = await fetchCrumb()
          send({ type: 'text', text: crumb ? `  crumb: ${crumb.slice(0, 20)}…` : '  no crumb found, trying without', level: 'muted' })
        } catch (err) {
          send({ type: 'text', text: `  crumb fetch failed: ${String(err)}, trying without`, level: 'muted' })
        }

        // 2. Fetch current month + next month events from Squarespace API
        const now = new Date()
        const months: string[] = []
        for (let offset = 0; offset <= 2; offset++) {
          const d = new Date(now.getFullYear(), now.getMonth() + offset, 1)
          const mm = String(d.getMonth() + 1).padStart(2, '0')
          months.push(`${mm}-${d.getFullYear()}`)
        }

        let allItems: unknown[] = []
        for (const month of months) {
          send({ type: 'text', text: `Fetching events for ${month}…`, level: 'normal' })
          try {
            const items = await fetchMonthEvents(month, crumb)
            send({ type: 'text', text: `  got ${items.length} item(s)`, level: 'muted' })
            allItems = allItems.concat(items)
          } catch (err) {
            send({ type: 'text', text: `  failed for ${month}: ${String(err)}`, level: 'muted' })
          }
        }

        // 3. Filter by location prefix and upcoming date
        const events = parseSquarespaceItems(allItems, prefix, today)
        send({ type: 'text', text: `Found ${events.length} upcoming event(s) for "${locationLabel}" (prefix "${prefix}")`, level: events.length > 0 ? 'success' : 'muted' })

        if (events.length === 0) {
          send({ type: 'text', text: 'No upcoming events found for this location.', level: 'muted' })
          send({ type: 'done', added: 0, skipped: 0 })
          return
        }

        // 4. Load existing events to deduplicate
        const { data: existing } = await supabase
          .from('events_base')
          .select('title, event_date')
          .eq('brewery_id', breweryId)

        const existingSet = new Set(
          (existing ?? []).map(e => `${(e.title as string).toLowerCase()}|${e.event_date as string}`)
        )

        // 5. Insert new events
        let added = 0
        let skipped = 0

        for (const event of events) {
          const key = `${event.title.toLowerCase()}|${event.date}`
          if (existingSet.has(key)) {
            send({ type: 'event_skipped', title: event.title, date: event.date, reason: 'already exists' })
            skipped++
            continue
          }

          if (!event.title || !event.date || !/^\d{4}-\d{2}-\d{2}$/.test(event.date)) {
            send({ type: 'event_skipped', title: event.title || '(no title)', date: event.date || '(no date)', reason: 'invalid data' })
            skipped++
            continue
          }

          const { error } = await supabase.from('events_base').insert({
            title: event.title,
            brewery_id: breweryId,
            event_date: event.date,
            start_time: event.start_time,
            end_time: event.end_time,
            cost: event.cost,
            description: event.description,
            is_recurring: false,
            is_recurring_biweekly: false,
            is_recurring_monthly: false,
            featured: false,
          })

          if (error) {
            send({ type: 'event_skipped', title: event.title, date: event.date, reason: `DB error: ${error.message}` })
            skipped++
          } else {
            send({ type: 'event_added', title: event.title, date: event.date })
            added++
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
