import { NextRequest } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabaseAdmin'
import { revalidatePath } from 'next/cache'

export const maxDuration = 60

const PAGE_URL = 'https://www.risingriverbrewing.com/event-list'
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
  const { data: profile } = await admin.from('profiles').select('admin').eq('id', user.id).single()
  return Boolean(profile?.admin)
}

export type RisingRiverEvent =
  | { type: 'text'; text: string; level?: 'normal' | 'muted' | 'success' | 'error' }
  | { type: 'event_added'; title: string; date: string }
  | { type: 'event_skipped'; title: string; date: string; reason: string }
  | { type: 'done'; added: number; skipped: number }
  | { type: 'error'; message: string }

type WixEvent = {
  id: string
  title: string
  description?: string
  scheduling: {
    config: {
      startDate: string   // ISO UTC e.g. "2027-01-10T01:00:00.000Z"
      endDate: string
      scheduleTbd: boolean
    }
  }
}

/** Convert a UTC ISO string to Eastern Time date + time strings. */
function toEastern(utcIso: string): { date: string; time: string } {
  const d = new Date(utcIso)
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '00'
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}:${get('second')}`,
  }
}

/** Extract the Wix SSR events array from the page HTML. */
function extractEvents(html: string): WixEvent[] {
  // The events are SSR-embedded as: "events":[{"id":"...", ...}]
  const marker = '"events":['
  const idx = html.indexOf(marker)
  if (idx === -1) return []

  const arrStart = idx + marker.length - 1
  let depth = 0, i = arrStart
  while (i < html.length) {
    if (html[i] === '[') depth++
    else if (html[i] === ']') { depth--; if (depth === 0) break }
    i++
  }

  try {
    return JSON.parse(html.slice(arrStart, i + 1)) as WixEvent[]
  } catch {
    return []
  }
}

/** Strip basic HTML tags from a description string. */
function stripHtml(html: string): string | null {
  const text = html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text || null
}

export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.split(' ')[1]
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const isAdmin = await verifyAdmin(token)
  if (!isAdmin) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const { breweryId } = (await req.json()) as { breweryId?: string }
  if (!breweryId?.trim()) return Response.json({ error: 'breweryId is required' }, { status: 400 })

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.service_role ?? process.env.SERVICE_ROLE
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !serviceKey) {
    return Response.json({ error: 'Missing server env vars' }, { status: 500 })
  }

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      function send(event: RisingRiverEvent) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }

      try {
        const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey!)
        const today = new Date().toISOString().slice(0, 10)

        // 1. Fetch event list page
        send({ type: 'text', text: 'Fetching Rising River event list…', level: 'normal' })
        const res = await fetch(PAGE_URL, { headers: HEADERS, signal: AbortSignal.timeout(20_000) })
        if (!res.ok) { send({ type: 'error', message: `HTTP ${res.status} fetching page` }); return }
        const html = await res.text()
        send({ type: 'text', text: `  got ${html.length.toLocaleString()} chars`, level: 'muted' })

        // 2. Extract events from SSR data
        const rawEvents = extractEvents(html)
        send({ type: 'text', text: `  found ${rawEvents.length} event(s) in page`, level: 'muted' })

        if (rawEvents.length === 0) {
          send({ type: 'done', added: 0, skipped: 0 })
          return
        }

        // 3. Parse and filter to upcoming events
        type ParsedEvent = { title: string; date: string; start_time: string; end_time: string | null; description: string | null }
        const upcoming: ParsedEvent[] = []

        for (const e of rawEvents) {
          const cfg = e.scheduling?.config
          if (!cfg?.startDate || cfg.scheduleTbd) continue
          const { date, time: start_time } = toEastern(cfg.startDate)
          if (date < today) continue
          const end_time = cfg.endDate ? toEastern(cfg.endDate).time : null
          const description = e.description ? stripHtml(e.description) : null
          upcoming.push({ title: e.title.trim(), date, start_time, end_time, description })
        }

        upcoming.sort((a, b) => a.date.localeCompare(b.date))
        send({ type: 'text', text: `  ${upcoming.length} upcoming event(s)`, level: upcoming.length > 0 ? 'success' : 'muted' })

        if (upcoming.length === 0) {
          send({ type: 'done', added: 0, skipped: 0 })
          return
        }

        // 4. Load existing events for dedup
        const { data: existing } = await supabase
          .from('events_base').select('title, event_date').eq('brewery_id', breweryId)
        const existingSet = new Set(
          (existing ?? []).map(e => `${(e.title as string).toLowerCase()}|${e.event_date as string}`)
        )

        // 5. Insert
        let added = 0, skipped = 0

        for (const event of upcoming) {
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
            start_time: event.start_time,
            end_time: event.end_time,
            cost: 0,
            description: event.description,
            is_recurring: false,
            is_recurring_biweekly: false,
            is_recurring_monthly: false,
            featured: false,
          })

          if (error) {
            send({ type: 'event_skipped', title: event.title, date: event.date, reason: error.message })
            skipped++
          } else {
            send({ type: 'event_added', title: event.title, date: event.date })
            added++
            existingSet.add(key)
          }
        }

        revalidatePath('/admin')
        revalidatePath('/admin/[region]', 'page')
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
