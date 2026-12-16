import { NextRequest } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'

export const maxDuration = 120

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; HoppeningsBot/1.0)' }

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

export type PeaksNPinesEvent =
  | { type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error' }
  | { type: 'event_added'; title: string; date: string }
  | { type: 'event_skipped'; title: string; date: string; reason: string }
  | { type: 'done'; added: number; skipped: number }
  | { type: 'error'; message: string }

type ParsedEvent = {
  title: string
  date: string        // YYYY-MM-DD
  start_time: string | null
  end_time: string | null
  cost: number | null
  description: string | null
}

async function fetchPageHtml(pageUrl: string): Promise<string> {
  const res = await fetch(pageUrl, {
    headers: HEADERS,
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${pageUrl}`)
  return res.text()
}

/** Try The Events Calendar REST API (WordPress plugin). Returns events or null if unavailable. */
function parseTribeEvent(e: unknown, today: string): ParsedEvent | null {
  const ev = e as Record<string, unknown>
  const startDate = typeof ev.start_date === 'string' ? ev.start_date : ''
  const datePart = startDate.slice(0, 10)
  if (!datePart || datePart < today) return null
  const timePart = startDate.slice(11, 19) || null
  const endDate = typeof ev.end_date === 'string' ? ev.end_date : ''
  const endTime = endDate.slice(11, 19) || null
  const title = typeof ev.title === 'string' ? ev.title.replace(/<[^>]+>/g, '').trim() : ''
  if (!title) return null
  const costStr = typeof ev.cost === 'string' ? ev.cost.trim() : ''
  const cost = !costStr || costStr === 'Free' || costStr === '0'
    ? 0
    : parseFloat(costStr.replace(/[^0-9.]/g, '')) || 0
  const description = typeof ev.description === 'string'
    ? ev.description.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() || null
    : null
  return { title, date: datePart, start_time: timePart, end_time: endTime, cost, description }
}

/** Fetch all pages from The Events Calendar REST API. Returns null if the endpoint is unavailable. */
async function tryTribeApi(siteOrigin: string, today: string): Promise<ParsedEvent[] | null> {
  const firstUrl = `${siteOrigin}/wp-json/tribe/events/v1/events?per_page=50&start_date=${today}&status=publish`
  const allEvents: ParsedEvent[] = []

  try {
    let nextUrl: string | null = firstUrl
    let pages = 0
    while (nextUrl && pages < 10) {
      const res = await fetch(nextUrl, {
        headers: { ...HEADERS, Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      })
      if (!res.ok) return pages === 0 ? null : allEvents
      const json = await res.json() as { events?: unknown[]; next_rest_url?: string | null }
      if (pages === 0 && (!json?.events || !Array.isArray(json.events))) return null

      for (const e of (json.events ?? [])) {
        const parsed = parseTribeEvent(e, today)
        if (parsed) allEvents.push(parsed)
      }

      nextUrl = typeof json.next_rest_url === 'string' ? json.next_rest_url : null
      pages++
    }
    return allEvents
  } catch {
    return allEvents.length > 0 ? allEvents : null
  }
}

/** Find the best 30k-char window in the HTML that contains event content. */
function findEventSlice(html: string): string {
  const eventKeywords = ['tribe-events', 'tribe_events', 'events-list', 'eventlist', 'event-title',
    'event-date', 'upcoming-events', 'wp-block-events', 'eventbrite']
  for (const kw of eventKeywords) {
    const idx = html.toLowerCase().indexOf(kw)
    if (idx !== -1) {
      const start = Math.max(0, idx - 2000)
      const end = Math.min(html.length, start + 30_000)
      return html.slice(start, end)
    }
  }
  // Fall back to last 30k chars
  return html.length > 30_000 ? html.slice(html.length - 30_000) : html
}

async function extractEventsWithClaude(
  html: string,
  pageUrl: string,
  today: string,
  anthropic: Anthropic,
  onLog: (msg: string) => void,
): Promise<ParsedEvent[]> {
  const snippet = findEventSlice(html)
  onLog(`  sending ${snippet.length.toLocaleString()} chars to Claude (offset ${html.indexOf(snippet.slice(0, 50))} of ${html.length.toLocaleString()})`)

  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5',
    max_tokens: 3000,
    messages: [{
      role: 'user',
      content:
        `The following is HTML from a brewery website events page: ${pageUrl}\n` +
        `Today's date is ${today}. Extract all upcoming events (on or after today).\n` +
        `For each event return a JSON object with these fields:\n` +
        `  title: string — event name\n` +
        `  date: "YYYY-MM-DD" — event date\n` +
        `  start_time: "HH:MM:SS" or null — 24-hour time\n` +
        `  end_time: "HH:MM:SS" or null — 24-hour time if shown\n` +
        `  cost: number or null — 0 if free, dollar amount if paid\n` +
        `  description: string or null — brief description if present\n` +
        `Return a raw JSON array only. No markdown, no explanation.\n` +
        `If you cannot find any events in this HTML, return [].\n` +
        `Skip events that have already passed (before ${today}).\n\n` +
        `HTML:\n${snippet}`,
    }],
  })

  const raw = response.content[0]?.type === 'text' ? response.content[0].text.trim() : '[]'
  onLog(`  Claude raw response length: ${raw.length} chars`)
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  try {
    const parsed = JSON.parse(cleaned)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    onLog(`  Claude response parse failed: ${raw.slice(0, 200)}`)
    return []
  }
}

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const { breweryId, pageUrl } = (await req.json()) as {
    breweryId?: string
    pageUrl?: string
  }
  if (!breweryId?.trim()) return Response.json({ error: 'breweryId is required' }, { status: 400 })
  if (!pageUrl?.trim()) return Response.json({ error: 'pageUrl is required' }, { status: 400 })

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
      function send(event: PeaksNPinesEvent) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }

      try {
        const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! })
        const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey!)
        const today = new Date().toISOString().slice(0, 10)

        // 1. Try The Events Calendar REST API (WordPress plugin — structured JSON, no Claude needed)
        const siteOrigin = new URL(pageUrl).origin
        send({ type: 'text', text: `Trying Tribe Events API at ${siteOrigin}/wp-json/tribe/events/v1/events…`, level: 'normal' })
        const tribeEvents = await tryTribeApi(siteOrigin, today)
        if (tribeEvents !== null) {
          send({ type: 'text', text: `  Tribe API returned ${tribeEvents.length} event(s)`, level: tribeEvents.length > 0 ? 'success' : 'muted' })
          if (tribeEvents.length > 0) {
            // Skip straight to dedup + insert
            const { data: existing } = await supabase
              .from('events_base').select('title, event_date').eq('brewery_id', breweryId)
            const existingSet = new Set(
              (existing ?? []).map(e => `${(e.title as string).toLowerCase()}|${e.event_date as string}`)
            )
            let added = 0; let skipped = 0
            for (const event of tribeEvents) {
              if (!event.title || !event.date || !/^\d{4}-\d{2}-\d{2}$/.test(event.date)) {
                send({ type: 'event_skipped', title: event.title || '(no title)', date: event.date || '(no date)', reason: 'invalid data' })
                skipped++; continue
              }
              const key = `${event.title.toLowerCase()}|${event.date}`
              if (existingSet.has(key)) {
                send({ type: 'event_skipped', title: event.title, date: event.date, reason: 'already exists' })
                skipped++; continue
              }
              const { error } = await supabase.from('events_base').insert({
                title: event.title, brewery_id: breweryId, event_date: event.date,
                start_time: event.start_time ?? null, end_time: event.end_time ?? null,
                cost: event.cost ?? 0, description: event.description ?? null,
                is_recurring: false, is_recurring_biweekly: false, is_recurring_monthly: false, featured: false,
              })
              if (error) {
                send({ type: 'event_skipped', title: event.title, date: event.date, reason: `DB error: ${error.message}` })
                skipped++
              } else {
                send({ type: 'event_added', title: event.title, date: event.date })
                added++; existingSet.add(key)
              }
            }
            send({ type: 'done', added, skipped })
            return
          }
          // Tribe API worked but returned 0 — fall through to HTML
          send({ type: 'text', text: '  no upcoming events via Tribe API, falling back to HTML parse…', level: 'muted' })
        } else {
          send({ type: 'text', text: '  Tribe API unavailable, falling back to HTML parse…', level: 'muted' })
        }

        // 2. Fetch page HTML
        send({ type: 'text', text: `Fetching ${pageUrl}…`, level: 'normal' })
        let html: string
        try {
          html = await fetchPageHtml(pageUrl)
          send({ type: 'text', text: `  got ${html.length.toLocaleString()} chars`, level: 'muted' })
        } catch (err) {
          send({ type: 'error', message: `Failed to fetch page: ${String(err)}` })
          return
        }

        // 3. Extract events via Claude with targeted HTML slicing
        send({ type: 'text', text: 'Extracting events with Claude…', level: 'normal' })
        let events: ParsedEvent[]
        try {
          events = await extractEventsWithClaude(html, pageUrl, today, anthropic,
            (msg) => send({ type: 'text', text: msg, level: 'muted' }))
        } catch (err) {
          send({ type: 'error', message: `Extraction failed: ${String(err)}` })
          return
        }
        send({ type: 'text', text: `  found ${events.length} upcoming event(s)`, level: events.length > 0 ? 'success' : 'muted' })

        if (events.length === 0) {
          send({ type: 'done', added: 0, skipped: 0 })
          return
        }

        // 3. Load existing events for deduplication
        const { data: existing } = await supabase
          .from('events_base')
          .select('title, event_date')
          .eq('brewery_id', breweryId)

        const existingSet = new Set(
          (existing ?? []).map(e => `${(e.title as string).toLowerCase()}|${e.event_date as string}`)
        )

        // 4. Insert new events
        let added = 0
        let skipped = 0

        for (const event of events) {
          if (!event.title || !event.date || !/^\d{4}-\d{2}-\d{2}$/.test(event.date)) {
            send({ type: 'event_skipped', title: event.title || '(no title)', date: event.date || '(no date)', reason: 'invalid data' })
            skipped++
            continue
          }

          const key = `${event.title.toLowerCase()}|${event.date}`
          if (existingSet.has(key)) {
            send({ type: 'event_skipped', title: event.title, date: event.date, reason: 'already exists' })
            skipped++
            continue
          }

          const { error } = await supabase.from('events_base').insert({
            title: event.title,
            brewery_id: breweryId,
            event_date: event.date,
            start_time: event.start_time ?? null,
            end_time: event.end_time ?? null,
            cost: event.cost ?? 0,
            description: event.description ?? null,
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
